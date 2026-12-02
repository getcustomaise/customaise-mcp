/**
 * Tasks (the `io.modelcontextprotocol/tasks` extension, protocol 2026-07-28):
 * a tool call that is waiting on a person answers with a task.
 *
 * WHEN. A `tools/call` becomes a task when both hold: the request declared the
 * extension in its own client capabilities, and the extension has said the
 * call is waiting on a person (`awaiting_user_consent`: an approval in the
 * browser, or on their phone). Everything else answers as it always has. A
 * call that finishes in milliseconds gains nothing from a second round trip,
 * and a client that did not ask must never be handed a task.
 *
 * WHY. The approval can take minutes. Until now the call simply stayed open,
 * kept alive by progress ticks for clients that honour them; a client that
 * does not reports the call failed while the person can still approve it, and
 * an agent that re-issues a call with side effects makes it happen twice. With
 * a task the client gets its answer at once, polls `tasks/get`, and collects
 * the result when the person has decided. Claude Code hands the agent its turn
 * back meanwhile.
 *
 * WHAT DOES NOT CHANGE. Who decides. The approval stays in the extension and
 * on the phone, a channel the calling agent does not control. This never asks
 * the client for input (`input_required`, `tasks/update` with answers): a
 * prompt answered inside the agent's own harness would not be a gate.
 *
 * The SDK (2.4.0) has no Tasks runtime, so the store and the three methods are
 * ours, in the shapes of the specification. __tests__/tasks.test.ts holds
 * every answer to the official schemas (`@modelcontextprotocol/ext-tasks`).
 *
 * One store per process, made by createServerFactory and never by the factory
 * it returns: that one runs per connection on stdio and per request in the
 * daemon, and a task must outlive the request that made it. A task lives as long as the process that answered the call, which is
 * exactly as long as the blocking call it replaces would have.
 */
import { randomUUID } from 'node:crypto';
import { MissingRequiredClientCapabilityError, ProtocolError, ProtocolErrorCode, type McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';

export const TASKS_EXTENSION_ID = 'io.modelcontextprotocol/tasks';
const CLIENT_CAPABILITIES_META_KEY = 'io.modelcontextprotocol/clientCapabilities';

/** The reason the extension gives when a dispatch waits on a person (extension-bridge.ts). */
export const WAITING_ON_PERSON = 'awaiting_user_consent';

/**
 * How long a task is kept: the longest wait for a person (the extension's
 * five-and-a-half minutes, extended while they are deciding), the tool's own
 * run, and an hour for the client to collect the result, which is what Claude
 * Code's guidance for server authors asks for.
 */
export const TASK_TTL_MS = 75 * 60 * 1000;
/** A map lookup on our side; two seconds is Claude Code's own default. */
export const TASK_POLL_INTERVAL_MS = 2_000;

type TaskStatus = 'working' | 'completed' | 'cancelled';

interface TaskRecord {
  taskId: string;
  status: TaskStatus;
  statusMessage?: string;
  createdAt: string;
  lastUpdatedAt: string;
  result?: Record<string, unknown>;
  cancel: () => void;
  expiresAt: number;
}

/** A task as `tasks/get` answers it. */
export interface WireTask {
  taskId: string;
  status: TaskStatus;
  statusMessage?: string;
  createdAt: string;
  lastUpdatedAt: string;
  ttlMs: number;
  pollIntervalMs: number;
  result?: Record<string, unknown>;
}

export class TaskStore {
  private readonly tasks = new Map<string, TaskRecord>();

  constructor(private readonly now: () => number = Date.now) {}

  /**
   * Record a call that is now waiting on a person, and return what the
   * `tools/call` answers. The record exists before this returns, so a
   * `tasks/get` sent the moment the answer arrives finds it.
   *
   * `settled` is the call's own result, already shaped for the wire (a
   * failure is a result with `isError`, so a task never ends `failed`: that
   * status is for JSON-RPC errors, and the envelope turns every error into a
   * result). `cancel` stops the dispatch, which closes the person's prompt.
   */
  create(options: { statusMessage: string; settled: Promise<unknown>; cancel: () => void }): WireTask & { resultType: 'task' } {
    this.sweep();
    const at = new Date(this.now()).toISOString();
    const record: TaskRecord = {
      // Unguessable, as the specification requires of an id that is its own key.
      taskId: `cmt_${randomUUID()}`,
      status: 'working',
      statusMessage: options.statusMessage,
      createdAt: at,
      lastUpdatedAt: at,
      cancel: options.cancel,
      expiresAt: this.now() + TASK_TTL_MS,
    };
    this.tasks.set(record.taskId, record);
    void options.settled.then((result) => {
      // A task the client cancelled stays cancelled, whatever the call did next.
      if (record.status !== 'working') return;
      record.status = 'completed';
      record.statusMessage = undefined;
      // What `tools/call` would have answered, whole: on this wire a result
      // carries `resultType`, which the SDK stamps on an answer it sends
      // itself and cannot stamp on one kept here. Without it the official
      // client refuses the finished task ("failed schema validation").
      const shaped = (result && typeof result === 'object' ? result : {}) as Record<string, unknown>;
      record.result = { ...shaped, content: Array.isArray(shaped.content) ? shaped.content : [], resultType: 'complete' };
      record.lastUpdatedAt = new Date(this.now()).toISOString();
    });
    return { resultType: 'task', ...this.wire(record) };
  }

  get(taskId: string): WireTask | undefined {
    this.sweep();
    const record = this.tasks.get(taskId);
    return record && this.wire(record);
  }

  /**
   * Stop following a task. Cooperative, as the specification says: the
   * person's prompt is closed, but a tool that had already started may still
   * finish. `false` when there is no such task.
   */
  cancel(taskId: string): boolean {
    this.sweep();
    const record = this.tasks.get(taskId);
    if (!record) return false;
    if (record.status === 'working') {
      record.status = 'cancelled';
      record.statusMessage = undefined;
      record.lastUpdatedAt = new Date(this.now()).toISOString();
      try { record.cancel(); } catch { /* the dispatch may already be gone */ }
    }
    return true;
  }

  has(taskId: string): boolean {
    this.sweep();
    return this.tasks.has(taskId);
  }

  private wire(record: TaskRecord): WireTask {
    return {
      taskId: record.taskId,
      status: record.status,
      ...(record.statusMessage ? { statusMessage: record.statusMessage } : {}),
      createdAt: record.createdAt,
      lastUpdatedAt: record.lastUpdatedAt,
      ttlMs: TASK_TTL_MS,
      pollIntervalMs: TASK_POLL_INTERVAL_MS,
      ...(record.status === 'completed' ? { result: record.result } : {}),
    };
  }

  /** Forget what has outlived its time. On use, never on a timer: nothing here should keep a process alive. */
  private sweep(): void {
    const now = this.now();
    for (const [taskId, record] of this.tasks) {
      if (record.expiresAt > now) continue;
      if (record.status === 'working') { try { record.cancel(); } catch { /* gone */ } }
      this.tasks.delete(taskId);
    }
  }
}

/** Whether this request declared the Tasks extension. Per request, never remembered: the specification forbids inferring it. */
export function requestDeclaresTasks(ctx: unknown): boolean {
  const envelope = (ctx as { mcpReq?: { envelope?: Record<string, unknown> | null } } | null)?.mcpReq?.envelope;
  const capabilities = envelope?.[CLIENT_CAPABILITIES_META_KEY] as { extensions?: Record<string, unknown> } | undefined;
  const declared = capabilities?.extensions?.[TASKS_EXTENSION_ID];
  return declared !== undefined && declared !== null && typeof declared === 'object';
}

const taskIdParams = z.looseObject({ taskId: z.string() });

/**
 * Serve `tasks/get`, `tasks/update` and `tasks/cancel` on this server. The
 * capability itself is declared with the server's others (build-server.ts).
 */
export function attachTasks(server: McpServer, store: TaskStore): void {
  const requireDeclared = (ctx: unknown): void => {
    if (requestDeclaresTasks(ctx)) return;
    throw new MissingRequiredClientCapabilityError({ requiredCapabilities: { extensions: { [TASKS_EXTENSION_ID]: {} } } });
  };
  const notFound = (taskId: string): never => {
    throw new ProtocolError(ProtocolErrorCode.InvalidParams, `Task not found: ${taskId}. It may have expired, or the server that held it has restarted.`);
  };
  const lowLevel = server.server;

  lowLevel.setRequestHandler('tasks/get', { params: taskIdParams }, async (params, ctx) => {
    requireDeclared(ctx);
    return (store.get(params.taskId) ?? notFound(params.taskId)) as unknown as Record<string, unknown>;
  });

  // We never ask the client for anything, so there is never an outstanding
  // request to answer. The specification has a server ignore answers to keys
  // it does not know, and acknowledge.
  lowLevel.setRequestHandler('tasks/update', { params: taskIdParams }, async (params, ctx) => {
    requireDeclared(ctx);
    if (!store.has(params.taskId)) notFound(params.taskId);
    return {};
  });

  lowLevel.setRequestHandler('tasks/cancel', { params: taskIdParams }, async (params, ctx) => {
    requireDeclared(ctx);
    if (!store.cancel(params.taskId)) notFound(params.taskId);
    return {};
  });
}

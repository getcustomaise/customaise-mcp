/**
 * Tool envelope — the single seam every tool handler passes through.
 *
 * Two cross-cutting concerns live here so that `server.ts` stays a
 * description of what each tool does:
 *
 *   1. Machine-readable errors.
 *   2. Client identity on 2026-07-28 connections.
 *   3. Abort propagation, so an abandoned call closes its consent modal.
 *   4. Tasks: a call that is waiting on a person answers with a task, for a
 *      client that declared the Tasks extension on that request (tasks.ts).
 *
 * ── Who may stop a call that became a task ───────────────────────────
 *
 * A call's dispatch is stopped by the request's own abort signal: the caller
 * went away, so its consent modal closes. Once the call has answered with a
 * task that request is over, and its signal says nothing about whether
 * anyone still wants the work. So a call that MAY become a task runs under an
 * abort controller of its own, which follows the request's signal only until
 * the task exists. After that only `tasks/cancel` (or the task's expiry)
 * stops it. Wired the simple way, every task would have died the moment it
 * was returned.
 *
 * ── Where abort propagation reaches ──────────────────────────────────
 *
 * Both doors. Measured on each:
 *
 *   loopback HTTP (the CLI)  — the client's abort closes the request stream,
 *                              the daemon turns that into an
 *                              `AbortController` on the `Request`, and
 *                              `ctx.mcpReq.signal` fires.
 *   stdio (an IDE)           — the client sends `notifications/cancelled`,
 *                              which the stdio transport delivers on to the
 *                              Protocol layer, which aborts the controller it
 *                              holds for that request id. Same signal, same
 *                              handler, same consent-modal teardown.
 *
 * This comment previously asserted that stdio does NOT abort. That was
 * wrong, and wrong in the direction that stops someone relying on a
 * mechanism that works. The probe behind it passed the abort signal to
 * `callTool` incorrectly (v2 takes `callTool(params, options)`, two
 * arguments), so the client never emitted the notification and the server
 * was correctly reporting that nothing had asked it to stop. Re-probed with
 * the signal in the right place: `ABORT_FIRED=true`.
 *
 * ── Why errors need shaping ──────────────────────────────────────────
 *
 * An error thrown from a `tools/call` handler does NOT reach the client as
 * a protocol error. The SDK catches it and flattens it into
 * `{ isError: true, content: [{ type: 'text', text: message }] }` — the
 * code is discarded and so is the `data`. Measured on both protocol eras.
 *
 * That leaves a caller nothing to branch on except the message string.
 * Sixteen of the eighteen handlers let a `dispatchTool` rejection
 * propagate, so in practice "you are out of quota", "the extension is
 * closed" and "sign in first" all arrive as indistinguishable prose. An
 * IDE agent cannot tell them apart today; a CLI mapping failures to exit
 * codes could not be written at all.
 *
 * `structuredContent` survives intact in both eras, so that is where the
 * machine half goes. `content` still carries the sentence, because the two
 * fields serve two readers: a CLI parses the first, the model on the other
 * end of an IDE session reads the second.
 *
 * ── Why the codes are not the discriminator ──────────────────────────
 *
 * `error.type` is a stable string; the numeric code is carried alongside
 * for continuity with `cap-state.ts` but nothing should branch on it. The
 * 2026-07-28 revision reserved `-32020`..`-32099` for the specification,
 * which is why the numbers moved once already (-3202x to -4002x in 3.2.0)
 * while every string stayed put.
 */

import {
  ERROR_CODE_AUTH_REQUIRED,
  ERROR_CODE_CAP_EXCEEDED,
  ERROR_CODE_DISPATCH_TIMEOUT,
  ERROR_CODE_EXTENSION_OUTDATED,
  ERROR_CODE_INTEGRITY_VIOLATION,
} from './cap-state.js';
import { withRequestContext } from './request-context.js';
import { requestDeclaresTasks, WAITING_ON_PERSON, type TaskStore } from './tasks.js';

/** Stable discriminators. Callers branch on these, never on the number. */
export const ERROR_TYPES = {
  AUTH_REQUIRED: 'auth_required',
  CAP_EXCEEDED: 'cap_exceeded',
  EXTENSION_UNREACHABLE: 'extension_unreachable',
  EXTENSION_OUTDATED: 'extension_outdated',
  INTEGRITY_VIOLATION: 'integrity_violation',
  INTERNAL: 'internal_error',
} as const;

const CODE_TO_TYPE: Record<number, string> = {
  [ERROR_CODE_AUTH_REQUIRED]: ERROR_TYPES.AUTH_REQUIRED,
  [ERROR_CODE_CAP_EXCEEDED]: ERROR_TYPES.CAP_EXCEEDED,
  [ERROR_CODE_DISPATCH_TIMEOUT]: ERROR_TYPES.EXTENSION_UNREACHABLE,
  [ERROR_CODE_EXTENSION_OUTDATED]: ERROR_TYPES.EXTENSION_OUTDATED,
  [ERROR_CODE_INTEGRITY_VIOLATION]: ERROR_TYPES.INTEGRITY_VIOLATION,
};

export interface StructuredToolError {
  isError: true;
  structuredContent: { error: Record<string, unknown> & { type: string } };
  content: Array<{ type: 'text'; text: string }>;
}

/**
 * Turn anything a handler threw into a result a caller can branch on.
 *
 * The dispatch path already attaches a `data.type` on most failures
 * (`extension_not_connected`, `dispatch_timeout`, `rate_limit`, …). That
 * is more specific than the code, so it wins; the code map is the
 * fallback for errors raised without one.
 */
export function toStructuredError(err: unknown): StructuredToolError {
  const e = err as { code?: unknown; message?: unknown; data?: unknown } | null;
  const code = typeof e?.code === 'number' ? e.code : undefined;
  const data = (e?.data && typeof e.data === 'object') ? e.data as Record<string, unknown> : {};
  const message = typeof e?.message === 'string' && e.message ? e.message : 'Tool call failed.';

  const type =
    (typeof data.type === 'string' && data.type) ||
    (code !== undefined ? CODE_TO_TYPE[code] : undefined) ||
    ERROR_TYPES.INTERNAL;

  return {
    isError: true,
    structuredContent: { error: { ...data, type, ...(code !== undefined ? { code } : {}), message } },
    content: [{ type: 'text', text: message + (typeof data.recovery === 'string'
      ? '\n' + JSON.stringify({ scriptId: data.scriptId, operationId: data.operationId, outcome: data.outcome, recovery: data.recovery })
      : '') }],
  };
}

/**
 * Wrap `server.registerTool` so every handler registered afterwards gets
 * the envelope. Call BEFORE `registerTools`.
 *
 * `onClientInfo` receives the `io.modelcontextprotocol/clientInfo` envelope
 * entry the first time a request carries one. It is only populated on
 * 2026-07-28 connections; the 2025-era equivalent arrives through the
 * `initialize` handshake and is wired separately by the caller.
 */
export function installToolEnvelope(
  server: { registerTool: (...args: any[]) => unknown },
  opts: {
    onClientInfo?: (info: unknown) => void;
    /**
     * Where a call that is waiting on a person is kept as a task. One per
     * process (createServerFactory makes it, never the factory it returns).
     * Without it no call ever becomes a task.
     */
    tasks?: TaskStore;
    /**
     * How many hand-overs from a script's page are waiting for an agent, as
     * the extension last reported it (it rides on every answer). While it is
     * above zero every successful result says so, which is how an agent that
     * is busy with something else learns the person has sent it something.
     */
    inboxWaiting?: () => number;
  } = {},
): void {
  const CLIENT_INFO_META_KEY = 'io.modelcontextprotocol/clientInfo';
  const registerTool = server.registerTool.bind(server);

  server.registerTool = (name: string, config: unknown, handler: Function) =>
    registerTool(name, config, async (args: unknown, ctx: any) => {
      if (opts.onClientInfo) {
        try { opts.onClientInfo(ctx?.mcpReq?.envelope?.[CLIENT_INFO_META_KEY]); } catch { /* never break a tool call for a label */ }
      }
      // Progress, only when asked for: the spec sends `notifications/progress`
      // solely for requests that carried a `progressToken`. Each consent
      // extension from the extension becomes one tick, which is what lets a
      // client that resets its timeout on progress outlive a long approval.
      const progressToken = ctx?.mcpReq?._meta?.progressToken;
      const notify = ctx?.mcpReq?.notify;
      let ticks = 0;
      const onPending = progressToken !== undefined && typeof notify === 'function'
        ? (info: { expectedTimeoutMs: number; reason: string }) => {
            const seconds = Math.round(info.expectedTimeoutMs / 1000);
            try {
              Promise.resolve(notify({
                method: 'notifications/progress',
                params: {
                  progressToken,
                  progress: ++ticks,
                  message: info.reason.startsWith('script_save:')
                    ? `Customaise ${info.reason}; save deadline in up to ${seconds}s.`
                    : `Waiting for the user to approve in Customaise (${info.reason}); the bridge will wait up to ${seconds}s more.`,
                },
              })).catch(() => { /* a progress frame the client dropped is not an error */ });
            } catch { /* same */ }
          }
        : undefined;
      // Tasks: only a request that declared the extension may be answered
      // with one, and only once the extension says it is waiting on a person.
      const tasks = opts.tasks !== undefined && requestDeclaresTasks(ctx) ? opts.tasks : undefined;
      const requestSignal: AbortSignal | undefined = ctx?.mcpReq?.signal;
      // See "Who may stop a call that became a task" above.
      const own = tasks ? new AbortController() : undefined;
      const followRequest = () => own?.abort(requestSignal?.reason);
      if (own && requestSignal) {
        if (requestSignal.aborted) followRequest();
        else requestSignal.addEventListener('abort', followRequest, { once: true });
      }
      let isTask = false;
      let waitingOnPerson: () => void = () => {};
      const becameTask = new Promise<'task'>((resolve) => { waitingOnPerson = () => resolve('task'); });
      const pending = tasks || onPending
        ? (info: { expectedTimeoutMs: number; reason: string }) => {
            if (tasks && info.reason === WAITING_ON_PERSON) waitingOnPerson();
            // Progress belongs to the request, and a task's request is over:
            // a task has no progress channel, its status message says it.
            if (!isTask) onPending?.(info);
          }
        : undefined;

      // Run inside the request context so the dispatch layer can see this
      // call's abort signal and progress hook without every handler having
      // to pass them down. Never rejects: an error becomes a result.
      const settled = (async () => {
        try {
          const result = await withRequestContext({ signal: own?.signal ?? requestSignal, onPending: pending }, () => handler(args, ctx));
          return name === 'list_handovers' ? result : withInboxNotice(result, opts.inboxWaiting);
        } catch (err) {
          return toStructuredError(err);
        }
      })();
      if (!tasks) return settled;

      const first = await Promise.race([settled.then(() => 'done' as const), becameTask]);
      requestSignal?.removeEventListener('abort', followRequest);
      if (first === 'done') return settled;
      isTask = true;
      const waitingFor = typeof (args as { toolName?: unknown } | null)?.toolName === 'string' ? (args as { toolName: string }).toolName : name;
      return tasks.create({
        statusMessage: `Waiting for the person to approve ${waitingFor} in Customaise.`,
        settled,
        cancel: () => own?.abort(new Error('The client cancelled the task.')),
      });
    });
}

/** The key the notice sits under in `structuredContent`. Ours, so a tool's own data never collides with it. */
export const INBOX_NOTICE_KEY = 'customaiseInbox';

/**
 * Say on a successful result that hand-overs are waiting.
 *
 * In both halves, for the two readers: `structuredContent` for the command
 * line, which lifts the field out and reports it beside the data, and a
 * second text block for the model at the other end of an IDE session. A
 * second block, never text put before the first: the first is the tool's
 * JSON and must stay parseable.
 */
export function withInboxNotice<T>(result: T, inboxWaiting?: () => number): T {
  let waiting = 0;
  try { waiting = Number(inboxWaiting?.()) || 0; } catch { /* a notice must never fail a call */ }
  const shaped = result as { isError?: unknown; structuredContent?: unknown; content?: unknown } | null;
  if (waiting <= 0 || !shaped || typeof shaped !== 'object' || shaped.isError) return result;
  const notice = { waiting, see: 'wait_for_handover (command line: customaise inbox wait)' };
  const structured = shaped.structuredContent;
  return {
    ...shaped,
    ...(structured && typeof structured === 'object' && !Array.isArray(structured)
      ? { structuredContent: { ...structured, [INBOX_NOTICE_KEY]: notice } } : {}),
    content: [
      ...(Array.isArray(shaped.content) ? shaped.content : []),
      // Every agent on this browser reads this, the one that sent the remote's
      // link and any other. It said "the user has handed you 1 item ... call
      // wait_for_handover to take it", which an agent doing unrelated work read
      // as an order about someone else's hand-over (23 November 2026).
      { type: 'text', text: `Customaise inbox: ${waiting === 1 ? '1 hand-over' : waiting + ' hand-overs'} from a script's remote ${waiting === 1 ? 'is' : 'are'} waiting for an agent. If you gave the user a remote's link, take yours with wait_for_handover and that remote's id (command line: customaise inbox wait --remote ID). list_handovers (customaise inbox) shows what is waiting and takes nothing. If none is from a remote you sent, leave it for the agent that did.` },
    ],
  } as T;
}

/**
 * Tasks: a tool call that is waiting on a person answers with a task, for a
 * client that declared the Tasks extension on that request.
 *
 * The SDK has no Tasks runtime, so the store and the three methods are ours
 * (tasks.ts). What keeps them honest is here: every answer is checked against
 * the official wire schemas (`@modelcontextprotocol/ext-tasks`), and the
 * package's own client drives a call from start to result over a real
 * connection.
 *
 * And the rules that are ours:
 *   - only a request that declared the extension is ever handed a task;
 *   - only a call waiting on a PERSON becomes one (a save waiting on its own
 *     deadline does not, a call that answers at once does not);
 *   - once a call is a task, its request ending does not stop it (every task
 *     would otherwise die the moment it was returned); `tasks/cancel` does,
 *     and that closes the person's prompt;
 *   - the approval is never moved into the client: no task ever asks for input.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { createTaskSessionFromClient, resultFromTaskOutcome } from '@modelcontextprotocol/ext-tasks/client';
import { CallToolResultV2Schema, CreateTaskResultV2Schema, GetTaskResultV2Schema, UpdateTaskResultV2Schema, CancelTaskResultV2Schema } from '@modelcontextprotocol/ext-tasks/core/v2';
import { createServerFactory } from '../build-server.js';
import { createDaemonHttpHandler, workspaceHeaders } from '../daemon-http.js';
import { currentRequestContext } from '../request-context.js';
import { installToolEnvelope } from '../tool-envelope.js';
import { TaskStore, TASKS_EXTENSION_ID, TASK_TTL_MS, WAITING_ON_PERSON } from '../tasks.js';

const CAPS = 'io.modelcontextprotocol/clientCapabilities';
const DECLARED = { extensions: { [TASKS_EXTENSION_ID]: {} } };
const tick = (ms = 10) => new Promise((resolve) => setTimeout(resolve, ms));

/** A gate a test opens when "the person approves". */
function gate<T>() {
  let open!: (value: T) => void;
  let fail!: (error: Error) => void;
  const promise = new Promise<T>((resolve, reject) => { open = resolve; fail = reject; });
  return { promise, open, fail };
}

describe('the task store', () => {
  it('keeps a call that is waiting, and gives its result once it settles', async () => {
    const store = new TaskStore();
    const done = gate<unknown>();
    const created = store.create({ statusMessage: 'Waiting for the person to approve x in Customaise.', settled: done.promise, cancel: () => {} });
    assert.equal(CreateTaskResultV2Schema.safeParse(created).success, true);
    assert.match(created.taskId, /^cmt_[0-9a-f-]{36}$/);
    assert.ok(created.taskId.length <= 128 && !/\s/.test(created.taskId), 'Claude Code refuses an id over 128 characters or with a space');
    assert.equal(created.status, 'working');
    assert.equal(created.ttlMs, TASK_TTL_MS);
    // It exists before the answer is sent.
    assert.equal(store.get(created.taskId)?.status, 'working');

    done.open({ content: [{ type: 'text', text: 'ok' }], structuredContent: { ok: true } });
    await tick();
    const finished = store.get(created.taskId)!;
    assert.equal(finished.status, 'completed');
    // The result is what tools/call would have answered, `resultType` included:
    // the official client refuses a finished task whose result lacks it.
    assert.deepEqual(finished.result, { content: [{ type: 'text', text: 'ok' }], structuredContent: { ok: true }, resultType: 'complete' });
    assert.equal(CallToolResultV2Schema.safeParse(finished.result).success, true);
    assert.equal(finished.statusMessage, undefined, 'a finished task is no longer "waiting"');
    assert.equal(GetTaskResultV2Schema.safeParse({ ...finished, resultType: 'complete' }).success, true);
  });

  it('a tool error is a completed task whose result says so, never a failed one', async () => {
    // `failed` is for a JSON-RPC error. The envelope turns every error into a result.
    const store = new TaskStore();
    const created = store.create({ statusMessage: 'w', settled: Promise.resolve({ isError: true, content: [{ type: 'text', text: 'denied' }] }), cancel: () => {} });
    await tick();
    const task = store.get(created.taskId)!;
    assert.equal(task.status, 'completed');
    assert.equal(task.result?.isError, true);
  });

  it('cancel stops the dispatch once, and a cancelled task stays cancelled', async () => {
    const store = new TaskStore();
    const done = gate<unknown>();
    let cancels = 0;
    const created = store.create({ statusMessage: 'w', settled: done.promise, cancel: () => { cancels++; } });
    assert.equal(store.cancel(created.taskId), true);
    assert.equal(store.cancel(created.taskId), true);
    assert.equal(cancels, 1);
    done.open({ content: [] });
    await tick();
    const task = store.get(created.taskId)!;
    assert.equal(task.status, 'cancelled');
    assert.equal(task.result, undefined);
    assert.equal(GetTaskResultV2Schema.safeParse({ ...task, resultType: 'complete' }).success, true);
    assert.equal(store.cancel('cmt_unknown'), false);
  });

  it('forgets a task after its time, and stops one still waiting then', () => {
    let now = 1_000_000;
    const store = new TaskStore(() => now);
    let cancels = 0;
    const created = store.create({ statusMessage: 'w', settled: new Promise(() => {}), cancel: () => { cancels++; } });
    now += TASK_TTL_MS - 1;
    assert.ok(store.get(created.taskId));
    now += 2;
    assert.equal(store.get(created.taskId), undefined);
    assert.equal(cancels, 1);
  });
});

describe('the envelope decides when a call becomes a task', () => {
  /** One tool behind the envelope; `run` is what a test makes it do. */
  function harness(run: (args: unknown) => Promise<unknown>) {
    const store = new TaskStore();
    let wrapped!: (args: unknown, ctx: unknown) => Promise<any>;
    const server = { registerTool: (_name: string, _config: unknown, handler: typeof wrapped) => { wrapped = handler; } };
    installToolEnvelope(server, { tasks: store });
    server.registerTool('call_webmcp_tool', {}, run as never);
    const request = (declared: boolean, extra: Record<string, unknown> = {}) => {
      const controller = new AbortController();
      const notes: unknown[] = [];
      const ctx = { mcpReq: {
        signal: controller.signal,
        envelope: { [CAPS]: declared ? DECLARED : {} },
        notify: async (note: unknown) => { notes.push(note); },
        ...extra,
      } };
      return { controller, notes, call: (args: unknown = { toolName: 'shop_fill' }) => wrapped(args, ctx) };
    };
    return { store, request };
  }
  const waitOnPerson = (reason = WAITING_ON_PERSON) => currentRequestContext().onPending?.({ expectedTimeoutMs: 330_000, reason });

  it('a declared request waiting on a person is answered with a task, and the result follows', async () => {
    const approved = gate<unknown>();
    const { store, request } = harness(async () => { waitOnPerson(); return approved.promise; });
    const answer = await request(true).call();
    assert.equal(answer.resultType, 'task');
    assert.equal(answer.status, 'working');
    assert.equal(answer.statusMessage, 'Waiting for the person to approve shop_fill in Customaise.');
    assert.equal(CreateTaskResultV2Schema.safeParse(answer).success, true);
    assert.equal('inputRequests' in answer, false, 'the approval is never moved into the client');

    approved.open({ content: [{ type: 'text', text: 'filled' }] });
    await tick();
    assert.deepEqual(store.get(answer.taskId)?.result, { content: [{ type: 'text', text: 'filled' }], resultType: 'complete' });
  });

  it('a request that did not declare the extension is never handed a task, however long it waits', async () => {
    const approved = gate<unknown>();
    const { request } = harness(async () => { waitOnPerson(); return approved.promise; });
    const call = request(false, { _meta: { progressToken: 't1' } });
    const pending = call.call();
    await tick(30);
    approved.open({ content: [{ type: 'text', text: 'filled' }] });
    assert.deepEqual(await pending, { content: [{ type: 'text', text: 'filled' }] });
    // And it still gets the progress tick that keeps its own timeout from firing.
    assert.equal(call.notes.length, 1);
  });

  it('a call that answers at once is a plain result, declared or not', async () => {
    const { request } = harness(async () => ({ content: [{ type: 'text', text: 'fast' }] }));
    assert.deepEqual(await request(true).call(), { content: [{ type: 'text', text: 'fast' }] });
  });

  it('a save waiting on its own deadline is not a task: no person is being waited on', async () => {
    const saved = gate<unknown>();
    const { request } = harness(async () => { waitOnPerson('script_save:validating'); return saved.promise; });
    const pending = request(true).call();
    await tick(30);
    saved.open({ content: [{ type: 'text', text: 'saved' }] });
    assert.deepEqual(await pending, { content: [{ type: 'text', text: 'saved' }] });
  });

  it('an error while waiting is the task\'s result, shaped as every tool error is', async () => {
    const approved = gate<unknown>();
    const { store, request } = harness(async () => { waitOnPerson(); return approved.promise; });
    const answer = await request(true).call();
    approved.fail(Object.assign(new Error('The user denied the request.'), { code: -40025, data: { type: 'consent_denied' } }));
    await tick();
    const result = store.get(answer.taskId)!.result as { isError: boolean; structuredContent: { error: { type: string } } };
    assert.equal(result.isError, true);
    assert.equal(result.structuredContent.error.type, 'consent_denied');
  });

  it('before it is a task, the request going away stops the call', async () => {
    let signal: AbortSignal | undefined;
    const { request } = harness(async () => {
      signal = currentRequestContext().signal;
      return new Promise((_resolve, reject) => signal!.addEventListener('abort', () => reject(new Error('aborted'))));
    });
    const call = request(true);
    const pending = call.call();
    await tick();
    call.controller.abort(new Error('client went away'));
    assert.equal((await pending).isError, true);
    assert.equal(signal?.aborted, true);
  });

  it('once it is a task, the request ending does not stop it; tasks/cancel does', async () => {
    let signal: AbortSignal | undefined;
    const { store, request } = harness(async () => {
      signal = currentRequestContext().signal;
      waitOnPerson();
      return new Promise((_resolve, reject) => signal!.addEventListener('abort', () => reject(new Error('aborted'))));
    });
    const call = request(true);
    const answer = await call.call();
    assert.equal(answer.resultType, 'task');
    // The request is over. However its signal ends, the person can still approve.
    call.controller.abort(new Error('request finished'));
    await tick();
    assert.equal(signal?.aborted, false, 'the call died with the request that returned its task');
    assert.equal(store.get(answer.taskId)?.status, 'working');

    assert.equal(store.cancel(answer.taskId), true);
    assert.equal(signal?.aborted, true, 'cancelling the task did not stop the dispatch, so the person\'s prompt stays open');
    await tick();
    assert.equal(store.get(answer.taskId)?.status, 'cancelled');
  });

  it('a task sends no progress: its request is over', async () => {
    const approved = gate<unknown>();
    const { request } = harness(async () => { waitOnPerson(); await tick(20); waitOnPerson(); return approved.promise; });
    const call = request(true, { _meta: { progressToken: 't1' } });
    const answer = await call.call();
    assert.equal(answer.resultType, 'task');
    const sentBefore = call.notes.length;
    await tick(60);
    assert.equal(call.notes.length, sentBefore);
    approved.open({ content: [] });
  });
});

describe('a client follows a task over a real connection', () => {
  let server: http.Server;
  let url: string;
  let approve: (value: unknown) => void = () => {};
  let dispatchSignal: AbortSignal | undefined;
  let id = 0;

  before(async () => {
    const bridge = {
      setOwnClientInfo() {}, onPush() {}, getSystemStatus: () => null, getSessionSnapshot: () => ({}),
      request: async () => ({}), close: async () => {}, start: async () => {},
      role: 'leader' as const, isConnected: false,
      // The extension, as far as the server can tell: a tool that needs
      // approval reports that it is waiting, then answers when approved.
      dispatchTool: async (tool: string, args: { toolName?: string }) => {
        if (tool !== 'call_webmcp_tool') return {};
        if (args.toolName === 'page_read') return { result: 'read at once' };
        dispatchSignal = currentRequestContext().signal;
        currentRequestContext().onPending?.({ expectedTimeoutMs: 330_000, reason: WAITING_ON_PERSON });
        return new Promise((resolve, reject) => {
          approve = resolve;
          dispatchSignal?.addEventListener('abort', () => reject(new Error('dispatch cancelled')));
        });
      },
    };
    const factory = createServerFactory({ bridge: bridge as never, fileWatcher: { stop() {} } as never, log: () => {}, reportClientIdentity: false });
    const handler = createMcpHandler(factory);
    server = http.createServer(createDaemonHttpHandler({
      authorize: () => true,
      fetch: (request) => handler.fetch(request),
      activeWorkspaces: new Map(),
    }));
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    url = `http://127.0.0.1:${(server.address() as { port: number }).port}/mcp`;
  });

  after(async () => { await new Promise((resolve) => server?.close(resolve)); });

  /** One request on the 2026-07-28 wire, as a client frames it. */
  async function post(body: Record<string, unknown>): Promise<{ result?: any; error?: { code: number; message: string; data?: any } }> {
    const params = (body.params ?? {}) as { taskId?: string; name?: string };
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        'mcp-protocol-version': '2026-07-28',
        'mcp-method': String(body.method),
        ...(params.taskId ? { 'mcp-name': params.taskId } : params.name ? { 'mcp-name': params.name } : {}),
        ...workspaceHeaders(process.cwd(), true),
      },
      body: JSON.stringify(body),
    });
    const text = await response.text();
    return JSON.parse(text.startsWith('{') ? text : text.split('\n').find((line) => line.startsWith('data:'))!.slice(5));
  }
  const rpc = (method: string, params: Record<string, unknown>, capabilities: Record<string, unknown> = DECLARED) => post({
    jsonrpc: '2.0', id: ++id, method,
    params: { ...params, _meta: {
      'io.modelcontextprotocol/protocolVersion': '2026-07-28',
      'io.modelcontextprotocol/clientInfo': { name: 'tasks-test', version: '0.0.0' },
      [CAPS]: capabilities,
    } },
  });
  const callTool = (toolName: string, capabilities?: Record<string, unknown>) =>
    rpc('tools/call', { name: 'call_webmcp_tool', arguments: { tabId: 1, toolName, toolArgs: {} } }, capabilities);

  it('the server declares Tasks beside Skills', async () => {
    const { result } = await rpc('server/discover', {});
    assert.deepEqual(result.capabilities.extensions, {
      [TASKS_EXTENSION_ID]: {},
      'io.modelcontextprotocol/skills': {},
    });
  });

  it('a tool that needs approval answers with a task; polling finds the result once the person approves', async () => {
    const { result: created } = await callTool('shop_fill');
    assert.equal(created.resultType, 'task');
    assert.equal(CreateTaskResultV2Schema.safeParse(created).success, true, JSON.stringify(created));

    const { result: working } = await rpc('tasks/get', { taskId: created.taskId });
    assert.equal(working.status, 'working');
    assert.match(working.statusMessage, /approve shop_fill in Customaise/);
    assert.equal(GetTaskResultV2Schema.safeParse(working).success, true, JSON.stringify(working));

    // Answering a question nobody asked is acknowledged and changes nothing.
    const { result: updated } = await rpc('tasks/update', { taskId: created.taskId, inputResponses: {} });
    assert.equal(UpdateTaskResultV2Schema.safeParse(updated).success, true);

    approve({ result: { filled: 3 } });
    await tick(30);
    const { result: finished } = await rpc('tasks/get', { taskId: created.taskId });
    assert.equal(finished.status, 'completed');
    assert.equal(GetTaskResultV2Schema.safeParse(finished).success, true, JSON.stringify(finished));
    assert.equal(CallToolResultV2Schema.safeParse(finished.result).success, true, JSON.stringify(finished.result));
    assert.match(JSON.stringify(finished.result), /"filled":3/);
    assert.notEqual(finished.result.isError, true);
  });

  it('the same call from a client without Tasks waits and answers as it always has', async () => {
    const pending = callTool('shop_fill', {});
    await tick(50);
    approve({ result: { filled: 1 } });
    const { result } = await pending;
    assert.equal(result.resultType, 'complete');
    assert.match(JSON.stringify(result), /"filled":1/);
  });

  it('a tool that needs no approval answers at once, even to a client with Tasks', async () => {
    const { result } = await callTool('page_read');
    assert.equal(result.resultType, 'complete');
    assert.match(JSON.stringify(result), /read at once/);
  });

  it('cancelling the task stops the dispatch, which is what closes the person\'s prompt', async () => {
    const { result: created } = await callTool('shop_fill');
    assert.equal(dispatchSignal?.aborted, false);
    const { result: cancelled } = await rpc('tasks/cancel', { taskId: created.taskId });
    assert.equal(CancelTaskResultV2Schema.safeParse(cancelled).success, true);
    assert.equal(dispatchSignal?.aborted, true);
    const { result: after } = await rpc('tasks/get', { taskId: created.taskId });
    assert.equal(after.status, 'cancelled');
    assert.equal(GetTaskResultV2Schema.safeParse(after).success, true);
  });

  it('refuses an id it does not hold, and a client that did not declare the extension', async () => {
    for (const method of ['tasks/get', 'tasks/update', 'tasks/cancel']) {
      const unknown = await rpc(method, { taskId: 'cmt_00000000-0000-4000-8000-000000000000', inputResponses: {} });
      assert.equal(unknown.error?.code, -32602, method);
      const undeclared = await rpc(method, { taskId: 'cmt_00000000-0000-4000-8000-000000000000', inputResponses: {} }, {});
      assert.equal(undeclared.error?.code, -32021, method);
      assert.deepEqual(undeclared.error?.data?.requiredCapabilities, { extensions: { [TASKS_EXTENSION_ID]: {} } });
    }
  });

  it('the official Tasks client drives a call from start to result', async () => {
    const client = new Client({ name: 'tasks-test', version: '0.0.0' }, { versionNegotiation: { mode: 'auto' } });
    await client.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: workspaceHeaders(process.cwd(), true) } }));
    const session = createTaskSessionFromClient(client, {
      endpointId: 'customaise-test',
      // The SDK's own client refuses a task answer ("Unsupported result type
      // 'task' for tools/call"), which is why the package asks for a raw path.
      rawDispatch: async (request) => {
        // The package frames the request; the host gives it an id and sends it.
        const answer = await post({ jsonrpc: '2.0', id: ++id, ...(request as Record<string, unknown>) });
        return answer.error ? { kind: 'error', error: answer.error as never } : { kind: 'result', result: answer.result };
      },
      v2RequestFraming: {
        protocolVersion: '2026-07-28',
        clientInfo: { name: 'tasks-test', version: '0.0.0' },
        clientCapabilities: DECLARED,
      },
    });
    try {
      const execution = await session.callTool('call_webmcp_tool', { tabId: 1, toolName: 'shop_fill', toolArgs: {} });
      const settling = execution.settle();
      await tick(100);
      approve({ result: { filled: 7 } });
      const { outcome, lastTask } = await settling;
      assert.match(JSON.stringify(resultFromTaskOutcome(outcome)), /"filled":7/);
      assert.equal(lastTask?.status, 'completed');
    } finally {
      await session.close();
      await client.close().catch(() => {});
    }
  });
});

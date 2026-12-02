/**
 * Requests the SDK's client cannot make: a `tools/call` that may be answered
 * with a task, and the three methods that follow one.
 *
 * The client (2.4.0) refuses a task answer outright ("Unsupported result type
 * 'task' for tools/call"), and declares client capabilities once for every
 * request it sends. A detached call needs the opposite on both counts: accept
 * a task, and declare the Tasks extension on that one request only, since
 * declaring it is what allows the server to answer with one. So these few
 * requests are framed here, on the same 2026-07-28 wire and to the same
 * daemon, with the same token and workspace headers as every other.
 */
import { TOKEN_HEADER, type DaemonRecord } from '../daemon.js';
import { agentHeaders, workspaceHeaders } from '../daemon-http.js';
import { PKG_VERSION } from '../build-server.js';
import { TASKS_EXTENSION_ID } from '../tasks.js';

export interface RpcError { code: number; message: string; data?: unknown }
export type RpcAnswer = { result: Record<string, any>; error?: undefined } | { result?: undefined; error: RpcError };

export function createTaskRpc(record: DaemonRecord): (method: string, params: Record<string, unknown>, timeoutMs?: number) => Promise<RpcAnswer> {
  let id = 0;
  return async (method, params, timeoutMs = 30_000) => {
    const named = typeof params.taskId === 'string' ? params.taskId : typeof params.name === 'string' ? params.name : undefined;
    const response = await fetch(`http://127.0.0.1:${record.port}/mcp`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        'mcp-protocol-version': '2026-07-28',
        'mcp-method': method,
        ...(named === undefined ? {} : { 'mcp-name': named }),
        [TOKEN_HEADER]: record.token,
        ...workspaceHeaders(process.cwd(), record.workspaceEncoding === 'uri'),
        ...agentHeaders(),
      },
      body: JSON.stringify({
        jsonrpc: '2.0', id: ++id, method,
        params: { ...params, _meta: {
          'io.modelcontextprotocol/protocolVersion': '2026-07-28',
          'io.modelcontextprotocol/clientInfo': { name: 'customaise-cli', version: PKG_VERSION },
          'io.modelcontextprotocol/clientCapabilities': { extensions: { [TASKS_EXTENSION_ID]: {} } },
        } },
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await response.text();
    // One JSON answer, or an event stream whose last message with our id is it.
    const messages = text.trimStart().startsWith('{')
      ? [text]
      : text.split('\n').filter((line) => line.startsWith('data:')).map((line) => line.slice(5));
    for (const message of messages.reverse()) {
      let parsed: { id?: unknown; result?: Record<string, any>; error?: RpcError; message?: string };
      try { parsed = JSON.parse(message); } catch { continue; }
      if (parsed.error) return { error: parsed.error };
      if (parsed.result) return { result: parsed.result };
      // The daemon's own refusals (a bad token, a missing workspace) are not JSON-RPC.
      if (typeof parsed.message === 'string') return { error: { code: response.status, message: parsed.message } };
    }
    return { error: { code: response.status, message: `The daemon answered ${response.status} with nothing this command line can read.` } };
  };
}

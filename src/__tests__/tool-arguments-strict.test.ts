/**
 * An argument a tool does not take is refused, and nothing reaches the
 * browser. zod drops names a plain object schema does not list, so
 * `call_webmcp_tool` with `args` where it takes `toolArgs` ran the page's tool
 * with no arguments and answered as if all was well (13 December 2026, found
 * with the CLI's matching fault). Every tool's input schema is strict, and the
 * schema an agent reads says so (`additionalProperties: false`).
 */
import { describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { McpServer, InMemoryTransport } from '@modelcontextprotocol/server';
import { Client } from '@modelcontextprotocol/client';
import { registerTools } from '../server.js';
import { installToolEnvelope } from '../tool-envelope.js';

async function connect() {
  const server = new McpServer({ name: 'customaise', version: 'test' }, { capabilities: { tools: {} } });
  installToolEnvelope(server);
  const bridge = {
    dispatchTool: mock.fn(async () => ({ success: true, result: { ok: true } })),
    onPush: () => {},
    getSystemStatus: () => null,
    getSessionSnapshot: () => ({}),
  };
  registerTools(server, bridge as any);
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: 'strict-test', version: '1.0.0' });
  await client.connect(clientSide);
  return { client, bridge };
}

describe('tool arguments', () => {
  it('a name call_webmcp_tool does not take is refused, and nothing is sent', async () => {
    const { client, bridge } = await connect();
    const result: any = await client.callTool({ name: 'call_webmcp_tool', arguments: { toolName: 'mail_needs_reply', args: { brief_only: true } } })
      .catch((error: Error) => ({ isError: true, content: [{ type: 'text', text: error.message }] }));
    assert.equal(result.isError, true);
    assert.match(result.content[0].text, /"args"/);
    assert.equal(bridge.dispatchTool.mock.callCount(), 0);
  });

  it('every tool says it takes only the names it lists', async () => {
    const { client } = await connect();
    const { tools } = await client.listTools();
    assert.ok(tools.length >= 26, `only ${tools.length} tools`);
    for (const tool of tools) {
      assert.equal((tool.inputSchema as any).additionalProperties, false, `${tool.name} allows other names`);
    }
  });
});

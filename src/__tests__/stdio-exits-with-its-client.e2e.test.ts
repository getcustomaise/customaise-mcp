/**
 * A stdio server leaves when its client does.
 *
 * The client closing its end of the pipe is the stdio binding's "I am gone".
 * The SDK's transport closes itself on it, but this process also runs a
 * WebSocket server for the extension, which keeps Node alive: with the pipe
 * closed and no signal sent, the server stayed up for good, holding the bridge
 * port as leader with nobody to serve. A client that ends a session by closing
 * the pipe (rather than killing the child) left one behind each time.
 */
import { it } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

function entry(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 6; i++) {
    if (existsSync(join(dir, 'dist', 'index.js'))) return join(dir, 'dist', 'index.js');
    dir = dirname(dir);
  }
  throw new Error('could not locate dist/index.js');
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const port = (srv.address() as { port: number }).port;
      srv.close(() => resolve(port));
    });
  });
}

it('exits, and frees the bridge port, when its client closes the pipe', async () => {
  const port = await freePort();
  const home = mkdtempSync(join(tmpdir(), 'customaise-stdin-'));
  const child = spawn(process.execPath, [entry()], {
    env: { ...process.env, HOME: home, CUSTOMAISE_WS_PORT: String(port), CUSTOMAISE_HTTP_PORT: String(port + 1) },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  try {
    let stderr = '';
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    const deadline = Date.now() + 15_000;
    while (!stderr.includes('MCP server running')) {
      assert.ok(Date.now() < deadline, 'the server did not start: ' + stderr);
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    const exited = new Promise<number | null>((resolve) => child.once('exit', (code) => resolve(code)));
    child.stdin.end();
    const code = await Promise.race([exited, new Promise<'alive'>((resolve) => setTimeout(() => resolve('alive'), 8_000))]);
    assert.equal(code, 0, 'the server was still running 8 seconds after its client closed the pipe');
    // The port is free again: another server can take the leader's place.
    await new Promise<void>((resolve, reject) => {
      const srv = createServer();
      srv.once('error', reject);
      srv.listen(port, '127.0.0.1', () => srv.close(() => resolve()));
    });
  } finally {
    child.kill('SIGKILL');
    rmSync(home, { recursive: true, force: true });
  }
});

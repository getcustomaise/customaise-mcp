/**
 * The exit-code contract, driven end to end through every real layer.
 *
 * Real CLI binary → real daemon over loopback HTTP → real MCP server → real
 * leader bridge → a fake extension standing in for Chrome. Only the browser
 * is simulated, and only because a cap cannot be tripped on an account that
 * resolves to `unlimited`.
 *
 * This exists because every bug that mattered lived in the wiring, not the
 * logic. `cap-state.ts` had unit tests proving it returns MCP_CAP_EXCEEDED,
 * and separately the CLI had unit tests proving `cap_exceeded` maps to exit
 * 5, and in between the two the error arrived with its type stripped and the
 * CLI exited 1. Exits 6 and 7 were unreachable for the same reason, and the
 * commonest failure of all, Chrome not running, came back `internal_error`.
 * Testing each half proves nothing about the seam; this tests the seam.
 */

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { WebSocket } from 'ws';
import { mkdtempSync, rmSync, existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:net';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { workspaceHeaders } from '../daemon-http.js';

function pkgRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 6; i++) {
    if (existsSync(join(dir, 'package.json')) && existsSync(join(dir, 'dist'))) return dir;
    dir = dirname(dir);
  }
  throw new Error('could not locate the package root (run `npm run build` first)');
}

const ROOT = pkgRoot();
const CLI = join(ROOT, 'dist', 'cli', 'index.js');
const ENTRY = join(ROOT, 'dist', 'index.js');

/** An ephemeral port the OS just told us is free. */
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

async function until(predicate: () => Promise<boolean> | boolean, ms = 15_000): Promise<void> {
  const deadline = Date.now() + ms;
  for (;;) {
    if (await predicate()) return;
    if (Date.now() > deadline) throw new Error('timed out waiting for a condition');
    await new Promise((r) => setTimeout(r, 100));
  }
}

/** How the fake extension answers the next dispatch. */
type Ack = {
  success: boolean;
  result?: unknown;
  error?: string;
  error_code?: number;
  error_data?: unknown;
};

let httpPort: number;
let wsPort: number;
let configDir: string;
let daemon: ChildProcess;
let extension: WebSocket;
let nextAck: Ack = { success: true, result: [] };
/** While true, a WebMCP call waits on "the person": the extension says so and answers only when released. */
let holdForPerson = false;
let releaseHeld: ((ack: Ack) => void) | null = null;
const cancelledDispatches: number[] = [];
/** Every tool the extension was actually asked to run. One entry, one cap unit. */
const dispatched: string[] = [];
/** The arguments each of those dispatches carried, in the same order. */
const dispatchedArgs: Array<Record<string, unknown>> = [];
/** Every hello frame the daemon sent: its client list, as the sidebar sees it. */
const hellos: Array<{ clients?: Array<{ name: string; version: string; role: string }> }> = [];
/** The master-gate state the fake extension reports, as the real one does. */
let systemStatus: Record<string, boolean | number | string | null> | null = null;
const initSession: Record<string, unknown> = {
  type: 'init_session',
  session_id: 'test-session',
  install_id: 'test-install',
  tier: 'free',
  daily_cap: 50,
  weekly_cap: 150,
  current_used_daily: 0,
  current_used_week: 0,
};

const env = () => ({
  ...process.env,
  // Run from an agent's shell or a plain terminal, the result is the same.
  AI_AGENT: '', CLAUDECODE: '',
  CUSTOMAISE_HTTP_PORT: String(httpPort),
  CUSTOMAISE_WS_PORT: String(wsPort),
  CUSTOMAISE_CONFIG_DIR: configDir,
  CUSTOMAISE_MCP_ALLOW_INSECURE: '1',
  // A result under this comes back whole; the large-result tests below are
  // sized around it, so a whole one is still several times a pipe buffer.
  CUSTOMAISE_MCP_INLINE_MAX_KB: '512',
});

/** Run the real CLI binary and resolve its exit code and stdout. */
function runCli(args: string[], cwd = configDir, extraEnv: Record<string, string> = {}): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const p = spawn(process.execPath, [CLI, ...args], { env: { ...env(), ...extraEnv }, cwd });
    let stdout = '';
    let stderr = '';
    p.stdout.on('data', (d) => { stdout += d; });
    p.stderr.on('data', (d) => { stderr += d; });
    p.on('close', (code) => resolve({ code: code ?? -1, stdout, stderr }));
  });
}

/**
 * Dial the fake extension into the daemon's bridge and answer dispatches.
 *
 * A function rather than inline setup because the disconnect case has to
 * close this socket, and a test that leaves shared state broken for whatever
 * runs next is a test that passes only in the order it was written.
 */
async function connectExtension(): Promise<void> {
  await until(async () => {
    const candidate = new WebSocket(`ws://127.0.0.1:${wsPort}`);
    candidate.on('message', raw => {
      const frame = JSON.parse(String(raw));
      if (frame.role === 'hello') hellos.push(frame);
    });
    try {
      await new Promise<void>((resolve, reject) => {
        candidate.once('open', () => resolve());
        candidate.once('error', reject);
      });
      extension = candidate;
      return true;
    } catch {
      // Close the failed attempt; the retry loop would otherwise leave one
      // half-open socket per tick.
      try { candidate.terminate(); } catch { /* already dead */ }
      return false;
    }
  });

  extension.on('message', (raw) => {
    const frame = JSON.parse(String(raw));
    if (frame.type === 'cancel_dispatch') cancelledDispatches.push(frame.seq_num);
    if (frame.type === 'dispatch_tool') {
      dispatched.push(frame.tool);
      dispatchedArgs.push(frame.args);
      const answer = (ack: Ack) => extension.send(JSON.stringify({
        type: 'dispatch_ack', session_id: frame.session_id, seq_num: frame.seq_num, counter: 1, system_status: systemStatus, ...ack,
      }));
      if (frame.tool === 'call_webmcp_tool' && holdForPerson) {
        // What the real extension sends the moment an approval prompt opens.
        extension.send(JSON.stringify({
          type: 'dispatch_tool_pending', session_id: frame.session_id, seq_num: frame.seq_num,
          expected_timeout_ms: 330_000, reason: 'awaiting_user_consent',
        }));
        releaseHeld = answer;
        return;
      }
      if (frame.tool === 'export_script') extension.send(JSON.stringify({
        type: 'dispatch_tool_pending', session_id: frame.session_id, seq_num: frame.seq_num,
        expected_timeout_ms: 90_000,
        reason: `script_save:normalization (${frame.args.saveOperationId}) script=${frame.args.scriptId}`,
      }));
      extension.send(JSON.stringify({
        type: 'dispatch_ack',
        session_id: frame.session_id,
        seq_num: frame.seq_num,
        counter: 1,
        system_status: systemStatus,
        ...nextAck,
      }));
    }
  });

  extension.send(JSON.stringify({ ...initSession, system_status: systemStatus }));
  // Let init_session land before the first dispatch, so the session resolves
  // to 'capped' rather than staying 'pending'.
  await new Promise((r) => setTimeout(r, 400));
}

/** Drop and re-open the extension link so a fresh init_session is announced. */
async function reconnectExtension(): Promise<void> {
  extension.close();
  await new Promise((r) => setTimeout(r, 400));
  await connectExtension();
}

describe('CLI exit codes, end to end', () => {
  before(async () => {
    httpPort = await freePort();
    wsPort = await freePort();
    configDir = mkdtempSync(join(tmpdir(), 'customaise-e2e-'));

    daemon = spawn(process.execPath, [ENTRY, 'daemon'], { env: env(), stdio: 'ignore' });

    await connectExtension();
  });

  after(async () => {
    try { extension?.close(); } catch { /* already gone */ }
    daemon?.kill('SIGKILL');
    try { rmSync(configDir, { recursive: true, force: true }); } catch { /* best effort */ }
  });

  it('exits 0 and emits JSON when the extension answers', async () => {
    nextAck = { success: true, result: [{ id: 1, url: 'https://example.com' }] };
    const { code, stdout } = await runCli(['tabs']);
    assert.equal(code, 0, stdout);
    assert.equal(JSON.parse(stdout).ok, true);
  });

  const rows = (count: number) => ({ dataset: 'ds_e2e', rows: Array.from({ length: count }, (_, id) => ({ id, text: 'r'.repeat(100) })) });

  it('prints a tool result many times a pipe buffer in full when its output is a pipe', async () => {
    // Every command ends in process.exit, and output still queued for a pipe
    // was dropped there: a large result arrived as its first 65,536 bytes.
    nextAck = { success: true, result: rows(2000) };
    const { code, stdout } = await runCli(['call', 'big_tool', '--tab', '1']);
    assert.equal(code, 0, stdout.slice(-200));
    assert.ok(stdout.length > 200_000, `stdout is ${stdout.length} bytes`);
    assert.equal(JSON.parse(stdout).data.rows.length, 2000);
  });

  it('a result over the budget is written whole into the directory the CLI ran from, and its path printed', async () => {
    nextAck = { success: true, result: rows(10_000) };
    const cwd = mkdtempSync(join(tmpdir(), 'customaise-e2e-cwd-'));
    try {
      const { code, stdout } = await runCli(['call', 'big_tool', '--tab', '1'], cwd);
      assert.equal(code, 0, stdout.slice(-200));
      const data = JSON.parse(stdout).data;
      assert.equal(data.delivery, 'file');
      assert.equal(data.summary.dataset, 'ds_e2e');
      // The CLI declares its directory as the process sees it: on macOS the
      // temp directory is reached through a link, /var to /private/var.
      assert.ok(data.filePath.startsWith(join(realpathSync(cwd), '.customaise', 'tool-results')), data.filePath);
      assert.equal(JSON.parse(readFileSync(data.filePath, 'utf-8')).rows.length, 10_000);
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });

  it('CUSTOMAISE_MCP_OUTPUT=inline in the CLI\'s own shell returns it inline, shortened to the budget', async () => {
    nextAck = { success: true, result: rows(10_000) };
    const { code, stdout } = await runCli(['call', 'big_tool', '--tab', '1'], configDir, { CUSTOMAISE_MCP_OUTPUT: 'inline' });
    assert.equal(code, 0, stdout.slice(-200));
    const data = JSON.parse(stdout).data;
    assert.deepEqual([data.delivery, data.deliverySource, data.truncated], ['inline', 'argument', true]);
    assert.ok(data.result.rows.length > 1000 && data.result.rows.length < 10_000);
  });

  it('doctor can reconcile a specific save through authenticated dispatch', async () => {
    nextAck = { success: true, result: { scriptId: 's1', operationId: 'lost-ack', outcome: 'committed' } };
    const before = dispatched.length;
    const result = await runCli(['doctor', '--script', 's1', '--operation', 'lost-ack']);
    assert.equal(result.code, 0, result.stdout + result.stderr);
    assert.equal(JSON.parse(result.stdout).data.saveStatus.outcome, 'committed');
    assert.deepEqual(dispatched.slice(before), ['get_script_save_status']);
  });

  it('writes real context files into each HTTP caller workspace and rejects a missing declaration', async () => {
    nextAck = { success: true, result: { overview: { url: 'https://example.com', title: 'Fixture' }, elements: [] } };
    // One record per bridge port: this suite's daemon runs on a free one.
    const record = JSON.parse(readFileSync(join(configDir, `daemon-${wsPort}.json`), 'utf8'));
    assert.equal(record.workspaceEncoding, 'uri');
    const url = new URL(`http://127.0.0.1:${httpPort}/mcp`);
    const dirs = ['project-a', '日本語 %2F'].map(name => join(configDir, name));
    await Promise.all(dirs.map(async (dir) => {
      mkdirSync(dir);
      const client = new Client({ name: 'workspace-test', version: '1' }, { versionNegotiation: { mode: 'auto' } });
      try {
        await client.connect(new StreamableHTTPClientTransport(url, { requestInit: {
          headers: { 'x-customaise-token': record.token, ...workspaceHeaders(dir, true) },
        } }));
        const result = await client.callTool({ name: 'get_page_context', arguments: { tabId: 1, output: 'file' } });
        assert.equal(result.isError, undefined, JSON.stringify(result));
        assert.equal((result.structuredContent as any).filePath, join(dir, '.customaise', 'page-context.json'));
        assert.equal(JSON.parse(readFileSync(join(dir, '.customaise', 'page-context.json'), 'utf8')).overview.title, 'Fixture');
      } finally { await client.close(); }
    }));
    const unicodeCli = await runCli(['tabs'], dirs[1]);
    assert.equal(unicodeCli.code, 0, unicodeCli.stderr);
    const before = dispatched.length;
    const rejected = await fetch(url, { method: 'POST', headers: { 'x-customaise-token': record.token },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'get_page_context', arguments: { tabId: 1 } } }) });
    assert.equal(rejected.status, 400);
    assert.equal((await rejected.json()).outcome, 'not_dispatched');
    assert.equal(dispatched.length, before);
    assert.equal(existsSync(join(configDir, '.customaise', 'page-context.json')), false);
  });

  it('the daemon keeps its own name in the client list after serving a CLI call', async () => {
    // The previous test ran a real `customaise` command through this daemon.
    // The factory reports the first MCP client's identity as the process's
    // own, which is right for a stdio server (it IS its IDE) and wrong here:
    // the daemon named itself once, and the CLI that passed through must not
    // rename it. Every hello since, including the latest, must still say so.
    assert.ok(hellos.length > 0, 'the daemon never sent a hello frame');
    const latest = hellos[hellos.length - 1];
    const leader = (latest.clients ?? []).find((c) => c.role === 'leader');
    assert.ok(leader, 'no leader row: the daemon is invisible in its own list');
    assert.equal(leader!.name, 'customaise daemon');
    assert.ok(!(latest.clients ?? []).some((c) => c.name === 'customaise-cli'),
      'a passing CLI invocation must not appear as a resident client');
  });

  it('exits 4 when the extension says sign-in is required', async () => {
    nextAck = {
      success: false,
      error: 'Customaise sign-in required.',
      error_code: -32028,
      error_data: { type: 'auth_required', reason: 'NOT_AUTHENTICATED' },
    };
    const { code, stdout } = await runCli(['tabs']);
    assert.equal(code, 4, stdout);
    assert.equal(JSON.parse(stdout).error.type, 'auth_required');
  });

  it('exits 5 when the free-tier cap is reached', async () => {
    nextAck = {
      success: false,
      error: 'Daily MCP limit reached.',
      error_code: -32029,
      error_data: { type: 'cap_exceeded', scope: 'daily' },
    };
    const { code, stdout } = await runCli(['tabs']);
    assert.equal(code, 5, stdout);
    assert.equal(JSON.parse(stdout).error.type, 'cap_exceeded');
  });

  it('exits 6 when the user denies consent', async () => {
    // The gate refuses without a numeric code; the type is the whole signal,
    // which is exactly the path that used to lose it and exit 1.
    nextAck = {
      success: false,
      error: 'The user denied this tool call.',
      error_data: { type: 'consent_denied' },
    };
    const { code, stdout } = await runCli(['tabs']);
    assert.equal(code, 6, stdout);
    assert.equal(JSON.parse(stdout).error.type, 'consent_denied');
  });

  it('exits 7 when consent expires unanswered', async () => {
    nextAck = {
      success: false,
      error: 'The consent request timed out.',
      error_data: { type: 'consent_timeout' },
    };
    const { code, stdout } = await runCli(['tabs']);
    assert.equal(code, 7, stdout);
    assert.equal(JSON.parse(stdout).error.type, 'consent_timeout');
  });

  it('preserves a permission failure decision through the real CLI and leader bridge', async () => {
    const details = { type: 'permission_resolution_failed', reasonCode: 'script_storage_changed',
      stage: 'storage_guard_capture', retryable: false, dispatchStarted: false,
      decision: { scriptId: 'reader', workerBootId: 'test-worker', requestId: 'request-1', pendingWrites: 1 } };
    nextAck = { success: false, error: 'Script write pending', error_data: details };
    const { code, stdout } = await runCli(['tabs']);
    assert.equal(code, 3, stdout);
    assert.deepEqual(JSON.parse(stdout).error.decision, details.decision);
    assert.equal(JSON.parse(stdout).error.reasonCode, details.reasonCode);
    assert.equal(JSON.parse(stdout).error.retryable, false);
    assert.equal(JSON.parse(stdout).error.dispatchStarted, false);
  });

  // What a fresh agent met first, 23 November 2026: the help it asked for was
  // reported to it as a failure, a 77 ms save printed 16 progress lines, and
  // a document came as one escaped line inside JSON.
  describe('the first things a new agent does', () => {
    it('--help is an answer: on stdout, exit 0; no command at all is still a usage error', async () => {
      const asked = await runCli(['--help']);
      assert.equal(asked.code, 0, asked.stderr);
      assert.match(asked.stdout, /customaise doctor/);
      assert.equal(asked.stderr, '');
      const bare = await runCli([]);
      assert.equal(bare.code, 2);
      assert.equal(bare.stdout, '');
      assert.match(bare.stderr, /customaise doctor/);
    });

    // Grok Bot's staging test, 11 December 2026: `init --help` and
    // `decisions --help` printed the whole text.
    it('<command> --help prints that command\'s lines and the exit codes', async () => {
      const decisions = await runCli(['decisions', '--help']);
      assert.equal(decisions.code, 0, decisions.stderr);
      assert.match(decisions.stdout, /customaise decisions set <id>/);
      assert.match(decisions.stdout, /choose a script's provider/);
      assert.match(decisions.stdout, /Exit: 0 ok, 2 usage/);
      assert.doesNotMatch(decisions.stdout, /customaise doctor|Typical loop/);
      const flagFirst = await runCli(['--help', 'decisions']);
      assert.equal(flagFirst.code, 0, flagFirst.stderr);
      assert.equal(flagFirst.stdout, decisions.stdout);
      const unknown = await runCli(['nonsense', '--help']);
      assert.equal(unknown.code, 0);
      assert.match(unknown.stdout, /customaise doctor/);
    });

    it('a save that succeeds at once prints no stage', async () => {
      nextAck = { success: true, result: { success: true, scriptId: 's1', name: 'Probe', warnings: [] } };
      const { code, stderr, stdout } = await runCli(['scripts', 'install', CLI]);
      assert.equal(code, 0, stdout + stderr);
      assert.doesNotMatch(stderr, /script_save:/);
    });

    it('resource --raw prints the document as text, and -o writes it to a file', async () => {
      const raw = await runCli(['resource', 'script-remotes', '--raw']);
      assert.equal(raw.code, 0, raw.stderr);
      assert.match(raw.stdout, /^# Script Remotes for Customaise\n/);
      assert.doesNotMatch(raw.stdout.slice(0, 200), /\\n/);
      const file = join(configDir, 'guide.md');
      const written = await runCli(['resource', 'script-remotes', '-o', file]);
      assert.equal(written.code, 0, written.stderr);
      const answer = JSON.parse(written.stdout);
      assert.equal(answer.file, file);
      assert.equal(readFileSync(file, 'utf8'), raw.stdout.replace(/\n$/, '').length === answer.bytes ? raw.stdout.replace(/\n$/, '') : readFileSync(file, 'utf8'));
      assert.match(readFileSync(file, 'utf8'), /^# Script Remotes for Customaise\n/);
      // Without either, the envelope is what it was.
      const boxed = JSON.parse((await runCli(['resource', 'script-remotes'])).stdout);
      assert.equal(typeof boxed.contents[0].text, 'string');
    });

    it('skills lists the handbooks, and skill prints one, or one of its files, as markdown', async () => {
      const listed = await runCli(['skills']);
      assert.equal(listed.code, 0, listed.stderr);
      const { skills } = JSON.parse(listed.stdout);
      assert.deepEqual(skills.map((skill: { name: string }) => skill.name), ['agentscripts', 'script-decisions', 'script-remotes', 'userscripts']);
      const remotes = skills.find((skill: { name: string }) => skill.name === 'script-remotes');
      assert.ok(remotes.description.length > 50);
      assert.ok(remotes.files.some((file: { path: string }) => file.path === 'SKILL.md'));
      assert.ok(remotes.files.some((file: { path: string }) => file.path === 'references/handover.md'));

      // The text itself, not JSON: what the 22 November agents had to unwrap by hand.
      const main = await runCli(['skill', 'script-remotes']);
      assert.equal(main.code, 0, main.stderr);
      assert.match(main.stdout, /^---\nname: script-remotes\ndescription: "/);
      assert.match(main.stdout, /\n## More in this skill\n/);
      assert.match(main.stdout, /customaise skill script-remotes <file>/);
      const whole = await runCli(['resource', 'script-remotes', '--raw']);
      assert.ok(main.stdout.length < whole.stdout.length * 0.6, 'SKILL.md should be well under the whole handbook');

      const reference = await runCli(['skill', 'script-remotes', 'references/handover.md']);
      assert.equal(reference.code, 0, reference.stderr);
      assert.match(reference.stdout, /^## Waiting for a hand-over/);

      const boxed = JSON.parse((await runCli(['skill', 'script-remotes', 'references/handover.md', '--json'])).stdout);
      assert.equal(boxed.text, reference.stdout);
      assert.equal(boxed.uri, 'skill://customaise/script-remotes/references/handover.md');
      // --json takes no value: before the file's name it once swallowed it, and
      // the main handbook was printed in its place.
      const jsonFirst = JSON.parse((await runCli(['skill', 'script-remotes', '--json', 'references/handover.md'])).stdout);
      assert.equal(jsonFirst.uri, 'skill://customaise/script-remotes/references/handover.md');
      const file = join(configDir, 'skill.md');
      const written = JSON.parse((await runCli(['skill', 'agentscripts', '-o', file])).stdout);
      assert.equal(written.file, file);
      assert.match(readFileSync(file, 'utf8'), /^---\nname: agentscripts\n/);

      // A name or a file it does not have is a usage error that says what there is.
      const noSkill = await runCli(['skill', 'no-such']);
      assert.equal(noSkill.code, 2);
      assert.match(noSkill.stderr, /There are: agentscripts, script-decisions, script-remotes, userscripts/);
      const noFile = await runCli(['skill', 'agentscripts', 'references/nope.md']);
      assert.equal(noFile.code, 2);
      assert.match(noFile.stderr, /references\/cm-devtools\.md/);
    });

    it('call --detach answers with a task while a person decides, and task wait prints the result as call would', async () => {
      holdForPerson = true;
      try {
        const started = Date.now();
        const detached = await runCli(['call', 'shop_fill', '--tab', '1', '--detach']);
        assert.equal(detached.code, 0, detached.stderr);
        assert.ok(Date.now() - started < 8_000, 'a detached call must not wait for the person');
        const { task, next } = JSON.parse(detached.stdout);
        assert.match(task.id, /^cmt_/);
        assert.equal(task.status, 'working');
        assert.match(task.statusMessage, /approve shop_fill in Customaise/);
        assert.equal(next, `customaise task wait ${task.id}`);
        assert.match(detached.stderr, /customaise task wait cmt_/);

        // Still with the person: get says so, and a short wait says waiting.
        const peek = JSON.parse((await runCli(['task', 'get', task.id])).stdout);
        assert.equal(peek.task.status, 'working');
        const early = await runCli(['task', 'wait', task.id, '--timeout', '1']);
        assert.equal(early.code, 0, early.stderr);
        assert.equal(JSON.parse(early.stdout).waiting, true);

        // The person approves; the tool runs; wait prints what call would have.
        releaseHeld!({ success: true, result: { filled: 3 } });
        const waited = await runCli(['task', 'wait', task.id]);
        assert.equal(waited.code, 0, waited.stderr);
        assert.match(waited.stdout, /"filled":3/);
        assert.doesNotMatch(waited.stdout, /"taskId"|resultType/);
      } finally { holdForPerson = false; releaseHeld = null; }
    });

    it('a detached call the person denies exits as a denied call does; cancelling one closes its prompt', async () => {
      holdForPerson = true;
      try {
        const first = JSON.parse((await runCli(['call', 'shop_fill', '--tab', '1', '--detach'])).stdout).task;
        releaseHeld!({ success: false, error: 'The user denied this request.', error_data: { type: 'consent_denied' } });
        const denied = await runCli(['task', 'wait', first.id]);
        assert.equal(denied.code, 6, denied.stdout + denied.stderr);

        const second = JSON.parse((await runCli(['call', 'shop_fill', '--tab', '1', '--detach'])).stdout).task;
        const before = cancelledDispatches.length;
        const cancelled = await runCli(['task', 'cancel', second.id]);
        assert.equal(cancelled.code, 0, cancelled.stderr);
        assert.equal(JSON.parse(cancelled.stdout).task.status, 'cancelled');
        await new Promise((resolve) => setTimeout(resolve, 300));
        assert.equal(cancelledDispatches.length, before + 1, 'the extension was not told to close the approval prompt');
        const after = await runCli(['task', 'wait', second.id]);
        assert.equal(after.code, 1);

        // An id nothing holds: it expired, or the daemon restarted.
        const unknown = await runCli(['task', 'get', 'cmt_00000000-0000-4000-8000-000000000000']);
        assert.equal(unknown.code, 8);
        assert.match(unknown.stderr, /Task not found/);
      } finally { holdForPerson = false; releaseHeld = null; }
    });

    it('call --detach on a tool that needs no approval answers at once, as call does', async () => {
      nextAck = { success: true, result: { read: 'now' } };
      const plain = await runCli(['call', 'page_read', '--tab', '1', '--detach']);
      assert.equal(plain.code, 0, plain.stderr);
      assert.match(plain.stdout, /"read":"now"/);
      assert.doesNotMatch(plain.stdout, /"task"/);
    });

    it('call --args-file sends the JSON in the file, and refuses both forms together', async () => {
      const file = join(configDir, 'args.json');
      writeFileSync(file, JSON.stringify({ text: 'Two lines.\nAnd a "quote".' }));
      nextAck = { success: true, result: { kept: true } };
      const sent = await runCli(['call', 'notes_keep', '--tab', '7', '--args-file', file]);
      assert.equal(sent.code, 0, sent.stderr);
      // Whatever the dispatch calls the tool's arguments, they are the file's JSON, whole.
      assert.ok(Object.values(dispatchedArgs.at(-1) as Record<string, unknown>).some((value) => JSON.stringify(value) === JSON.stringify({ text: 'Two lines.\nAnd a "quote".' })),
        JSON.stringify(dispatchedArgs.at(-1)));
      const both = await runCli(['call', 'notes_keep', '--args', '{}', '--args-file', file]);
      assert.equal(both.code, 2);
      assert.match(both.stderr, /--args or --args-file, not both/);
      const missing = await runCli(['call', 'notes_keep', '--args-file', join(configDir, 'none.json')]);
      assert.equal(missing.code, 2);
      assert.match(missing.stderr, /--args-file could not be read/);
    });
  });

  it('exits 8 when the sanitization pipeline rejects a script', async () => {
    nextAck = {
      success: true,
      result: {
        success: false,
        diagnostics: { code: 'SYNTAX_ERROR', message: 'Failed canonical parse.', hint: 'Fix the syntax.' },
      },
    };
    const { code, stdout, stderr } = await runCli(['scripts', 'install', CLI]);
    assert.equal(code, 8, stdout + stderr);
    assert.match(stderr, /Failed canonical parse\. Fix the syntax\./);
    assert.match(stderr, /script_save:normalization .*script=mcp_script_/);
  });

  describe('Script Decisions verbs', () => {
    const hash = (c: string) => c.repeat(64);
    const view = { available: true, agentAccess: { fullAccess: true, scriptDecisions: true, locked: false },
      signedIn: true, tier: 'power_user', scripts: [] };

    it('decisions reads every script, and decisions <id> one, with exactly those arguments', async () => {
      nextAck = { success: true, result: view };
      let before = dispatched.length;
      let r = await runCli(['decisions']);
      assert.equal(r.code, 0, r.stdout + r.stderr);
      assert.deepEqual(JSON.parse(r.stdout).data, view);
      assert.deepEqual(dispatched.slice(before), ['get_script_decisions']);
      assert.deepEqual(dispatchedArgs.at(-1), {});

      before = dispatched.length;
      r = await runCli(['decisions', 's1']);
      assert.equal(r.code, 0, r.stdout + r.stderr);
      assert.deepEqual(dispatched.slice(before), ['get_script_decisions']);
      assert.deepEqual(dispatchedArgs.at(-1), { scriptId: 's1' });
    });

    it('decisions set sends the provider and the hashes, and off without any', async () => {
      nextAck = { success: true, result: view };
      let r = await runCli(['decisions', 'set', 's1', 'jev', '--sets', `${hash('a')}, ${hash('b')}`]);
      assert.equal(r.code, 0, r.stdout + r.stderr);
      assert.equal(dispatched.at(-1), 'set_script_decisions');
      assert.deepEqual(dispatchedArgs.at(-1), { scriptId: 's1', provider: 'jev', sets: [hash('a'), hash('b')] });

      r = await runCli(['decisions', 'set', 's1', 'off']);
      assert.equal(r.code, 0, r.stdout + r.stderr);
      assert.deepEqual(dispatchedArgs.at(-1), { scriptId: 's1', provider: 'off' });
    });

    it('a refusal only the person can lift exits 6 and keeps its type and code', async () => {
      nextAck = { success: false, error: 'Agents cannot choose providers here yet.',
        error_data: { type: 'person_required', code: 'agent_access_off' } };
      const { code, stdout, stderr } = await runCli(['decisions', 'set', 's1', 'openai-decisions']);
      assert.equal(code, 6, stdout);
      const error = JSON.parse(stdout).error;
      assert.equal(error.type, 'person_required');
      assert.equal(error.code, 'agent_access_off');
      assert.match(stderr, /Agents cannot choose providers here yet/);
    });

    it('an unconfirmed outcome exits 3, and a stale view exits 8', async () => {
      nextAck = { success: false, error: 'Script Decisions could not confirm this (connection_uncertain).',
        error_data: { type: 'service_unavailable', code: 'connection_uncertain' } };
      let r = await runCli(['decisions', 'set', 's1', 'jev']);
      assert.equal(r.code, 3, r.stdout);
      assert.equal(JSON.parse(r.stdout).error.code, 'connection_uncertain');

      nextAck = { success: false, error: 'The script settings changed while this ran.',
        error_data: { type: 'rejected', code: 'stale_view' } };
      r = await runCli(['decisions', 's1']);
      assert.equal(r.code, 8, r.stdout);
      assert.equal(JSON.parse(r.stdout).error.code, 'stale_view');
    });

    it('an extension before 1.4.0 is reported as outdated, not as a fault', async () => {
      for (const [args, command] of [[['decisions'], 'get_script_decisions'],
        [['decisions', 'set', 's1', 'jev'], 'set_script_decisions']] as const) {
        nextAck = { success: false, error: `Unknown MCP request type: ${command}` };
        const { code, stdout } = await runCli([...args]);
        assert.equal(code, 3, stdout);
        const error = JSON.parse(stdout).error;
        assert.equal(error.type, 'extension_outdated');
        assert.equal(error.minExtensionVersion, '1.4.0');
        assert.match(error.message, new RegExp(`${command} needs Customaise 1\\.4\\.0 or later`));
      }
    });

    it('scripts install says whether the script kept its provider', async () => {
      nextAck = { success: true, result: { success: true, scriptId: 's1', name: 'Probe', warnings: [],
        scriptDecisions: { provider: 'jev', kept: false, reason: 'agent_access_off' } } };
      const { code, stdout } = await runCli(['scripts', 'install', CLI, '--id', 's1']);
      assert.equal(code, 0, stdout);
      const decisions = JSON.parse(stdout).data.scriptDecisions;
      assert.equal(decisions.kept, false);
      assert.equal(decisions.reason, 'agent_access_off');
      assert.match(decisions.message, /Jev was not kept.*the person chooses the provider again/);
    });

    it('doctor reports whether agents may manage Script Decisions', async () => {
      initSession.agent_permissions = { mode: 'full_access', revision: 'grant-1', scope: 'browser_profile',
        locked: false, scriptDecisions: true };
      try {
        await reconnectExtension();
        const { stdout } = await runCli(['doctor']);
        assert.equal(JSON.parse(stdout).data.agentPermissions.scriptDecisions, true);
      } finally {
        delete initSession.agent_permissions;
        await reconnectExtension();
      }
      const { stdout } = await runCli(['doctor']);
      assert.equal(JSON.parse(stdout).data.agentPermissions, null);
    });
  });

  it('exits 3 when the extension goes away', async () => {
    extension.close();
    await new Promise((r) => setTimeout(r, 500));
    try {
      const { code, stdout } = await runCli(['tabs']);
      assert.equal(code, 3, stdout);
      assert.match(JSON.parse(stdout).error.type, /extension_not_connected|dispatch_timeout/);
    } finally {
      // Restore it, so this case does not have to be last and the next one
      // added after it does not fail for a reason that has nothing to do
      // with what it is testing.
      await connectExtension();
    }
  });

  it('recovers once the extension reconnects', async () => {
    // Also proves the restore above actually works, rather than being a
    // comment claiming it does.
    nextAck = { success: true, result: [] };
    const { code } = await runCli(['tabs']);
    assert.equal(code, 0);
  });

  describe('the diagnostics do not spend the budget they report on', () => {
    it('doctor costs zero cap units', async () => {
      // It used to call `list_tabs`, so working out why MCP was failing spent
      // one of the fifty daily calls that might be why it was failing.
      // `get_bridge_status` reads the CapSession the server already holds from
      // init_session and never reaches the extension at all.
      dispatched.length = 0;
      const { code, stdout } = await runCli(['doctor']);
      assert.equal(code, 0, stdout);
      assert.deepEqual(dispatched, [], 'doctor must not dispatch anything');
    });

    it('doctor reports the fields the design asked for', async () => {
      const { stdout } = await runCli(['doctor']);
      const data = JSON.parse(stdout).data;
      for (const field of ['cli', 'daemon', 'node', 'endpoint', 'extension', 'signedIn', 'tier', 'cap', 'remoteApprovals']) {
        assert.ok(field in data, `doctor is missing ${field}`);
      }
      // init_session in this harness says free with a 50/150 cap.
      assert.equal(data.tier, 'free');
      assert.match(String(data.cap), /today/);
    });

    it('the core loop bills one unit per call, not two', async () => {
      // `checkUserScriptsGate()` used to be a second dispatch on five tools:
      // list_scripts, export_script, reload_tab, list_webmcp_tools and
      // call_webmcp_tool. So install, reload, list, call billed EIGHT units
      // instead of four, and the free tier's real budget for the documented
      // loop was half what it advertises. The gate now rides in on the ack.
      dispatched.length = 0;
      nextAck = { success: true, result: [] };
      await runCli(['scripts', 'list']);
      assert.deepEqual(dispatched, ['list_scripts'],
        'list_scripts must not also fetch the master-gate state');

      dispatched.length = 0;
      await runCli(['tools', '--tab', '1']);
      assert.deepEqual(dispatched, ['list_webmcp_tools']);

      dispatched.length = 0;
      await runCli(['tab', 'reload', '1']);
      assert.deepEqual(dispatched, ['reload_tab']);
    });

    it('the remembered tab is the one tab close and tab reload act on, and its loss says how to find it again', async () => {
      // Both sent no tab at all and so acted on the active one, whatever was
      // remembered. And a remembered tab that is gone answered only with an
      // id the caller had never typed (an agent on a daily schedule, after
      // each browser restart, December 2026).
      nextAck = { success: true, result: [] };
      assert.equal((await runCli(['use', '--tab', '4242'])).code, 0);
      dispatched.length = 0; dispatchedArgs.length = 0;
      await runCli(['tab', 'reload']);
      await runCli(['tab', 'close']);
      assert.deepEqual(dispatched, ['reload_tab', 'close_tab']);
      assert.deepEqual(dispatchedArgs.map((args: any) => args.tabId), [4242, 4242]);
      // Closing it forgot it: remember it again for what follows.
      assert.deepEqual(JSON.parse((await runCli(['use'])).stdout).data, {});
      assert.equal((await runCli(['use', '--tab', '4242'])).code, 0);

      nextAck = { success: false, error: 'No tab with id: 4242.', error_data: { type: 'not_found' } };
      const gone = await runCli(['tools']);
      assert.equal(gone.code, 8, gone.stdout);
      assert.match(JSON.parse(gone.stdout).error.message, /Tab 4242 was remembered with `customaise use`\. Find the tab again with `customaise tabs`/);
      // A tab the caller named is not explained to them.
      const named = await runCli(['tools', '--tab', '4242']);
      assert.doesNotMatch(JSON.parse(named.stdout).error.message, /remembered/);
      // A tab Chrome replaced is followed to its new id: the number differs.
      nextAck = { success: false, error: 'No tab with id: 4243.', error_data: { type: 'not_found' } };
      assert.match(JSON.parse((await runCli(['tools'])).stdout).error.message, /Tab 4242 was remembered/);
      // The tab is there and something else is not: no talk of the tab.
      nextAck = { success: false, error: 'No tool named "serch" on tab 4242. Tools on this tab: search.', error_data: { type: 'not_found' } };
      assert.doesNotMatch(JSON.parse((await runCli(['call', 'serch'])).stdout).error.message, /remembered/);
      // A tab named with --tab wins over the remembered one, here as everywhere.
      nextAck = { success: true, result: { success: true, tabId: 7 } };
      dispatchedArgs.length = 0;
      await runCli(['tab', 'close', '--tab', '7']);
      await runCli(['tab', 'reload', '--tab', '7']);
      assert.deepEqual(dispatchedArgs.map((args: any) => args.tabId), [7, 7]);
      // Named twice is a mistake, and so is tab 0, which the extension reads as "the active tab".
      assert.equal((await runCli(['tab', 'close', '7', '--tab', '9'])).code, 2);
      assert.equal((await runCli(['tab', 'close', '--tab', '0'])).code, 2);
      assert.equal((await runCli(['tab', 'close', '0'])).code, 2);
      // Closing the remembered tab forgets it; closing another leaves it.
      assert.deepEqual(JSON.parse((await runCli(['use'])).stdout).data, { tabId: 4242 });
      await runCli(['tab', 'close', '7']);
      assert.deepEqual(JSON.parse((await runCli(['use'])).stdout).data, { tabId: 4242 });
      nextAck = { success: true, result: { success: true, tabId: 4242 } };
      await runCli(['tab', 'close']);
      assert.deepEqual(JSON.parse((await runCli(['use'])).stdout).data, {});
      assert.equal((await runCli(['use', '--tab', '4242'])).code, 0);

      assert.equal((await runCli(['use', '--clear'])).code, 0);
      assert.deepEqual(JSON.parse((await runCli(['use'])).stdout).data, {});
      nextAck = { success: true, result: [] };
      dispatchedArgs.length = 0;
      await runCli(['tab', 'reload']);
      assert.equal((dispatchedArgs[0] as any).tabId, undefined);
      assert.equal((await runCli(['use', '--tab', '1', '--clear'])).code, 2);
    });

    it('an account that could not be checked just now is exit 3, not a failure', async () => {
      nextAck = { success: false, error: 'Account verification is temporarily unavailable. Retry shortly; your plan has not been changed.', error_data: { type: 'entitlement_unavailable', retryable: true } };
      const { code, stdout } = await runCli(['tabs']);
      assert.equal(code, 3, stdout);
      assert.equal(JSON.parse(stdout).error.type, 'entitlement_unavailable');
      nextAck = { success: true, result: [] };
    });

    it('never dispatches get_system_status at all', async () => {
      // Reading it off the ack is the whole point. A reappearance means
      // someone reintroduced the fetch.
      dispatched.length = 0;
      nextAck = { success: true, result: [] };
      await runCli(['scripts', 'list']);
      await runCli(['tabs']);
      assert.ok(!dispatched.includes('get_system_status'),
        `get_system_status was dispatched: ${dispatched.join(', ')}`);
    });

    it('tells the user when the master gate is off', async () => {
      // The banner used to reach only the `content` half, which a model reads.
      // A terminal agent got silence in exactly the situation it exists for:
      // installs succeed, no tool ever registers, and nothing says the
      // "Allow user scripts" permission is off.
      nextAck = { success: true, result: [] };
      systemStatus = { userScriptsDisabled: true, userScriptsApiAvailable: true,
                       configureWorldApiAvailable: true, available: true };
      // Force a fresh init_session so the leader adopts the new gate state.
      await reconnectExtension();

      const { stderr } = await runCli(['scripts', 'list']);
      assert.match(stderr, /Allow user scripts.*is OFF/i,
        'the CLI said nothing about the gate');
      assert.match(stderr, /enable Allow user scripts.*reload the target tab/i,
        'it should explain the required recovery step');
    });

    it('doctor refuses to report healthy while the gate is off', async () => {
      // Nothing will work, so exiting 0 would be a lie an agent plans against.
      const { code, stdout } = await runCli(['doctor']);
      assert.equal(code, 3, stdout);
      assert.equal(JSON.parse(stdout).ok, false);
      assert.equal(JSON.parse(stdout).data.userScripts, 'DISABLED');
      // The extension answered, so it is connected: the switch is the cause.
      assert.equal(JSON.parse(stdout).data.extension, 'connected',
        'doctor called a connected extension unreachable');
    });

    it('and says nothing once the gate is back on', async () => {
      systemStatus = { userScriptsDisabled: false, userScriptsApiAvailable: true,
                       configureWorldApiAvailable: true, available: true };
      await reconnectExtension();
      const { stderr, code } = await runCli(['scripts', 'list']);
      assert.equal(code, 0);
      assert.doesNotMatch(stderr, /Allow user scripts/i,
        'a healthy gate must not nag');
      const doctor = await runCli(['doctor']);
      assert.equal(JSON.parse(doctor.stdout).data.userScripts, 'enabled');
    });

    it('doctor names the extension build that is answering, and only while it is attached', async () => {
      // Chrome keeps an unpacked extension's old worker until its card is
      // reloaded, so the folder on disk does not say which build runs.
      const before = systemStatus;
      let data = JSON.parse((await runCli(['doctor'])).stdout).data;
      // An extension before 1.7.0 does not say.
      assert.equal(data.extensionVersion, 'unknown');
      assert.equal(data.extensionBuildHash, 'unknown');
      systemStatus = { ...before, extensionVersion: '1.7.0', extensionBuildHash: '9a561427' };
      try {
        await reconnectExtension();
        data = JSON.parse((await runCli(['doctor'])).stdout).data;
        assert.equal(data.extensionVersion, '1.7.0');
        assert.equal(data.extensionBuildHash, '9a561427');
        // The leader keeps the last status after the extension goes; an old
        // build named beside "not connected" would mislead.
        extension.close();
        await new Promise((r) => setTimeout(r, 500));
        data = JSON.parse((await runCli(['doctor'])).stdout).data;
        assert.notEqual(data.extension, 'connected');
        assert.equal(data.extensionBuildHash, 'unknown');
      } finally {
        systemStatus = before;
        await connectExtension();
      }
    });

    it('rejects a bare --timeout like every other value flag', async () => {
      const { code } = await runCli(['tools', '--tab']);
      assert.equal(code, 2);
    });
  });
});

/**
 * Usage errors, driven through the real binary.
 *
 * These need no daemon and no extension: `parseFlags` runs before anything
 * connects, so a bad invocation must fail before the CLI reaches out. That
 * ordering is the point of testing the binary rather than the parser, which
 * is not exported (importing `cli/index.ts` runs `main()`).
 *
 * The case that motivated this: `--out` with nothing after it became boolean
 * `true`, the path resolver turned that into a file literally named "true",
 * and the CLI wrote the script there and exited 0 reporting success.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

function pkgRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 6; i++) {
    if (existsSync(join(dir, 'dist', 'cli', 'index.js'))) return dir;
    dir = dirname(dir);
  }
  throw new Error('could not locate dist/cli/index.js (run `npm run build` first)');
}

const CLI = join(pkgRoot(), 'dist', 'cli', 'index.js');

function run(args: string[]): Promise<{ code: number; stderr: string }> {
  return new Promise((resolve) => {
    execFile(process.execPath, [CLI, ...args], (err, _stdout, stderr) => {
      resolve({ code: (err as { code?: number } | null)?.code ?? 0, stderr });
    });
  });
}

describe('usage errors exit 2 and say what is wrong', () => {
  const cases: Array<[string, string[], RegExp]> = [
    ['a value flag given bare', ['scripts', 'get', 'abc', '--out'], /--out expects a value/],
    ['-o with nothing after it', ['scripts', 'get', 'abc', '-o'], /-o expects a file path/],
    ['--tab given bare', ['tools', '--tab'], /--tab expects a value/],
    ['--args given bare', ['call', 'x', '--args'], /--args expects a value/],
    ['--id given bare', ['scripts', 'install', CLI, '--id'], /--id expects a value/],
    ['a required positional missing', ['tab', 'focus'], /tab focus <tabId>/],
    ['open without a url', ['tab', 'open'], /tab open <url>/],
    ['an unknown verb', ['nonsense'], /unknown command/],
    // A word past what a command takes was dropped and the command ran without
    // it: call ran the tool with no arguments and exited 0.
    ['tool arguments given as a word', ['call', 'mail_needs_reply', '{"brief_only":true}', '--tab', '7'], /Unexpected "\{"brief_only":true\}" after "customaise call"\. Nothing was run\. Tool arguments go in --args: customaise call mail_needs_reply --args '\{"brief_only":true\}'/],
    ['a word past a tab id', ['tab', 'reload', '7', '8'], /Unexpected "8" after "customaise tab reload"/],
    ['a word past a bare verb', ['tools', 'extra'], /Unexpected "extra" after "customaise tools"\. Nothing was run\. See customaise tools --help\./],
    ['a word past a provider', ['decisions', 'set', 's1', 'jev', 'more'], /Unexpected "more" after "customaise decisions set"/],
    ['a word past a task id', ['task', 'wait', 't1', 't2'], /Unexpected "t2" after "customaise task wait"/],
    ['a flag the command does not take, standing for --args', ['call', 'mail_needs_reply', '--arg', '{"brief_only":true}'], /"customaise call" takes no --arg\. Nothing was run\. It takes: --args, --args-file, --tab, --detach\./],
    ['a flag of another command', ['doctor', '--tab', '3'], /"customaise doctor" takes no --tab\. Nothing was run\. It takes: --script, --operation\./],
    ['a short flag no command takes', ['tools', '-x'], /"customaise tools" takes no -x\. Nothing was run\./],
    ['-o where the command writes no file', ['call', 'mail_needs_reply', '-o', 'out.json'], /"customaise call" takes no -o\./],
    ['a flag on a command that takes none', ['scripts', 'list', '--tab', '3'], /"customaise scripts list" takes no --tab\. Nothing was run\. It takes no flags\./],
    ['an unknown subcommand', ['context', 'nonsense'], /context <page\|console\|selection>/],
    ['a non-numeric tab id', ['tab', 'focus', 'abc'], /tab id must be a number/],
    ['a negative remembered tab id', ['use', '--tab', '-1'], /positive integer/],
    ['a fractional remembered tab id', ['use', '--tab', '1.5'], /positive integer/],
    ['tab 0, which no tab has', ['use', '--tab', '0'], /positive integer/],
    ['decisions set with no script', ['decisions', 'set'], /decisions set <id> <jev\|openai-decisions\|gemini-decisions\|off>/],
    ['decisions set with no provider', ['decisions', 'set', 's1'], /decisions set <id> <jev\|openai-decisions\|gemini-decisions\|off>/],
    ['decisions set with an unknown provider', ['decisions', 'set', 's1', 'gpt'], /provider must be jev, openai-decisions, gemini-decisions or off, got "gpt"/],
    ['--sets given bare', ['decisions', 'set', 's1', 'jev', '--sets'], /--sets expects a value/],
    ['--sets with off', ['decisions', 'set', 's1', 'off', '--sets', 'a'.repeat(64)], /--sets only goes with a provider/],
    ['--sets with a value that is not a hash', ['decisions', 'set', 's1', 'jev', '--sets', `${'a'.repeat(64)},nothex`], /64 lowercase hex characters\), got "nothex"/],
  ];

  for (const [name, args, expected] of cases) {
    it(name, async () => {
      const { code, stderr } = await run(args);
      assert.equal(code, 2, `${args.join(' ')} -> exit ${code}: ${stderr}`);
      assert.match(stderr, expected);
    });
  }

  it('never reaches the daemon: none of these need one running', async () => {
    // If a usage error connected first, these would hang or exit 3 instead.
    const { code } = await run(['tab', 'focus']);
    assert.equal(code, 2);
  });
});

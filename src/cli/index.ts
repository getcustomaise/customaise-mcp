#!/usr/bin/env node
/**
 * `customaise` — the terminal control plane for the Customaise extension.
 *
 * Output contract, which is most of why this beats a widget an agent has to
 * screenshot:
 *
 *   • JSON on stdout, always. There is no `--json` flag, because a flag is
 *     something an agent can forget and then try to parse prose. `--pretty`
 *     indents that same JSON, on stdout, so a pipe into `jq` keeps working
 *     either way. It does NOT move output to stderr: this comment and the
 *     --help line both said it did, while the code has always written to
 *     stdout, so anyone who redirected stderr to read it saw nothing.
 *   • stderr carries diagnostics only, never the result.
 *   • Meaningful exit codes. See exit-codes.ts.
 *
 * Every path argument is resolved to an absolute path before dispatch. The
 * daemon is long-lived and was spawned from whatever directory the first
 * invocation happened to be in, so a relative path would land somewhere the
 * user cannot see.
 */

import { resolve as resolvePath } from 'node:path';
import { readFileSync, writeFileSync } from 'node:fs';
import { EXIT, exitCodeForErrorType } from './exit-codes.js';
import { INBOX_NOTICE_KEY } from '../tool-envelope.js';
import { writeOut, writeErr } from './output.js';
import { isRejection, rejectionMessage } from './rejection.js';
import { buildPrimer, PRIMER_BEGIN, PRIMER_END } from './primer.js';
import { installCrashGuard, connectToDaemon } from './connect.js';
import { PKG_VERSION } from '../build-server.js';
import { readState, writeState, resolveTab, clearState } from './state.js';
import { SkillsClient } from '@modelcontextprotocol/client/ext/skills';
import { createTaskRpc } from './task-rpc.js';
import type { Skill } from '@modelcontextprotocol/client/ext/skills';

let pretty = false;

function emit(payload: unknown): void {
  writeOut(JSON.stringify(payload, null, pretty ? 2 : 0) + '\n');
}

function fail(code: number, message: string): never {
  writeErr('customaise: ' + message + '\n');
  emit({ ok: false, error: { message } });
  process.exit(code);
}

const USAGE = `customaise ${PKG_VERSION}: drive the Customaise extension from a terminal

  customaise doctor                       bridge, build, sign-in, tier, quota, gate
      --script ID [--operation ID]         inspect a save after a timeout
  customaise tools [--tab N]              WebMCP tools registered on a tab
  customaise call <tool> [--args JSON | --args-file FILE] [--tab N] [--detach]
                                          invoke a WebMCP tool. --detach does not wait for a
                                          person's approval: it prints a task id at once
  customaise task wait <id> [--timeout SEC]
                                          the result of a detached call, once the person has
                                          decided; answers waiting: true at the timeout
  customaise task get <id> | cancel <id>  how a detached call stands; stop following one
  customaise scripts list                 installed scripts
  customaise scripts get <id> -o FILE     write a script to a local file
  customaise scripts install FILE [--id ID]  push a local file into Customaise
  customaise scripts enable|disable <id>  turn a script on or off
  customaise scripts fork <id> -o FILE    fork a shared script into an editable copy
  customaise scripts rm <id>              delete a script
  customaise sync <dir>                   bulk-export your scripts to a directory
  customaise decisions [id]               Script Decisions: agent access, keys, script states
  customaise decisions set <id> <jev|openai-decisions|gemini-decisions|off> [--sets HASH,HASH]
                                          choose a script's provider; off is always allowed
  customaise inbox                        what the user handed you from a script's page
  customaise inbox wait [--remote ID] [--as NAME] [--timeout SEC]
                                          take the next hand-over the moment it arrives (default 300 s);
                                          --remote: only from the remote you sent; --as: your name, shown to the user
  customaise inbox done <id> [--failed "WHY"]
                                          mark a hand-over finished; --failed when you could not do it,
                                          with the reason in a few words for the user (their remote shows it)
  customaise remotes [--script ID]        the remotes scripts made for another device, each with its link
  customaise remotes end <id or link>     end one remote: its link stops working for good. Never to change
                                          one: its script changes it in place and the link stays
  customaise tabs                         open browser tabs
  customaise tab open <url> | focus <id>   close and reload take an optional id
  customaise tab list | shot -o FILE | use --tab N
                                          noun-verb forms of tabs / shot / use
  customaise context <page|console|selection> [--tab N]
                                          selection -o DIR writes .dom.md there
  customaise shot [--tab N] -o FILE       screenshot a tab
  customaise use --tab N                  remember a tab for later commands
  customaise use --clear                  forget it: commands act on the active tab again
  customaise daemon <status|stop>         inspect or stop the resident daemon
  customaise init [-o FILE]               write an agent primer (default AGENTS.md)
  customaise skills                       the handbooks: how to build each kind of script
  customaise skill <name> [file] [--json | -o FILE]
                                          read one as markdown, e.g. agentscripts. Its last
                                          section lists its other files and when to read each:
                                          customaise skill agentscripts references/cm-devtools.md
  customaise resources                    documents the server publishes: the same handbooks,
                                          each whole, and the live script list
  customaise resource <name|uri> [--raw | -o FILE]
                                          read one, e.g. agentscript-conventions; --raw prints its
                                          text as it is, -o writes it to a file
  customaise schema                       the command tree as JSON, for agents

Typical loop:
  customaise scripts install ./my-tool.agent.js
  customaise tab reload 42
  customaise call my_tool --args '{"q":"hi"}'

  --pretty     indent the JSON (still stdout, still pipeable)
  --version    print the version
  -h, --help   this text

JSON on stdout, diagnostics on stderr. Exit: 0 ok, 2 usage, 3 unavailable,
4 sign-in expired, 5 cap reached, 6 consent denied or only the person can
make that change, 7 consent timed out, 8 rejected by Customaise (see
diagnostics).`;

/**
 * The command tree as data, for `customaise schema`.
 *
 * An agent discovers a CLI by asking it, not by reading a README it may
 * never have been shown. `--help` is prose for a human; this is the same
 * surface as JSON on stdout, with the MCP tool each verb reaches so an agent
 * holding both doors can see they are one thing. Kept next to USAGE so the
 * two are edited together; a test fails if a verb exists in one and not the
 * other, or names a tool the server does not register.
 */
const COMMANDS: ReadonlyArray<{ command: string; description: string; tool?: string; flags?: string[] }> = [
  { command: 'doctor', description: 'bridge, build, sign-in, tier, quota, gate; costs no quota', tool: 'get_bridge_status', flags: ['--script ID', '--operation ID'] },
  { command: 'tools', description: 'WebMCP tools registered on a tab', tool: 'list_webmcp_tools', flags: ['--tab N'] },
  { command: 'call <tool>', description: 'invoke a WebMCP tool; may wait for the user to approve. --detach does not wait for them: a tool that needs approval answers with a task id at once (collect with `task wait`), any other answers as usual', tool: 'call_webmcp_tool', flags: ['--args JSON', '--args-file FILE', '--tab N', '--detach'] },
  { command: 'task wait <id>', description: 'the result of a detached call, printed as `call` would have, once the person has decided; answers waiting: true at the timeout', flags: ['--timeout SEC'] },
  { command: 'task get <id>', description: 'how a detached call stands: working, completed (with its result) or cancelled' },
  { command: 'task cancel <id>', description: 'stop following a detached call; closes the approval prompt if it is still open' },
  { command: 'scripts list', description: 'installed scripts, each with its version', tool: 'list_scripts' },
  { command: 'scripts get <id>', description: 'write a script to a local file', tool: 'import_script', flags: ['-o FILE'] },
  { command: 'scripts install FILE', description: 'push a local file into Customaise', tool: 'export_script', flags: ['--id ID'] },
  { command: 'scripts enable <id>', description: 'turn a script on', tool: 'toggle_script' },
  { command: 'scripts disable <id>', description: 'turn a script off', tool: 'toggle_script' },
  { command: 'scripts fork <id>', description: 'fork a shared script into an editable copy', tool: 'import_script', flags: ['-o FILE'] },
  { command: 'scripts rm <id>', description: 'delete a script', tool: 'delete_script' },
  { command: 'sync <dir>', description: 'bulk-export your scripts to a directory', tool: 'sync_scripts' },
  { command: 'decisions [id]', description: 'Script Decisions on this device: agent access, saved keys, each script provider and state; with an id, its question lists and hashes', tool: 'get_script_decisions' },
  { command: 'decisions set <id> <jev|openai-decisions|gemini-decisions|off>', description: 'choose a script provider and the question lists to switch on; needs Script Decisions turned on for agents by the person, except off', tool: 'set_script_decisions', flags: ['--sets HASH,HASH'] },
  { command: 'inbox', description: 'what the user handed you from a script remote; takes nothing', tool: 'list_handovers' },
  { command: 'inbox wait', description: 'take the next hand-over the moment it arrives; run it right after giving the user a remote link; answers waiting: true at the timeout', tool: 'wait_for_handover', flags: ['--remote ID', '--as NAME', '--timeout SEC'] },
  { command: 'inbox done <id>', description: 'mark a hand-over finished, so it is not offered again; --failed "why" when you could not do it, shown to the user on their remote', tool: 'finish_handover', flags: ['--failed WHY'] },
  { command: 'remotes', description: 'Script Remotes: the remotes scripts made for another device, each with its link', tool: 'list_remotes', flags: ['--script ID'] },
  { command: 'remotes end <id>', description: 'end one remote: its link stops working for good; never to change one, which its script does in place', tool: 'end_remote' },
  { command: 'tabs', description: 'open browser tabs', tool: 'list_tabs' },
  { command: 'tab list', description: 'open browser tabs (same as tabs)', tool: 'list_tabs' },
  { command: 'tab open <url>', description: 'open a tab', tool: 'open_tab' },
  { command: 'tab focus <id>', description: 'bring a tab to the front', tool: 'focus_tab' },
  { command: 'tab close [id]', description: 'close a tab (default: the remembered or active one); closing the remembered tab forgets it', tool: 'close_tab', flags: ['--tab N'] },
  { command: 'tab reload [id]', description: 'reload a tab, re-injecting scripts (default: the remembered or active one)', tool: 'reload_tab', flags: ['--tab N'] },
  { command: 'tab shot', description: 'screenshot a tab (same as shot)', tool: 'take_screenshot', flags: ['-o FILE', '--tab N'] },
  { command: 'tab use', description: 'remember a tab for later commands (same as use)', flags: ['--tab N', '--clear'] },
  { command: 'context page', description: 'DOM snapshot of a tab', tool: 'get_page_context', flags: ['--tab N'] },
  { command: 'context console', description: 'console output of a tab', tool: 'get_console_context', flags: ['--tab N'] },
  { command: 'context selection', description: 'elements the user selected visually', tool: 'get_selected_elements', flags: ['-o DIR'] },
  { command: 'shot', description: 'screenshot a tab', tool: 'take_screenshot', flags: ['-o FILE', '--tab N'] },
  { command: 'use', description: 'remember a tab for later commands; bare, print what is remembered; --clear forgets it', flags: ['--tab N', '--clear'] },
  { command: 'daemon status', description: 'is the resident daemon running' },
  { command: 'daemon stop', description: 'stop the resident daemon' },
  { command: 'init', description: 'write an agent primer (default AGENTS.md)', flags: ['-o FILE'] },
  { command: 'skills', description: 'the handbooks, one per kind of script: name, what it is for, and its files' },
  { command: 'skill <name> [file]', description: 'read a handbook as markdown by name (agentscripts, userscripts, script-decisions, script-remotes); its last section lists its other files and when to read each, read one with `skill <name> <file>`; --json wraps the text, -o FILE writes it to a file', flags: ['--json', '-o FILE'] },
  { command: 'resources', description: 'documents the server publishes, including how to build scripts' },
  { command: 'resource <name|uri>', description: 'read one resource by name or customaise:// uri; --raw prints its text as it is, -o FILE writes it to a file', flags: ['--raw', '-o FILE'] },
  { command: 'schema', description: 'this command tree as JSON' },
  { command: 'version', description: 'print the version' },
];

interface Flags { [k: string]: string | boolean }

/**
 * The words after the last one a command takes, by its line in COMMANDS:
 * each is a usage error, never dropped. `customaise call mail_needs_reply
 * '{"brief_only":true}'` ran the tool with no arguments and exited 0, so a
 * bot that asked for a brief got a whole check's 66 KB and measured it as the
 * brief (13 December 2026; arguments go in --args). Empty for a command no
 * line names, which the dispatcher refuses itself.
 */
function wordsLeftOver(positional: string[]): { command: string; extra: string[] } | null {
  const line = commandLine(positional);
  if (!line || positional.length <= line.words.length) return null;
  return { command: line.command, extra: positional.slice(line.words.length) };
}

/** A command's words as written in COMMANDS: <id>, [id] and FILE stand for a word given. */
const placeholderWord = (word: string) => /^[<[]/.test(word) || /^[A-Z]+$/.test(word);

/** The line of COMMANDS the words name, the longest that fits; null for none. */
function commandLine(positional: string[]): { command: string; words: string[]; flags: string[] } | null {
  let found: { words: string[]; flags: string[] } | null = null;
  for (const { command, flags } of COMMANDS) {
    const words = command.split(' ');
    if (!words.every((word, i) => placeholderWord(word) || positional[i] === word)) continue;
    if (!found || words.length > found.words.length) found = { words, flags: flags || [] };
  }
  return found && { command: found.words.filter((word) => !placeholderWord(word)).join(' '), ...found };
}

/** A flag's name as parseFlags keeps it: `--tab N` is tab, `-o FILE` is out. */
const flagName = (spec: string) => (spec.startsWith('-o') ? 'out' : spec.split(' ')[0].slice(2));

/** Flags every command takes. */
const EVERY_COMMAND_FLAGS = new Set(['pretty', 'help', 'version']);

/**
 * The flags given that the command's line in COMMANDS does not list. Each is
 * a usage error: `customaise call my_tool --arg '{...}'` (for --args) ran the
 * tool with no arguments, as any flag no command reads was taken and ignored
 * (13 December 2026). Empty for a command no line names.
 */
function flagsNotTaken(positional: string[], flags: Flags): { command: string; given: string[]; takes: string[] } | null {
  const line = commandLine(positional);
  if (!line) return null;
  const takes = line.flags.map(flagName);
  const given = Object.keys(flags).filter((name) => !EVERY_COMMAND_FLAGS.has(name) && !takes.includes(name));
  return given.length ? { command: line.command, given, takes: line.flags.map((spec) => spec.split(' ')[0]) } : null;
}

/**
 * Flags that carry a value. Bare, they are a typo, and the typo used to be
 * silent: `--out` with nothing after it became boolean `true`, `abs(true)`
 * resolved to a path literally named "true", and the CLI wrote the file
 * there and exited 0 reporting success. Rejecting here rather than at each
 * call site keeps the next value-taking flag from reintroducing it.
 */
/** How long a save runs before its stages are printed. */
const SAVE_PROGRESS_AFTER_MS = 3_000;

const VALUE_FLAGS = new Set(['tab', 'out', 'args', 'args-file', 'id', 'script', 'operation', 'sets', 'timeout', 'remote', 'as', 'failed']);

/**
 * Flags that take no value, from COMMANDS. One never takes the word after it:
 * `customaise skill agentscripts --json references/x.md` set --json to the
 * file's name, so the main handbook was printed in place of the file.
 */
const SWITCH_FLAGS = new Set(['version', ...COMMANDS.flatMap((line) => (line.flags || [])
  .filter((spec) => /^--[a-z-]+$/.test(spec)).map((spec) => spec.slice(2)))]);

function parseFlags(argv: string[]): { positional: string[]; flags: Flags } {
  const positional: string[] = [];
  const flags: Flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--pretty') { pretty = true; continue; }
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (SWITCH_FLAGS.has(key)) { flags[key] = true; continue; }
      if (next !== undefined && !next.startsWith('--')) { flags[key] = next; i++; continue; }
      if (VALUE_FLAGS.has(key)) fail(EXIT.USAGE, '--' + key + ' expects a value.');
      flags[key] = true;
      continue;
    }
    if (a === '-h') { flags.help = true; continue; }
    if (a === '-o') {
      const next = argv[++i];
      if (next === undefined) fail(EXIT.USAGE, '-o expects a file path.');
      flags.out = next;
      continue;
    }
    // A short flag no command takes, kept under its own letter for the check
    // in main(). Only -o and -h are flags; a word that is only a dash is not.
    if (/^-[^-]/.test(a)) { flags[a] = true; continue; }
    positional.push(a);
  }
  return { positional, flags };
}

/**
 * `customaise <command> --help`: that command's lines of USAGE, each with the
 * lines that continue it, and the exit codes. Null for a word no line names,
 * which gets the whole text.
 */
function commandUsage(command: string): string | null {
  const lines = USAGE.slice(0, USAGE.indexOf('Typical loop:')).split('\n');
  const out: string[] = [];
  let taking = false;
  for (const line of lines) {
    const start = line.match(/^  customaise (\S+)/);
    if (start) taking = start[1] === command;
    else if (!/^ {4,}\S/.test(line)) taking = false;
    if (taking) out.push(line);
  }
  if (!out.length) return null;
  return out.join('\n') + '\n\n' + USAGE.slice(USAGE.indexOf('JSON on stdout')) + '\n';
}

/** A positional tab id, rejected as a usage error rather than sent as NaN. */
function tabNumber(raw: string): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) fail(EXIT.USAGE, 'tab id must be a number, got "' + raw + '"');
  // No tab has id 0, and the extension reads 0 as "none given": the active tab.
  if (!Number.isSafeInteger(n) || n < 1) fail(EXIT.USAGE, 'tab id must be a positive integer');
  return n;
}

/** The remembered tab this command acted on, when no `--tab` named one. */
let rememberedTab: number | undefined;

function tabOf(flags: Flags): number | undefined {
  const raw = flags.tab;
  // `--tab` without a value is rejected in parseFlags, so `true` cannot
  // reach here; absent means "use the sticky tab, else the active one".
  if (raw === undefined) { rememberedTab = resolveTab(undefined); return rememberedTab; }
  const n = Number(raw);
  if (!Number.isSafeInteger(n) || n < 1) fail(EXIT.USAGE, '--tab expects a positive integer, got "' + raw + '"');
  return resolveTab(n);
}

function parseArgs(flags: Flags): Record<string, unknown> {
  // Long text (an explanation, a rewritten draft) is awkward to quote on a
  // command line: --args-file reads the same JSON from a file.
  if (flags['args-file'] !== undefined) {
    if (flags.args !== undefined) fail(EXIT.USAGE, 'Pass --args or --args-file, not both.');
    let text: string;
    try { text = readFileSync(resolvePath(String(flags['args-file'])), 'utf8'); }
    catch (e: any) { return fail(EXIT.USAGE, '--args-file could not be read: ' + e.message); }
    try { return JSON.parse(text); }
    catch (e: any) { return fail(EXIT.USAGE, '--args-file is not valid JSON: ' + e.message); }
  }
  if (flags.args === undefined) return {};
  try { return JSON.parse(String(flags.args)); }
  catch (e: any) { return fail(EXIT.USAGE, '--args is not valid JSON: ' + e.message); }
}

/** Unwrap a tool result into the CLI's own envelope, honouring the error contract. */
/**
 * @param passthrough  The payload is a page's own tool result, not ours.
 *   `call_webmcp_tool` hands back whatever the page tool returned, so a page
 *   answering `{ success: false }` is reporting its own domain result. Do not
 *   reinterpret that as a CLI failure.
 */
function present(result: any, passthrough = false): never {
  const structured = result?.structuredContent;
  if (result?.isError) {
    const err = structured?.error ?? {};
    let message = err.message ?? result?.content?.[0]?.text ?? 'Tool call failed.';
    // A tab's id does not outlive its tab or a browser restart, and the id
    // in the message is one the caller never typed.
    // Only a missing TAB: a tool, script or remote that is not there names
    // the tab too. A tab Chrome replaced is followed to its new id, so the
    // number in the message need not be the one remembered.
    if (err.type === 'not_found' && rememberedTab !== undefined && /^(No tab with id|Tab not found)\b/.test(String(message))) {
      message += ` Tab ${rememberedTab} was remembered with \`customaise use\`. Find the tab again with \`customaise tabs\`, then \`customaise use --tab N\`, or forget it with \`customaise use --clear\`.`;
    }
    writeErr('customaise: ' + message + '\n');
    emit({ ok: false, error: { ...err, message } });
    process.exit(exitCodeForErrorType(err.type));
  }
  const text = result?.content?.[0]?.text;
  let data: unknown = structured;
  // The server's notice that hand-overs are waiting. Lifted out before
  // anything reads the data, so `customaise tabs` stays a list, and said on
  // stderr too for an agent that reads only what a command prints there.
  let inbox: unknown;
  if (data && typeof data === 'object' && !Array.isArray(data) && INBOX_NOTICE_KEY in (data as Record<string, unknown>)) {
    const { [INBOX_NOTICE_KEY]: notice, ...rest } = data as Record<string, unknown>;
    inbox = notice;
    data = rest;
    writeErr('customaise: a hand-over from a script\'s remote is waiting for an agent. If you sent that remote\'s link, take it with `customaise inbox wait --remote ID`; `customaise inbox` shows what is waiting and takes nothing. If it is not yours, leave it.\n');
  }
  // The server wraps a non-object result as `{ result }` so the shape does
  // not change with the negotiated protocol era. Unwrap it, so
  // `customaise tabs` yields a list rather than a list inside a box.
  if (data && typeof data === 'object' && !Array.isArray(data)) {
    const keys = Object.keys(data as Record<string, unknown>);
    if (keys.length === 1 && keys[0] === 'result') data = (data as Record<string, unknown>).result;
  }
  if (data === undefined && typeof text === 'string') {
    // No structured half: the text is JSON unless a tool prepended the
    // master-gate banner, in which case handing back the raw string is
    // better than pretending it parsed.
    try { data = JSON.parse(text); } catch { data = text; }
  }
  // The "Allow User Scripts" toggle is off, so nothing this agent installs will
  // run and no tool will ever register. Said on stderr, because stdout is the
  // machine-readable half and must stay parseable.
  if (data && typeof data === 'object' && (data as Record<string, unknown>).userScriptsDisabled === true) {
    writeErr(
      'customaise: "Allow User Scripts" is OFF for Customaise in chrome://extensions, '
      + 'so scripts cannot run. Open Customaise Details, enable Allow User Scripts, '
      + 'then reload the target tab.\n');
  }

  if (!passthrough && isRejection(data)) {
    const message = rejectionMessage(data);
    writeErr('customaise: ' + message + '\n');
    emit({ ok: false, error: { type: 'rejected', message }, data });
    process.exit(EXIT.REJECTED);
  }

  emit({ ok: true, data, ...(inbox === undefined ? {} : { inbox }) });
  process.exit(EXIT.OK);
}

/**
 * This shell's CUSTOMAISE_MCP_OUTPUT, as an explicit `output` argument, for
 * every verb whose tool takes one (`call`, `context page`, `context console`).
 *
 * The tool's own `auto` resolution reads the env of the process it runs in,
 * and on this door that is the DAEMON — a long-lived process that inherited
 * its environment from whichever invocation happened to spawn it, minutes or
 * hours ago. So `CUSTOMAISE_MCP_OUTPUT=inline customaise context page` did
 * nothing against a warm daemon, and worked against a cold one, which is a
 * coin-flip dressed as a setting. Measured both ways before this. Reading it
 * here makes the documented per-install setting behave the same on both doors.
 */
function outputFromEnv(): { output?: 'file' | 'inline' } {
  const v = String(process.env.CUSTOMAISE_MCP_OUTPUT ?? '').trim().toLowerCase();
  return v === 'file' || v === 'inline' ? { output: v } : {};
}

const withTab = (tabId: number | undefined): Record<string, unknown> => (tabId === undefined ? {} : { tabId });

/** `use` is local state; it needs no daemon and no extension. */
function handleUse(flags: Flags): never {
  if (flags.clear) {
    if (flags.tab !== undefined) fail(EXIT.USAGE, 'Give --tab N or --clear, not both.');
    clearState();
    emit({ ok: true, data: {} });
    process.exit(EXIT.OK);
  }
  const raw = flags.tab;
  if (raw === undefined || raw === true) {
    emit({ ok: true, data: readState() });
    process.exit(EXIT.OK);
  }
  const n = Number(raw);
  if (!Number.isSafeInteger(n) || n < 1) fail(EXIT.USAGE, '--tab expects a positive integer, got "' + raw + '"');
  writeState({ ...readState(), tabId: n });
  emit({ ok: true, data: { tabId: n } });
  process.exit(EXIT.OK);
}

/** How long `doctor` waits for the extension to find a daemon it has just started. */
const FRESH_START_WAIT_MS = 8000;

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const { positional, flags } = parseFlags(argv);

  if (flags.version || positional[0] === 'version') { writeOut(PKG_VERSION + '\n'); process.exit(EXIT.OK); }
  // Asked for, the help is the answer: stdout, exit 0. Until 23 November 2026
  // `customaise --help` went to stderr and exited 2, so the first command a
  // new agent runs was reported to it as a failure. With no command at all it
  // is still a usage error, on stderr.
  if (flags.help) {
    // `--help decisions` reads its command as the flag's value.
    const command = typeof flags.help === 'string' ? flags.help : positional[0];
    writeOut((command && commandUsage(command)) || USAGE + '\n');
    process.exit(EXIT.OK);
  }
  if (positional.length === 0) { writeErr(USAGE + '\n'); process.exit(EXIT.USAGE); }
  const notTaken = flagsNotTaken(positional, flags);
  if (notTaken) {
    const named = notTaken.given.map((name) => (name === 'out' ? '-o' : name.startsWith('-') ? name : '--' + name)).join(', ');
    fail(EXIT.USAGE, `"customaise ${notTaken.command}" takes no ${named}. Nothing was run. `
      + (notTaken.takes.length ? `It takes: ${notTaken.takes.join(', ')}.` : 'It takes no flags.')
      + ` See customaise ${positional[0]} --help.`);
  }
  const leftOver = wordsLeftOver(positional);
  if (leftOver) {
    const json = /^\s*[[{]/.test(leftOver.extra[0]);
    fail(EXIT.USAGE, `Unexpected "${leftOver.extra.join(' ')}" after "customaise ${leftOver.command}". Nothing was run.`
      + (json && leftOver.command === 'call' ? ` Tool arguments go in --args: customaise call ${positional[1]} --args '${leftOver.extra[0]}'` : ` See customaise ${positional[0]} --help.`));
  }

  installCrashGuard(fail);

  const [verb, sub, third] = positional;

  if (verb === 'init') {
    // Deliberately before the daemon connect below: teaching an agent how to
    // use this should not require a browser, a sign-in, or a running daemon.
    // A developer wiring up a repo can run it on a plane.
    const { readFileSync, writeFileSync, existsSync } = await import('node:fs');
    const target = resolvePath(String(flags.out ?? 'AGENTS.md'));
    const block = buildPrimer(PKG_VERSION);

    let next: string;
    let action: 'created' | 'updated' | 'appended';
    if (!existsSync(target)) {
      next = block + '\n';
      action = 'created';
    } else {
      const current = readFileSync(target, 'utf-8');
      const start = current.indexOf(PRIMER_BEGIN);
      const end = current.indexOf(PRIMER_END);
      if (start !== -1 && end !== -1 && end > start) {
        // Replace in place. Re-running must update the block, never stack a
        // second copy, or a project that runs this on every install ends up
        // with an AGENTS.md that is mostly us.
        next = current.slice(0, start) + block + current.slice(end + PRIMER_END.length);
        action = 'updated';
      } else {
        // Someone else's file. Append rather than rewrite: everything above
        // is theirs and none of it is ours to reformat.
        next = current.replace(/\s*$/, '') + '\n\n' + block + '\n';
        action = 'appended';
      }
    }

    try {
      writeFileSync(target, next, 'utf-8');
    } catch (e: any) {
      fail(EXIT.USAGE, 'Could not write ' + target + ': ' + (e?.message ?? e));
    }
    emit({ ok: true, data: { action, file: target } });
    process.exit(EXIT.OK);
  }

  if (verb === 'use') handleUse(flags);
  if (verb === 'doctor') {
    for (const name of ['script', 'operation']) {
      if (flags[name] !== undefined && (typeof flags[name] !== 'string' || !flags[name])) fail(EXIT.USAGE, `--${name} requires an ID`);
    }
    if (flags.operation && !flags.script) fail(EXIT.USAGE, '--operation requires --script');
  }
  // Checked before any connect, like doctor's flags, so a malformed call
  // exits 2 without reaching the extension. `--sets ''` is an empty list:
  // keep the provider with every question list Off, as MCP's `sets: []` does.
  let inboxTimeout = 300;
  if (verb === 'inbox' && flags.timeout !== undefined) {
    inboxTimeout = Number(flags.timeout);
    if (!Number.isFinite(inboxTimeout) || inboxTimeout < 1 || inboxTimeout > 3600) {
      fail(EXIT.USAGE, '--timeout takes seconds, 1 to 3600, got "' + flags.timeout + '"');
    }
  }
  let taskTimeout = 300;
  if (verb === 'task' && flags.timeout !== undefined) {
    taskTimeout = Number(flags.timeout);
    if (!Number.isFinite(taskTimeout) || taskTimeout < 1 || taskTimeout > 3600) {
      fail(EXIT.USAGE, '--timeout takes seconds, 1 to 3600, got "' + flags.timeout + '"');
    }
  }
  let decisionsSets: string[] | undefined;
  if (verb === 'decisions' && sub === 'set') {
    const provider = positional[3];
    if (!third || !provider) fail(EXIT.USAGE, 'customaise decisions set <id> <jev|openai-decisions|gemini-decisions|off> [--sets HASH,HASH]');
    if (!['jev', 'openai-decisions', 'gemini-decisions', 'off'].includes(provider)) {
      fail(EXIT.USAGE, 'provider must be jev, openai-decisions, gemini-decisions or off, got "' + provider + '"');
    }
    if (flags.sets !== undefined) {
      if (provider === 'off') fail(EXIT.USAGE, '--sets only goes with a provider; off switches the script provider off');
      decisionsSets = String(flags.sets).split(',').map((hash) => hash.trim()).filter(Boolean);
      const bad = decisionsSets.find((hash) => !/^[a-f0-9]{64}$/.test(hash));
      if (bad !== undefined) {
        fail(EXIT.USAGE, '--sets takes question list hashes from `customaise decisions <id>` (64 lowercase hex characters), got "' + bad + '"');
      }
    }
  }

  // Local, like `init`: the tree does not change with the browser's state.
  if (verb === 'schema') {
    emit({
      ok: true,
      data: {
        version: PKG_VERSION,
        output: 'JSON on stdout, diagnostics on stderr; --pretty indents',
        commands: COMMANDS,
        exitCodes: {
          [EXIT.OK]: 'ok',
          [EXIT.ERROR]: 'error',
          [EXIT.USAGE]: 'usage: unknown verb, missing argument, bad JSON',
          [EXIT.UNAVAILABLE]: 'daemon or extension not reachable, or the account could not be checked just now; do not retry blindly',
          [EXIT.AUTH]: 'signed out; retrying will not help',
          [EXIT.CAP]: 'free-tier cap reached; stop and surface the upgrade path',
          [EXIT.DENIED]: 'the person denied consent, or only the person can make this change; do not retry',
          [EXIT.TIMEOUT]: 'consent expired unanswered; may retry once, with the user told why',
          [EXIT.REJECTED]: 'Customaise refused the input; the diagnostics say what to change',
        },
      },
    });
    process.exit(EXIT.OK);
  }

  // `daemon status` answers without starting anything.
  //
  // It has to verify rather than report the file back. The token file is
  // written by a live daemon and removed on a clean exit, but a hard kill
  // leaves it behind, and that is exactly the moment someone runs `status`.
  // An earlier version read the record and said `running: true`, which meant
  // the one command whose job is to tell you what is happening lied in the
  // only case you would ask.
  if (verb === 'daemon' && sub === 'status') {
    const { readDaemonRecord, tokenPath } = await import('../daemon.js');
    const rec = readDaemonRecord();
    if (!rec) {
      emit({ ok: true, data: { running: false } });
      process.exit(EXIT.OK);
    }
    let processAlive = false;
    try { process.kill(rec.pid, 0); processAlive = true; } catch { /* gone, or not ours */ }
    // Bounded: `status` must always answer. A wedged process holding the
    // port would otherwise hang the one command whose job is to tell you
    // what is going on.
    const { endpointAnswers } = await import('./connect.js');
    const serving = await endpointAnswers(rec.port);
    const running = processAlive && serving;
    emit({ ok: true, data: {
      running,
      ...(running ? {} : { staleRecord: tokenPath(), processAlive, serving }),
      port: rec.port, pid: rec.pid, version: rec.version,
    } });
    process.exit(EXIT.OK);
  }

  // `daemon stop` must not go through connectToDaemon: connecting spawns a
  // daemon when none is running, so `stop` on an idle machine would start
  // one purely to kill it and then report `stopped: true` for something that
  // had never been running.
  if (verb === 'daemon' && sub === 'stop') {
    const { readDaemonRecord } = await import('../daemon.js');
    const rec = readDaemonRecord();
    if (!rec) {
      emit({ ok: true, data: { stopped: false, reason: 'no daemon was running' } });
      process.exit(EXIT.OK);
    }
    let signalled = false;
    try { process.kill(rec.pid, 'SIGTERM'); signalled = true; } catch { /* already gone */ }
    emit({ ok: true, data: signalled
      ? { stopped: true, pid: rec.pid }
      : { stopped: false, reason: 'daemon was already gone', staleRecord: true, pid: rec.pid } });
    process.exit(EXIT.OK);
  }

  const { client, record, started: daemonJustStarted } = await connectToDaemon(fail);

  const started = Date.now();
  // A save reports each stage it reaches, which keeps a long save alive.
  // Printing every one put 16 lines of "save deadline in up to 92s" above the
  // result of a save that took 77 ms. So a stage is said once a save has
  // taken a while, and the last one reached is said when the save fails,
  // because that is where it failed.
  let lastStage: string | null = null;
  const sayStage = (message: string) => writeErr('customaise: ' + message + '\n');
  const callTool = async (name: string, args: Record<string, unknown>) => {
    if (name !== 'export_script') {
      // One wait is at most 50 seconds on the server; leave room for its answer.
      return client.callTool({ name, arguments: args }, name === 'wait_for_handover' ? { timeout: 70_000 } : undefined);
    }
    const quiet = () => Date.now() - started <= SAVE_PROGRESS_AFTER_MS;
    try {
      const result = await client.callTool({ name, arguments: args }, {
        // The save has a 90-second absolute deadline; leave room for its final
        // status to arrive instead of abandoning it at the SDK's 60s default.
        timeout: 95_000,
        onprogress: progress => {
          if (!progress.message) return;
          if (quiet()) lastStage = progress.message; else { lastStage = null; sayStage(progress.message); }
        },
      });
      // A script the pipeline refused comes back as an ordinary result that says so.
      const refused = result.isError || isRejection(result.structuredContent)
        || isRejection((result.structuredContent as { result?: unknown } | undefined)?.result);
      if (refused && lastStage) sayStage(lastStage);
      return result;
    } catch (error) {
      if (lastStage) sayStage(lastStage);
      throw error;
    }
  };

  /**
   * `customaise call`, which is the one command that can legitimately block
   * for minutes rather than seconds.
   *
   * A call against a `prompt`-gated tool waits for the user to answer the
   * consent modal in the browser, up to five minutes; the extension holds
   * the dispatch open for exactly that long. The SDK's default request
   * timeout is 60 seconds, so without an explicit budget the CLI abandons
   * the call at minute one while the modal is still up — the user clicks
   * Approve at minute two and nobody is listening. Finding 46 in the ARD,
   * specified there and missed in the first implementation pass.
   *
   * The stderr notes exist because a terminal that has said nothing for ten
   * seconds looks hung. They go to stderr so stdout stays parseable JSON,
   * and the timed one is cleared on completion so a fast call never prints it.
   */
  const CONSENT_BUDGET_MS = 330_000;
  // A detached call and what follows it: requests the SDK client cannot make (task-rpc.ts).
  const taskRpc = createTaskRpc(record);
  const taskSummary = (task: Record<string, any>) => ({
    id: String(task.taskId), status: String(task.status),
    ...(task.statusMessage ? { statusMessage: String(task.statusMessage) } : {}),
    createdAt: task.createdAt, lastUpdatedAt: task.lastUpdatedAt,
  });

  const callToolWithConsentBudget = async (name: string, args: Record<string, unknown>) => {
    // Two different silences. The extension says when a call waits for the
    // person's consent (a progress tick, the moment the approval opens):
    // only then is consent named. A tool that is simply slow gets a line
    // that asks nothing of anybody. Until 4.0.1 one line covered both and
    // named consent on every call past ten seconds, so an agent running an
    // allowed tool went looking for an approval that did not exist.
    let consentSaid = false;
    const note = setTimeout(() => {
      if (!consentSaid) writeErr('customaise: still running; the tool has not answered yet (it may take up to 5 minutes).\n');
    }, 10_000);
    try {
      return await client.callTool({ name, arguments: args }, {
        timeout: CONSENT_BUDGET_MS,
        onprogress: () => {
          if (consentSaid) return;
          consentSaid = true;
          writeErr(
            'customaise: waiting for consent. An approval card is open on the page in the browser; with Remote Approvals on, it can also be answered from the account page or a phone (up to 5 minutes).\n',
          );
        },
      });
    } finally {
      clearTimeout(note);
    }
  };

  /**
   * The JSON carries `__consent` for a call a person decided; this is the
   * same fact for a reader of the terminal, on stderr so stdout stays the
   * result. "Always allow" changes every later call of this tool, which is
   * worth a sentence at the moment it happens. Returns its input so the
   * call site stays one expression (the rejection test reads that line).
   */
  const noteConsent = <T,>(r: T): T => {
    const sc = (r as any)?.structuredContent;
    const consent = sc?.__consent ?? sc?.result?.__consent;
    if (consent && consent.gated) {
      const where = consent.decidedBy === 'remote' ? 'from another device'
        : consent.decidedBy === 'local' ? 'on the page in the browser'
        : 'by ' + String(consent.decidedBy ?? 'an unknown surface');
      const persisted = consent.persisted === 'allow'
        ? ' "Always allow" was chosen: this tool will not prompt again on this browser.'
        : '';
      writeErr('customaise: a person approved this call ' + where + '.' + persisted + '\n');
    }
    return r;
  };

  const abs = (p: unknown) => resolvePath(String(p));

  switch (verb) {
    case 'doctor': {
      // `get_bridge_status` reads state the server already holds and spends
      // NO cap unit. This used to call `list_tabs`, so working out why MCP
      // was failing cost one of the fifty daily calls that might be why it
      // was failing.
      const statusArgs = {
        ...(flags.script ? { scriptId: String(flags.script) } : {}),
        ...(flags.operation ? { operationId: String(flags.operation) } : {}),
      };
      let r: any = await callTool('get_bridge_status', statusArgs);
      // A daemon this command has just started is not found by the extension
      // at once: it looks every 3 seconds while its connect card is open and
      // every 30 otherwise. Answering "not connected" straight away sent an
      // agent off to wait half a minute for a setup that was already working
      // (24 November 2026), so a fresh start gives the extension a moment.
      if (daemonJustStarted) {
        const until = Date.now() + FRESH_START_WAIT_MS;
        while (!r?.isError && r?.structuredContent?.extensionConnected === false && Date.now() < until) {
          await new Promise((resolve) => setTimeout(resolve, 500));
          r = await callTool('get_bridge_status', statusArgs);
        }
      }
      const s = r?.structuredContent ?? {};
      const gateOff = s.systemStatus?.userScriptsDisabled === true;
      // Attached is not usable: with "Allow User Scripts" off the extension
      // answers and nothing runs. `extension` says which of the two it is,
      // because "unreachable" beside a signed-in account and a plan tier sent
      // an agent looking for a connection fault (24 November 2026).
      const attached = !r?.isError && s.extensionConnected === true;
      const reachable = attached && !gateOff;

      // `null` means the extension never told us, which is not the same as
      // `false`. Say so rather than inventing a confident answer.
      const known = (v: unknown) => (v === null || v === undefined ? 'unknown' : v);
      const cap = s.capMode === 'unlimited'
        ? 'unlimited'
        : (s.dailyUsed === null || s.dailyUsed === undefined
            ? 'unknown'
            : `${s.dailyUsed}/${s.dailyCap} today, ${s.weeklyUsed}/${s.weeklyCap} this week`);

      emit({ ok: reachable, data: {
        cli: PKG_VERSION,
        daemon: record.version,
        // Which build actually holds :4050. The daemon may be a FOLLOWER of
        // an IDE-spawned leader from a different install, and this seam has
        // no version negotiation — so when something is inexplicably wrong
        // on a mixed fleet, this line is the diagnosis.
        leader: known(s.leaderVersion),
        node: process.versions.node,
        // Two ports, and an agent that sees only one of them reads the other
        // as a misconfiguration: the first Grok Bot run compared this line to
        // the extension's "waiting for localhost:4050" and went looking for a
        // fault that did not exist. `endpoint` is where THIS CLI talks to the
        // daemon; `extensionSocket` is where the extension dials the daemon.
        // They are meant to differ.
        endpoint: '127.0.0.1:' + record.port,
        // From the DAEMON's record, not this process's environment: the two can
        // differ (a daemon started with a different CUSTOMAISE_WS_PORT), and a
        // diagnostic that reports the caller's guess agrees with whoever is
        // asking rather than with the process being asked about. Falls back to
        // this environment only for a record an older daemon wrote.
        extensionSocket: 'ws://127.0.0.1:' + (record.wsPort ?? (Number(process.env.CUSTOMAISE_WS_PORT) || 4050)),
        extension: attached
          ? 'connected'
          : (r?.structuredContent?.error?.type ?? (s.extensionConnected === false ? 'extension_not_connected' : 'unreachable')),
        // Which build is answering. Chrome keeps an unpacked extension's old
        // worker until its card is reloaded, so the folder on disk does not
        // say (a tester three builds behind, 21 November 2026). Only while
        // attached: the leader keeps the last status after the extension
        // goes, and an old build named beside "not connected" misleads.
        extensionVersion: attached ? known(s.systemStatus?.extensionVersion) : 'unknown',
        extensionBuildHash: attached ? known(s.systemStatus?.extensionBuildHash) : 'unknown',
        signedIn: known(s.authenticated),
        tier: known(s.tier),
        cap,
        remoteApprovals: known(s.remoteApprovals),
        agentPermissions: s.agentPermissions ?? null,
        ...(s.saveStatus ? { saveStatus: s.saveStatus } : {}),
        ...(r?.isError ? { error: s.error ?? r.content } : {}),
        // The one switch that makes every script inert, and the reason this
        // was worth adding: diagnosing "my tools never appear" without it
        // means checking everything else first.
        userScripts: s.systemStatus
          ? (s.systemStatus.userScriptsDisabled ? 'DISABLED' : 'enabled')
          : 'unknown',
      } });
      process.exit(reachable ? EXIT.OK : EXIT.UNAVAILABLE);
      break;
    }
    case 'tools':   return present(await callTool('list_webmcp_tools', { tabId: tabOf(flags) }));
    case 'call': {
      if (!sub) fail(EXIT.USAGE, 'customaise call <tool> [--args JSON | --args-file FILE] [--tab N] [--detach]');
      if (flags.detach) {
        // Do not hold this command open while a person decides. A tool that
        // needs their approval answers with a task at once; `task wait`
        // collects the result. A tool that needs none answers as always.
        const answer = await taskRpc('tools/call', {
          name: 'call_webmcp_tool',
          arguments: { toolName: sub, toolArgs: parseArgs(flags), tabId: tabOf(flags), ...outputFromEnv() },
        }, CONSENT_BUDGET_MS);
        if (answer.error) fail(EXIT.ERROR, answer.error.message);
        if (answer.result.resultType !== 'task') return present(noteConsent(answer.result), true);
        const task = taskSummary(answer.result);
        writeErr(`customaise: waiting for the person to approve in the browser, or on their phone with Remote Approvals on. Collect the result with: customaise task wait ${task.id}\n`);
        return emit({ ok: true, task, next: `customaise task wait ${task.id}` });
      }
      return present(noteConsent(await callToolWithConsentBudget('call_webmcp_tool', { toolName: sub, toolArgs: parseArgs(flags), tabId: tabOf(flags), ...outputFromEnv() })), true);
    }
    /*
     * Resources, not tools. The server publishes four, and two of them are the
     * only documents that say how to build a UserScript or an AgentScript.
     * Without a verb to reach them an agent with a shell can install scripts
     * and never learn how to write one, which bites hardest exactly where the
     * CLI is the only way in: a cloud agent VM cannot attach a local MCP
     * server at all.
     *
     * Missed because the ARD reasoned parity at the transport ("the CLI is a
     * client of the protocol, not of the transport, which is what keeps a
     * single definition of every tool") and then enumerated the command
     * surface from the TOOL list. The daemon was serving these the whole time.
     */
    /**
     * The handbooks as skills: a short SKILL.md that every job reads, and
     * reference files read only when it says their case applies. An MCP client
     * that speaks Skills gets this from its host; a terminal agent gets the
     * same reading order from these two verbs. `resource` still prints a
     * handbook whole. Files come through the SDK's SkillsClient, which checks
     * each against the size and digest the server published for it.
     */
    case 'skills':
    case 'skill': {
      const skills = new SkillsClient(client);
      if (!skills.supported) {
        fail(EXIT.UNAVAILABLE, 'The running Customaise daemon is older than this command line and serves no skills. ' +
          'Run `customaise daemon stop` and try again; `customaise resource <name>` prints a handbook whole meanwhile.');
      }
      const { skills: entries } = await skills.list();
      const nameOf = (entry: Skill) => String(entry.frontmatter.name);
      const filesOf = (entry: Skill) => (Array.isArray(entry.resources) ? entry.resources : [])
        .map((file) => ({ path: file.uri.slice(entry.uri.length - 'SKILL.md'.length), bytes: file.size }));
      if (verb === 'skills') {
        return emit({ ok: true, skills: entries.map((entry) => ({
          name: nameOf(entry), description: entry.frontmatter.description, uri: entry.uri, files: filesOf(entry),
        })) });
      }
      const names = entries.map(nameOf).join(', ');
      if (!sub) fail(EXIT.USAGE, `customaise skill <name> [file]   one of: ${names}`);
      const entry = entries.find((candidate) => nameOf(candidate) === sub || candidate.uri === sub);
      if (!entry) fail(EXIT.USAGE, `No skill ${sub}. There are: ${names}.`);
      const path = third ?? 'SKILL.md';
      if (!filesOf(entry).some((file) => file.path === path)) {
        fail(EXIT.USAGE, `The skill ${nameOf(entry)} has no file ${path}. It has: ${filesOf(entry).map((file) => file.path).join(', ')}.`);
      }
      const file = await skills.read(entry, path === 'SKILL.md' ? undefined : path);
      const text = file.text ?? Buffer.from(file.bytes).toString('utf8');
      if (flags.out) {
        const target = abs(flags.out);
        writeFileSync(target, text);
        return emit({ ok: true, skill: nameOf(entry), path, uri: file.uri, file: target, bytes: Buffer.byteLength(text) });
      }
      if (flags.json) return emit({ ok: true, skill: nameOf(entry), path, uri: file.uri, text });
      // A handbook is prose: printed as it is, where every other verb prints JSON.
      writeOut(text.endsWith('\n') ? text : text + '\n');
      return;
    }
    case 'resources': return emit({ ok: true, resources: (await client.listResources()).resources });
    case 'resource': {
      if (!sub) fail(EXIT.USAGE, 'customaise resource <name|uri>   e.g. agentscript-conventions');
      // Bare names are accepted because that is what an agent reading the
      // list will type; the uri form still works verbatim.
      const uri = sub.includes('://') ? sub : `customaise://${sub}`;
      let read;
      try {
        read = await client.readResource({ uri });
      } catch (err: any) {
        fail(EXIT.USAGE,
          `No resource ${uri}. Run \`customaise resources\` to list them.`);
      }
      // A document is prose with line breaks. Inside the JSON envelope it is
      // one escaped line, which an agent has to unwrap before it can read it:
      // --raw prints the text as it is, and -o FILE writes it there.
      const text = (read.contents as Array<{ text?: unknown }>).map((part) => (typeof part.text === 'string' ? part.text : '')).join('\n');
      if (flags.out) {
        const file = abs(flags.out);
        writeFileSync(file, text);
        return emit({ ok: true, uri, file, bytes: Buffer.byteLength(text) });
      }
      if (flags.raw) { writeOut(text.endsWith('\n') ? text : text + '\n'); return; }
      return emit({ ok: true, uri, contents: read.contents });
    }
    case 'tabs':    return present(await callTool('list_tabs', {}));
    case 'tab': {
      // Written out rather than dispatched through a name map, for two
      // reasons. The tool names stay literal, so the schema-conformance test
      // can see them. And each verb states its own contract: `focus` needs a
      // tab id and `close` does not, which a shared `args` expression cannot
      // express without getting one of them wrong.
      if (sub === 'list') return present(await callTool('list_tabs', {}));
      if (sub === 'use') handleUse(flags);
      if (sub === 'shot') {
        if (!flags.out) fail(EXIT.USAGE, 'customaise tab shot -o FILE [--tab N]');
        return present(await callTool('take_screenshot', { tabId: tabOf(flags), filePath: abs(flags.out), output: 'file' }));
      }
      if (sub === 'open') {
        if (!third) fail(EXIT.USAGE, 'customaise tab open <url>');
        return present(await callTool('open_tab', { url: third }));
      }
      if (sub === 'focus') {
        if (!third) fail(EXIT.USAGE, 'customaise tab focus <tabId>');
        return present(await callTool('focus_tab', { tabId: tabNumber(third) }));
      }
      // With no id: the remembered tab, else the active one, as every other
      // command. Both sent nothing and so acted on the active tab even with
      // a tab remembered, which is not what their help said.
      if ((sub === 'close' || sub === 'reload') && third !== undefined && flags.tab !== undefined) {
        fail(EXIT.USAGE, 'Name the tab once: `customaise tab ' + sub + ' N` or `--tab N`.');
      }
      if (sub === 'close') {
        const closing = third === undefined ? withTab(tabOf(flags)) : { tabId: tabNumber(third) };
        const closed: any = await callTool('close_tab', closing);
        // The remembered tab is gone with it: later commands act on the
        // active tab again and are not each refused for a tab that is closed.
        if (!closed?.isError && closing.tabId !== undefined && closing.tabId === readState().tabId) clearState();
        return present(closed);
      }
      if (sub === 'reload') {
        return present(await callTool('reload_tab',
          third === undefined ? withTab(tabOf(flags)) : { tabId: tabNumber(third) }));
      }
      return fail(EXIT.USAGE, 'customaise tab <list|open|close|focus|reload|shot|use> ...');
    }
    case 'scripts': {
      if (sub === 'list') return present(await callTool('list_scripts', {}));
      if (sub === 'get') {
        if (!third || !flags.out) fail(EXIT.USAGE, 'customaise scripts get <id> -o FILE');
        return present(await callTool('import_script', { scriptId: third, filePath: abs(flags.out) }));
      }
      if (sub === 'install') {
        if (!third) fail(EXIT.USAGE, 'customaise scripts install FILE [--id ID]');
        const { accessSync, constants } = await import('node:fs');
        const path = abs(third);
        try {
          // Probe rather than read: `export_script` takes a path and reads it
          // in the daemon, so reading here would only be to throw the content
          // away. The probe still earns the good error, because a path the
          // user mistyped is a usage error and an agent should not have to
          // parse an errno to work that out.
          accessSync(path, constants.R_OK);
        } catch (e: any) {
          fail(EXIT.USAGE, e?.code === 'ENOENT'
            ? 'No such file: ' + path
            : 'Could not read ' + path + ': ' + (e?.message ?? e));
        }
        return present(await callTool('export_script', { filePath: path, ...(flags.id ? { scriptId: String(flags.id) } : {}) }));
      }
      if (sub === 'rm') {
        if (!third) fail(EXIT.USAGE, 'customaise scripts rm <id>');
        return present(await callTool('delete_script', { scriptId: third }));
      }
      if (sub === 'enable' || sub === 'disable') {
        if (!third) fail(EXIT.USAGE, 'customaise scripts ' + sub + ' <id>');
        return present(await callTool('toggle_script', { scriptId: third, enabled: sub === 'enable' }));
      }
      if (sub === 'fork') {
        // Forking a subscribed script produces a new, editable, DISABLED
        // copy; the file it writes is that copy, not the original.
        if (!third || !flags.out) fail(EXIT.USAGE, 'customaise scripts fork <id> -o FILE');
        return present(await callTool('import_script', { scriptId: third, filePath: abs(flags.out), fork: true }));
      }
      return fail(EXIT.USAGE, 'customaise scripts <list|get|install|enable|disable|fork|rm> ...');
    }
    case 'sync': {
      if (!sub) fail(EXIT.USAGE, 'customaise sync <dir>');
      return present(await callTool('sync_scripts', { directory: abs(sub) }));
    }
    case 'decisions': {
      // Arguments were checked before the connect above. A refusal only the
      // person can lift exits 6 (person_required); the message names the step.
      if (sub === 'set') {
        return present(await callTool('set_script_decisions', {
          scriptId: third, provider: positional[3], ...(decisionsSets === undefined ? {} : { sets: decisionsSets }),
        }));
      }
      return present(await callTool('get_script_decisions', { ...(sub === undefined ? {} : { scriptId: sub }) }));
    }
    case 'remotes': {
      if (sub === undefined) return present(await callTool('list_remotes', { ...(flags.script === undefined ? {} : { scriptId: String(flags.script) }) }));
      if (sub === 'end') {
        if (!third) fail(EXIT.USAGE, 'customaise remotes end <id or link>');
        return present(await callTool('end_remote', { remote: third }));
      }
      fail(EXIT.USAGE, 'customaise remotes [--script ID] | customaise remotes end <id or link>');
    }
    /**
     * A call that was detached while a person decides (`call --detach`). The
     * daemon keeps it: `wait` polls until it has ended and then prints the
     * tool's result exactly as `call` would have, exit code and all.
     */
    case 'task': {
      const usage = 'customaise task <get|wait|cancel> <id> [--timeout SEC]';
      if (!third || !['get', 'wait', 'cancel'].includes(String(sub))) fail(EXIT.USAGE, usage);
      const ask = async (method: string) => {
        const answer = await taskRpc(method, { taskId: third });
        // -32602: no such task. It expired, or the daemon that held it restarted.
        if (answer.error) fail(answer.error.code === -32602 ? EXIT.REJECTED : EXIT.ERROR, answer.error.message);
        return answer.result;
      };
      if (sub === 'cancel') {
        await ask('tasks/cancel');
        return emit({ ok: true, task: taskSummary(await ask('tasks/get')) });
      }
      const until = Date.now() + (sub === 'wait' ? taskTimeout * 1000 : 0);
      for (;;) {
        const task = await ask('tasks/get');
        if (task.status === 'completed' && sub === 'wait') return present(noteConsent(task.result), true);
        if (task.status === 'cancelled' && sub === 'wait') fail(EXIT.ERROR, 'The task was cancelled before the tool ran to its end.');
        const left = until - Date.now();
        if (task.status !== 'working' || left <= 0) {
          return emit({ ok: true, ...(sub === 'wait' ? { waiting: true } : {}), task: taskSummary(task), ...(task.status === 'completed' ? { result: task.result } : {}) });
        }
        await new Promise((resolve) => setTimeout(resolve, Math.min(left, Number(task.pollIntervalMs) || 2_000)));
      }
    }
    case 'inbox': {
      if (sub === undefined) return present(await callTool('list_handovers', {}));
      if (sub === 'done') {
        if (!third) fail(EXIT.USAGE, 'customaise inbox done <id> [--failed "WHY"]');
        // --failed: you could not do what was handed over. The reason is shown to the user on their page.
        return present(await callTool('finish_handover', { id: third, ...(flags.failed === undefined ? {} : { failed: String(flags.failed) }) }));
      }
      if (sub === 'wait') {
        // One server call waits at most 50 seconds, because some clients cap
        // a tool call at 60; this repeats it until the timeout the caller set.
        const until = Date.now() + inboxTimeout * 1000;
        for (;;) {
          const left = Math.ceil((until - Date.now()) / 1000);
          const result: any = await callTool('wait_for_handover', {
            seconds: Math.max(1, Math.min(50, left)),
            ...(flags.remote === undefined ? {} : { remote: String(flags.remote) }),
            ...(flags.as === undefined ? {} : { as: String(flags.as) }),
          });
          if (result?.isError || result?.structuredContent?.item || until - Date.now() < 1000) return present(result);
        }
      }
      return fail(EXIT.USAGE, 'customaise inbox [wait [--remote ID] [--as NAME] [--timeout SEC] | done <id>]');
    }
    case 'context': {
      const output = outputFromEnv();
      if (sub === 'page') return present(await callTool('get_page_context', { tabId: tabOf(flags), ...output }));
      if (sub === 'console') return present(await callTool('get_console_context', { tabId: tabOf(flags), ...output }));
      if (sub === 'selection') {
        // `-o DIR` writes the .dom.md files and screenshots into DIR. This is
        // the unambiguous counterpart to the daemon's unsolicited push: a
        // push has to guess which workspace it belongs to and declines when
        // several are live, whereas this call knows, because you ran it
        // where you wanted the files.
        const dir = flags.out ? abs(flags.out) : undefined;
        return present(await callTool('get_selected_elements',
          dir ? { writeFiles: true, directory: dir } : {}));
      }
      return fail(EXIT.USAGE, 'customaise context <page|console|selection> [--tab N]');
    }
    case 'shot': {
      if (!flags.out) fail(EXIT.USAGE, 'customaise shot -o FILE [--tab N]');
      // `output: 'file'` is pinned, not defaulted. The tool's default reads
      // CUSTOMAISE_MCP_OUTPUT from the DAEMON's environment, and under
      // `inline` the handler ignores filePath entirely — so a user who set
      // that for a chat client would ask for -o FILE and silently get no
      // file. This command's whole contract is the path it was given.
      return present(await callTool('take_screenshot', { tabId: tabOf(flags), filePath: abs(flags.out), output: 'file' }));
    }
    default:
      return fail(EXIT.USAGE, 'unknown command "' + verb + '". Try --help.');
  }
}

main().catch((err: any) => fail(EXIT.ERROR, err?.message ?? String(err)));

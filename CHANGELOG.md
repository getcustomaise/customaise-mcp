# Changelog

All notable changes to `@customaise/mcp` will be documented in this file.

## [4.0.1] - 2026-12-13

- The Script Remotes skill and guide cover `CM_remote.update(request)`, new in extension 1.7.1. It takes what `open` takes and changes a remote only while it is live: it never makes one, and rejects with `no_remote` when the user ended the remote or it was never made. A script that brings its remote up to date by itself, as it starts in a tab for example, calls `update`, so that a remote the user ended stays ended; `open` is for when the user or the agent asks for the remote. Extensions up to 1.7.0 have no `update`, and the guide says how a script checks for it.
- The guide says where a remote's call runs, in order: a tab whose page opened or updated the remote and still shows that page, the most recent first; a tab that opened or updated it and has loaded another page since; the tab whose address is nearest the one the remote was opened from; the one used most recently. It also says how to build a remote for a site where the user has more than one account: a remote of its own for each account, `update` as the script starts in each tab, and a tool that refuses a call for another account.
- `CM_remote.list()` rejects with `connection_uncertain` when Customaise could not check with its server (extension 1.7.1). It used to give the list this browser kept, with no sign, and a remote in it could have ended. `list_remotes` and `customaise remotes` still answer then, with `checked: false` and a `note` saying so.
- The Script Decisions skill and guide cover `sent` on a pending input (extension 1.7.1): `{ error: { code: 'pending', sent } }`. `sent` is true once the input's run went to the provider, or may have, and false while it has not gone. The guide also says which code an input has when its run's reply was lost (`connection_uncertain` or `invalid_response`), that `create`'s error carries `sent`, and that `rate_limited` on a call means nothing reached the provider unless an earlier try's reply was lost.
- The Script Decisions skill says when a provider stays chosen as its script changes (from extension 1.7.1), and that only answers and refusals are kept: an input that ended with an error is sent again the next time a call reaches the provider.
- The Script Remotes skill says that `tool_not_registered` also happens in a tab open from before the script last changed (a save, an update, a page included or excluded), and to reload the tab. With extension 1.7.1 the error's own message says so too.
- The handbooks write Chrome's setting as it appears there, Allow User Scripts.
- The skills `script-remotes`, `script-decisions`, `userscripts` and `agentscripts` changed. A client that keeps a person's approval of a skill asks them again for these.
- `get_script_decisions` and `customaise decisions` say when a script's calls cannot run for want of a key (extension 1.7.1). A script's `state` is `key_unavailable` when no usable key is saved for its provider and `key_rejected` when the provider refused the saved key the last time it was used, until the person saves a new key or the provider accepts this one again; each provider carries `keyRejected` beside `keySaved`. Both read `ready` before, and the only sign of a refused key was `unauthorized` on every input. Only the person can save a key, on their account page.
- `set_script_decisions` and `customaise decisions set` choose a provider for a script shared with the person too, under the same grant (extension 1.7.1). A provider is the script's settings, not its code; it used to be refused with `person_required` (`shared_script`), so a marketplace script's provider could be chosen only in the extension.
- A script's provider stays chosen when the script changes on that device (extension 1.7.1): an update from its source, a shared script's update, the person's edit, a version restored, or pages included or excluded. Each used to make the script `choose_again`, and its decisions stopped until the person chose again. An agent's edit without the grant, and a change made while the script is off, still leave it to be chosen again.
- `list_scripts` and `customaise scripts list` give each script's `version`, the `@version` of the installed code (extension 1.7.1). A shared script's source cannot be read, so its version was nowhere an agent could see. Reading a shared script's source is refused as `rejected` (exit 8), and a script that is not installed is `not_found` when read or forked; these were exit 1.
- CLI: "Account verification is temporarily unavailable" is exit 3, as other passing outages are; it was exit 1. With extension 1.7.1 the browser asks again within seconds after such a failure, where it waited up to 25 seconds.
- CLI: `customaise tab close` and `customaise tab reload` with no id act on the tab remembered with `customaise use`, as their help said; they acted on the active tab. A tab named with `--tab` still wins. `close_tab` answers with the `tabId` it closed (extension 1.7.1). When a remembered tab is gone, the error says it was remembered and how to find the tab again. `customaise use --clear` forgets it, and so does closing the remembered tab. Tab id 0 is refused as a usage error: no tab has it, and it reached the active tab.
- CLI: `customaise <command> --help` prints that command's lines and the exit codes; it printed the whole help.
- CLI: a word after the last one a command takes, or a flag it does not take, is a usage error (exit 2) and nothing runs. Both were dropped: `customaise call my_tool '{"q":"hi"}'` and `customaise call my_tool --arg '{"q":"hi"}'` ran the tool with no arguments and exited 0. Tool arguments go in `--args`, and the error says so. A flag that takes no value no longer takes the word after it: `customaise skill agentscripts --json references/recipes.md` printed the main handbook. `customaise schema` now names the id that `task wait`, `task get` and `task cancel` take, and the words `skill` and `resource` take.
- Every tool refuses an argument it does not take. A name a tool's schema did not list was dropped, so `call_webmcp_tool` with `args` in place of `toolArgs` ran the page's tool with no arguments. Each tool's schema now says `additionalProperties: false`.
- With extension 1.7.1, an agent's call that gives an AgentScript's tool an argument its schema does not declare is refused with `invalid_argument` (exit 2) before anyone is asked to approve it, and the error names the arguments the tool takes. The agentscripts skill tells scripts to declare every argument an agent may pass; a script's own remote may still pass names of its own, and a schema with `additionalProperties: true` takes any name.
- CLI: `customaise call` names consent on stderr only when an approval is open, the moment it opens ("waiting for consent"). A tool that has not answered after ten seconds gets "still running" and no word of consent. One line used to name consent in both cases, so an agent running an allowed tool looked for an approval that was not there.
- The primer and the Script Remotes skill say what `customaise inbox wait` prints when nothing was handed over (`waiting: true`, exit 0) and to pass a `--timeout` below the limit of a shell that stops long commands.
- No protocol change, and no new tool or resource. The Claude Desktop bundle is rebuilt at this version.
- Pair with extension **1.7.1**. It also works with extension 1.6.0 and later.

## [4.0.0] - 2026-12-02

- The four handbooks are served as skills, for clients that speak Skills over MCP (Claude Code from 2.1.331 and VS Code from 1.147 at the time of writing): `agentscripts`, `userscripts`, `script-decisions` and `script-remotes`. In Claude Code they appear as `/customaise:agentscripts` and so on. The client shows its model each skill's name and what it is for, loads a skill when the job calls for it, and reads a reference file (on-device AI, DevTools access, error codes, a complete example) only when the skill says its case applies. An agent writing a plain AgentScript now starts from about 21,000 characters where it used to read 72,765.
- A client without skills reads the same text as before, at the same `customaise://` addresses. Each handbook now opens with what every job needs and ends with the sections only some jobs need.
- `customaise://agentscript-conventions` no longer repeats the Script Remotes guide; it points to `customaise://script-remotes`. The handbook is 39,207 characters, down from 72,765. Agents that needed both read the same 250 lines twice.
- The server instructions fit in what Claude Code keeps. They were 5,211 characters and Claude Code shows its model the first 4,096, so every Claude Code agent lost the end of the workflow, the rule that shared scripts are read-only and the rule to ask for the user's element selections first. They are now 3,217 characters and name each handbook as a skill and as a resource.
- A `call_webmcp_tool` that is waiting for a person's approval answers with a task, for clients that support MCP Tasks (Claude Code from 2.1.304 at the time of writing). The client collects the result when the person has decided; Claude Code gives the agent its turn back meanwhile and puts no time limit on the wait. The approval is still made in the browser or on the phone, never in the client. Stopping the task closes the approval prompt. A tool that needs no approval, and any call from a client without Tasks, answers as before.
- New CLI commands: `customaise skills` lists the handbooks and `customaise skill <name> [file]` prints one, or one of its files, as markdown. `customaise call <tool> --detach` does not wait for an approval: it prints a task id at once, and `customaise task wait <id>` prints the tool's result, with the same exit code `call` would have given, once the person has decided. `customaise task get <id>` and `customaise task cancel <id>` show and stop one. A detached call lives in the helper daemon, which stops after 30 minutes without a command.
- `customaise doctor` says which build of the extension is answering: `extensionVersion` and `extensionBuildHash`, from extension 1.7.0. Chrome keeps running an unpacked extension's old build until its card is reloaded, so the folder on disk does not say. `get_bridge_status` has the same two fields in `systemStatus`.
- A command whose reader stops early, as in `customaise tabs | head -1`, always ends quietly. On macOS it sometimes crashed with `ENOTCONN: socket is not connected, write` and a stack trace, about once in fifty such runs.
- The stdio server exits when its client closes the connection. It used to stay running, holding the extension's port with no client to serve, unless the client also sent a signal.
- The handbooks answer what two new agents had to guess when they built scripts from them on 1 December: when an AgentScript runs (`document-idle` unless `@run-at` says otherwise) and what a `@match` pattern covers; that an installed script is enabled at once; when a Script Decisions call on page load is right and what each visit costs; what a tool must do when it takes its tab to another page while a remote is open; and that every call from a remote asks for approval until the user sets that tool to always allow.
- The handbooks cover extension 1.7.0: `CM_findElement` with `{ all: true }` and `{ each }`, and tools registered at the top level with each `execute` a named function.
- Built on the MCP TypeScript SDK 2.4.0.
- Pair with extension **1.7.0** and the matching **4.0.0** Claude Desktop bundle. The 26 tools, six resources, approval rules and relay protocol are unchanged, so it also works with extension 1.6.0 and later. Every tool, resource and command of 3.6.1 works as it did.

## [3.6.1] - 2026-11-25

- `npx -y @customaise/mcp` starts the server again. From 3.0.0 to 3.6.0 it answered `could not determine executable to run` and started nothing: the package installs two programs, `customaise-mcp` and `customaise`, and npx chooses by itself only when a package has one, or one named like the package. The package now also installs `mcp`, the name npx looks for, so a client set up with the short command works without an edit. A global install puts `mcp` on PATH beside `customaise-mcp` and `customaise`.
- The setup snippets in the README name the program: `npx -y -p @customaise/mcp customaise-mcp`. That form also starts 3.0.0 to 3.6.0.
- `customaise doctor` reports `"extension": "connected"` when the extension answered and Chrome's "Allow user scripts" is off for it. It reported `"unreachable"`, which read as a connection fault. `ok` is still `false`, the exit code is still 3 and `userScripts` is `"DISABLED"`.
- `customaise doctor` waits up to 8 seconds for the extension when the command itself started the helper daemon. The extension looks for a new helper every few seconds while its connect card is open and every 30 seconds otherwise, so a first run answered "not connected" for a setup that was already working.
- The command line tells its helper which agent is running it when the shell says so (Claude Code sets `AI_AGENT` and `CLAUDECODE`). With extension 1.6.1 the connect card then says "Claude Code is connected" instead of "Customaise CLI". A shell that says nothing sends nothing.
- No tool, resource or protocol change. The Claude Desktop bundle is rebuilt at this version.
- Works with extension 1.6.0. The agent's name on the connect card needs 1.6.1.

## [3.6.0] - 2026-11-23

- Add the agent inbox for Script Remotes, new in extension 1.6.0: the tools `list_handovers`, `wait_for_handover` and `finish_handover`, and the CLI verbs `customaise inbox`, `customaise inbox wait [--remote ID] [--as NAME] [--timeout SEC]` and `customaise inbox done <id> [--failed "WHY"]`. A remote that a script opened on the user's phone can hand data to the agent. `wait_for_handover` returns the item the moment they tap; one call waits up to 50 seconds, and the CLI repeats it up to its timeout (300 seconds by default, 3,600 at most). `remote` takes only what the remote you sent hands over, and `as` is the name the user's remote shows once you have it. An item is yours until you finish it, and is offered again after 10 minutes if you do not.
- `finish_handover` takes `failed`, one short sentence for the user when you could not do what was handed over (`customaise inbox done <id> --failed "WHY"`). Their remote shows "Claude Code could not finish: reason" until their next tap, and the remote's own code hears it through `customaise.onHandOver` as `state: 'failed'` with `note`. Before, an item could only be finished as done or left to be offered again.
- Add `list_remotes` and `end_remote` (`customaise remotes [--script ID]`, `customaise remotes end <id or link>`): the remotes scripts made for the user's other device, for every script or one, each with its link, and a way to end one. A remote you renamed, or whose `open` you took out of a script, stayed live under its old link for 30 days with no way for you to see it. Never end a remote to change it: a script changes its remote in place and the user keeps the link.
- A tool result that carries a remote's link also has `__remotes`: which remote it is (`id`, `name`, `script`, `title`, `handsOver`) and `next`, what to do with the link and how to wait when it hands over. A script no longer has to explain that itself.
- A hand-over item names where it came from as `remote: { id, name, title }`, the same id `list_remotes` gives and `wait_for_handover` takes.
- While a hand-over is waiting, every successful tool result says so: `customaiseInbox` in its structured content and a line of text after the result. The CLI prints it as `inbox` beside `data` and on stderr.
- Add the resource `customaise://script-remotes`, also available through `customaise resource script-remotes`: an AgentScript with `@grant CM_remote` opens a page it wrote on the user's phone, and the remote calls the script's tools in the signed-in tab on the computer. A remote is a lasting, named part of its script with one link: `CM_remote.open({ name, ... })` makes it the first time and changes that same remote every time after, a remote the user has open updates by itself, and `CM_remote.list()` and `CM_remote.close(name)` manage the script's remotes. A remote lasts until it is ended or 30 days unused. The guide covers `CM_remote.open`, `list` and `close`, the remote's `window.customaise` (`call`, `handToAgent`, `save`, `saved`, `onResumed`), the locked frame's exact rule, what Customaise shows around the remote, every error code, the limits in exact sizes, the hand-over item with an example, and ends with a complete script that installs as it stands. `customaise://agentscript-conventions` carries the same reference whole.
- `customaise://agentscript-conventions` lists the directives a script needs (`@name`, `@match`, `@grant` for each API it uses, and `@webmcp` for each tool) with the optional ones, gives the CLI form of each workflow step, and says that a tool's `name` and `description` must each be one plain string literal, because Customaise reads them from the source for its tool list.
- With extension 1.6.0, `export_script` and `customaise scripts install` refuse a second script with the same name by naming the installed one: the code `DUPLICATE_SCRIPT_NAME`, its id in `existingScriptId`, and the command that updates it.
- The server instructions and the primer `customaise init` writes point at the new guide and show how to wait for a hand-over.
- A remote's page that names none of its tools, or was opened with `handOver` and never calls `customaise.handToAgent`, is still opened, and its `__remotes` entry carries `warnings` saying so, for the agent that wrote it to fix before giving the user the link.
- The Script Remotes guide covers what Customaise shows around a remote: its bar lies over the top of the page and slides away as the user scrolls (the page keeps `--customaise-bar` clear at its top, so pin actions to the bottom), and its menu, the same on every remote, opens the site, ends the remote and, with `handOver`, hands the agent what the page last saved (`data` is then `{ from: 'customaise_menu', note, saved }`). It also shows how to put your answer on the remote after a hand-over, and how to check a remote before the user does: bring its tab to the front, because a remote that is not shown asks the browser nothing.
- `customaise://script-decisions` has a complete AgentScript, a tool that judges a list in one `createMany`, beside its UserScript. It says how an agent chooses a provider for a new script, that the choice needs no reload, and that the questions are sent, and paid for, with every input.
- `customaise --help` prints to stdout and exits 0; with no command at all it is still a usage error. `customaise resource <name> --raw` prints a document as text and `-o FILE` writes it to a file. `customaise call <tool> --args-file FILE` reads the arguments from a file. `customaise scripts install` prints a save's stages only when it takes more than three seconds or fails.
- The notice that a hand-over is waiting says whose it is to take (the agent that sent the remote's link) and that `list_handovers` (`customaise inbox`) looks without taking.
- There is no 3.5.0: its release candidates became this version.
- Pair with extension **1.6.0** and the matching **3.6.0** Claude Desktop bundle. The tool surface grows from 21 to 26 and the resources from five to six; approval rules and the relay protocol are unchanged. The three inbox tools and the two remote tools need extension 1.6.0; an older extension answers `extension_outdated`.

## [3.4.0] - 2026-11-18

- `customaise://script-decisions`, also available through `customaise resource script-decisions`, covers the Gemini Decisions API, the third Script Decisions provider in extension 1.5.0: its content blocks for audio, video and PDF documents, up to 1,000 questions and 255 levels, `input_tokens_by_modality` in a Decision's `usage`, and the `content_blocked` code for input its safety filters stop.
- The guide has a new section, The three providers, that compares Jev, the OpenAI Decisions API and the Gemini Decisions API (what each reads, its limits and its list price) and says which inputs and questions run on which, so a script can be written to run on all three.
- `set_script_decisions` and `customaise decisions set` take `gemini-decisions`. With extension 1.5.0, `get_script_decisions` returns `supported` for each script, the providers that can answer at least one of its question lists, and with a `scriptId` the providers that answer each list.
- With extension 1.5.0 a script can be given a provider that answers only some of its question lists: the others stay Off and their calls stop with `task_off`. The guide shows how to ask a provider-specific question, such as a Box question, in a list of its own and carry on without it elsewhere.
- OpenAI's provider is named OpenAI Decisions API in tool results and the guide. Its id, `openai-decisions`, is unchanged.
- Pair with extension **1.5.0** and the matching **3.4.0** Claude Desktop bundle. The 21 tools, approval rules and relay protocol are unchanged.

## [3.3.0] - 2026-11-13

- Teach `untrustedContentHint` in `customaise://agentscript-conventions`: it marks a tool whose result carries text other people wrote, such as posts, reviews or comments, and goes in `annotations` beside `readOnlyHint` and `consequentialHint`. The `gh_list_open_issues` example sets it. Extension 1.4.1 reads and forwards it.
- `customaise://script-decisions`, also available through `customaise resource script-decisions`, describes a Decision's `usage` as extension 1.4.1 returns it: `input_tokens_details` (`cached_tokens`, `cache_write_tokens`) and `output_tokens_details` (`reasoning_tokens`) when the provider reports them, counted within `input_tokens` and `output_tokens`, not added to them.
- Pair with extension **1.4.1** and the matching **3.3.0** Claude Desktop bundle. The 21 tools, approval rules and relay protocol are unchanged.

## [3.2.9] - 2026-11-02

- Teach `document.modelContext`, the WebMCP standard name since Chromium 150, in `customaise://agentscript-conventions`. Customaise 1.4.0 and later provide it; `navigator.modelContext` works in every version. A bare `document.modelContext` reaches the script's own object. A new section covers unregistering by signal, `annotations`, `execute(input, { signal })`, returned `{ error }` values and an awaitable `registerTool`.
- Note plain http pages in both handbooks: on a LAN server, an intranet name or an IP address, Chrome withholds `crypto.randomUUID`, `crypto.subtle` and `navigator.clipboard` from the page and from scripts.
- Describe `@connect` as extension 1.4.0 reads it: a domain covers itself and its subdomains on any port; `localhost`, an IP address or a bracketed IPv6 address covers only that host; a wildcard, a port, a whole URL or a pattern matches nothing.
- Describe `get_selected_elements` as returning stable, tiered selectors, and make the bundle README's update steps apply to every version.
- Update `customaise://script-decisions`, also available through `customaise resource script-decisions`, for extension 1.4.0: scripts never name a model and run the version Customaise has checked, and the guide lists the `version_unavailable`, `version_unsupported` and per-input `model_unavailable` codes.
- `call_webmcp_tool` delivers a page tool's result whole, however large. A result within `CUSTOMAISE_MCP_INLINE_MAX_KB` (64 KB by default) comes back exactly as the tool returned it. A larger one follows the new `output` argument and `CUSTOMAISE_MCP_OUTPUT`, as the context tools do: `file` writes it to `.customaise/tool-results/` in your workspace, which keeps the newest 20, and returns the path with the result's small values; `inline` returns it in the response with long lists shortened. `customaise call` forwards your shell's `CUSTOMAISE_MCP_OUTPUT` the same way.
- The CLI writes every result in full before it exits, so a large result piped into `jq` or another program arrives whole.
- `customaise://script-decisions` lists every code a script's call can stop with, adding `authentication_required`, `identity_changed`, `account_unavailable`, `device_unavailable`, `capacity_exceeded`, `source_changed`, `script_unavailable` and `capability_unavailable`.
- `customaise://script-decisions` describes the providers' own limits as extension 1.4.0 passes them through: inputs as text or Decisions API input items, images to Jev too, the `prompt_cache_key`, `prompt_cache_options` and `safety_identifier` fields, `{ waitMs, reuse }` and `pending`, answers reused for 24 hours (`reused`), `CM_decisions.limits()`, 16 runs at once shared by a script's calls and `create` calls made together sharing them, up to 400 questions with the Decisions API, Jev's Box questions, criteria and pictured descriptions, the provider's own account of an input's error (`provider`) and `quota_exceeded`, a version held for a script, and no hourly or daily limit of Customaise's own.
- Add `get_script_decisions` and `set_script_decisions`, and the CLI verbs `customaise decisions [id]` and `customaise decisions set <id> <jev|openai-decisions|off> [--sets HASH,HASH]`. With extension 1.4.0, once the person turns on Script Decisions under Full access in Agent permissions, agents can choose a script's provider, switch its question lists On or Off and resume a `loop_repeat` pause; switching a provider off needs no grant. Refusals keep the extension's `type` and `code`: `person_required` exits 6 and `service_unavailable` exits 3. `export_script` reports `scriptDecisions`, whether the provider stayed chosen for the new code; `get_bridge_status` and `doctor` report `agentPermissions.scriptDecisions`. An older extension answers `extension_outdated`.
- Both scripting handbooks say that a WebMCP tool call through MCP or the CLI ends 30 seconds after the agent makes it, unless the person is asked to approve it, while the tool keeps running in the page.
- `customaise://script-decisions` shows input items with text, JSON and image parts, a Box question with its image, and how a picture on the page becomes a `data:` URL, and says how waiting, reuse and each error code behave. `customaise://agentscript-conventions` examples now declare `prompt` and site-prefixed tool names, as its own rules ask.
- With extension 1.4.0, tab tools follow a page Chrome moves to a new tab, and a call on a discarded tab or one showing Chrome’s error page answers at once as `rejected` (exit 8), saying to reload it.
- Pair with extension **1.4.0** and the matching **3.2.9** Claude Desktop bundle. The tool surface grows from 19 to 21; approval rules and the relay protocol are unchanged.

## [3.2.8] - 2026-10-27

- Document Chrome 147 or later as extension 1.3.9's supported minimum and tested release baseline. Earlier Chrome versions are outside this release's support range.

- Correct the `GM_cookie` row of the GM API guide. `GM.cookie.list(details)` returns a Promise of the matching cookies, and the modern `set` and `delete` resolve with no value; modern methods ignore callback arguments. Legacy `GM_cookie.list(details, callback)` calls `callback(cookies, error)`, and legacy `set` and `delete` call `callback(error)`; legacy methods return undefined. An omitted URL uses the calling document's URL, which must satisfy the script's include, match and exclude rules. The 19 tools, approval rules and relay protocol are unchanged.
- Update `customaise://userscript-conventions`, also available through `customaise resource userscript-conventions`, for extension 1.3.9: when `@connect` refuses and when Customaise asks, `@run-at document-body` and `context-menu`, `@include`/`@exclude`, `@noframes`, `@run-in`, `@sandbox`, `@unwrap`, `GM_registerMenuCommand` options and Script commands, `GM_audio`, `unsafeWindow` and the `window` grants, and where scripts run: blocked and allowed pages, blocked sources and private windows.
- Align the UserScript handbook with the full 1.3.9 checkpoint set: backup restore, source preservation, grant families, default page context, callback/Promise differences, nine Script options, IPv6 declarations, compressed and large responses, local-file reload, private-session storage and update protection. Remove the mandatory-IIFE rule for imports and the selector reliability guarantee.
- Pair with extension **1.3.9** and the matching **3.2.8** Claude Desktop bundle.

## [3.2.7] - 2026-10-18

- Rewrite `customaise://script-decisions`, also available through `customaise resource script-decisions`, for extension 1.3.8: `CM_decisions.create` and `createMany` take the Decisions API's own questions, written out in the script, and return its Decision objects. With Jev selected, Customaise translates the questions and answers. The `@decisions` metadata header described in 3.2.6 is gone.
- Document the Decisions menu (provider, On/Off for each question set, today's count, problems found in the code), one request per batch, the loop guard and Resume, and which failures are sent again.
- Explain that a browser marked Operated by an AI agent cannot switch on its own Script Decisions access or raise its own limits; another device does that.
- Update both scripting handbooks, the conventions directory, the `customaise init` primer and the resource description to match. The 19 tools, approval rules and relay protocol are unchanged.
- Pair with extension **1.3.8** and the matching **3.2.7** Claude Desktop bundle.

## [3.2.6] - 2026-10-11

- Update the bundled MCP client dependency to 2.2.0 for GHSA-6qxp-vccf-f47h. The advisory concerns OAuth clients; Customaise uses local stdio/bearer connections, and still ships the patched dependency.
- Correct Chrome permission guidance: current Chrome requires Allow user scripts per extension, for store and unpacked installs. The CLI and Chrome must be on the same computer for the localhost bridge.
- Clarify how to write AgentScripts that agents can edit function by function: prefer named top-level functions and registration; IIFEs are also supported.
- Add `customaise://script-decisions`, also available through `customaise resource script-decisions`: metadata, the `CM_decisions` API, a working UserScript, AgentScript integration, device/provider setup, billing and bounded failure handling.
- Link the guide from both scripting handbooks, the conventions directory and the `customaise init` primer. The existing 19 tools and approval rules are unchanged; MCP/CLI cannot select a paid provider or authorise a device.
- Add copyable CLI and Grok Bot setup prompts to the extension, with a reference explaining each browser tool.
- Explain extension 1.3.7 sharing in both scripting handbooks and the CLI primer: Publish & share keeps subscriptions; Send creates a 24-hour link to an independent editable copy. Cover disabled receipt, source review, expiry and the fact that saved provider choices and approvals are not copied. The 19-tool surface is unchanged; there is no MCP/CLI Send or Publish command.
- Pair with extension **1.3.7** and the matching **3.2.6** Claude Desktop bundle. Script Decisions requires Power User, saved provider keys, device access and each script's provider selection.

## [3.2.5] - 2026-09-27

### Added

- `get_bridge_status` and `customaise doctor` report the connected browser's
  agent permission mode, revision, browser-profile scope and remote-only lock.
  Direct and follower connections retain the same status. Missing information
  from an older extension remains unknown rather than being reported as enabled.
- Pair with extension **1.3.6** for its optional Full access mode, unified browser
  controls and approval recovery fixes. Full access is selected by the user in
  the extension; MCP and CLI cannot enable it. Denied, undeclared and ineligible
  tools remain blocked, and Chrome DevTools access stays separate.

### Fixed

- Bundle the tested runtime dependencies in the npm tarball, so clean CLI
  installs cannot silently select a newer MCP SDK or WebSocket dependency than
  the verified Desktop bundle. Release CI checks the installed npm tarball as
  well as the bundle.

The 19-tool surface and relay protocol 2 are unchanged. The matching Claude
Desktop bundle is **3.2.5**. Restart MCP clients and any resident CLI daemon after
updating. This changelog describes the release candidate until publication.

## [3.2.4] - 2026-09-19

### Fixed

- Preserve unavailable subscription verification as an unknown/verifying state instead of applying Free caps. Calls return retryable `entitlement_unavailable` without consuming Free quota when verification cannot establish access. Confirmed subscription changes still take effect.
- Propagate structured permission refusal diagnostics and CLI exit codes consistently across direct and follower connections.
- Pin Zod to the tested lockfile version so fresh npm installations use the verified runtime dependency.
- Keep the Claude Desktop bundle aligned with the tested MCP source. Pair MCP/CLI 3.2.4 with extension 1.3.5 for the complete permission and subscription recovery behavior. Restart MCP clients and the CLI daemon after updating.

The tool surface and relay protocol are unchanged from 3.2.3. The extension also includes synced tool-permission choices, longer configurable Gemini Nano deadlines, and UI responsiveness fixes; those changes are extension-side.

## [3.2.3] - 2026-09-10

More reliable script saves and CLI connections, with progress and recovery information when a request is interrupted.

### Fixed

- **Script-save progress and cancellation.** Saves report their operation ID and preparation stage. Timeouts and client cancellation reach the owned request through both leader and follower processes. With extension 1.3.4, the deadline includes queueing and document setup, and delayed older saves cannot overwrite newer work.
- **Stale edits and uncertain save results.** `import_script` returns a source hash; `export_script` accepts `expectedCodeHash` to reject an edit based on outdated code. Check a save after a lost reply with `get_bridge_status({ scriptId, operationId })` or `customaise doctor --script ID --operation ID`. Status checks require the authenticated bridge and do not consume tool quota.
- **CLI workspace isolation.** Concurrent starts, replaced daemon credentials and project switching recover without deleting another daemon's token or inheriting another caller's workspace. Invalid tab identifiers return usage errors. Unicode paths use an explicit encoding; older daemons that cannot represent a path explain how to restart and retry.
- **Progress while waiting for approval.** HTTP/SSE responses stream immediately with backpressure instead of buffering until completion. Approval heartbeats reach the caller while a decision is pending.
- **Bounded HTTP requests.** Uploads, responses, concurrent requests and workspace retention have explicit limits. Disconnects and deadlines cancel owned requests; work that ignores cancellation keeps its admission slot until it settles.
- **Mixed-version reconnect loops.** Incompatible leader/follower relay versions return a clear rejection instead of repeatedly reconnecting. Normal leader handover remains available.

### Compatibility and limits

- Update all MCP processes together, including a running CLI daemon. The internal leader/follower relay now uses protocol 2. The same 19 MCP tools and extension bridge protocol are retained; full save cancellation and durable receipts require extension **1.3.4**. Older bridge-compatible extensions can still connect.
- Custom HTTP clients must send an absolute `x-customaise-workspace` on every request, including negotiation. URI-encoded paths also send `x-customaise-workspace-encoding: uri`; without it, percent escapes are literal. The CLI supplies these headers automatically. Stdio keeps its existing cwd/environment resolution.
- HTTP limits: uploads **8 MiB / 30 seconds**, cumulative responses **32 MiB**, concurrency **16**, recent workspaces **256 / 15 minutes**, and request duration **10 minutes**.
- A native storage write already submitted cannot be recalled. A timeout after submission can leave the outcome unknown; inspect the save status before retrying. An oversized response fails the transport rather than returning a truncated success.
- MCP tools cannot approve their own consent prompts. Remote approval routing does not independently authenticate a human or device against an agent with account credentials or full computer access.

### Release packaging

- The npm package and Claude Desktop `.mcpb` are prepared together. Release verification compares packaged JavaScript with the build, checks installed dependencies against the tested lockfile, and starts both artifacts to verify their tools and conventions.
- The Desktop builder uses the tested lockfile and an explicitly selected, pinned packer. Zod 4.6.1 and jose 6.2.12 align the lockfile with the verified npm installation.
- The public source mirror includes the complete source and test suite, builds independently, and ignores its own dependencies and build output. Mirror JSON output now finishes writing before the process exits.

## [3.2.2] - 2026-09-01

### Fixed

- **The AgentScript conventions no longer assume the reader is in an editor.** The document described a "two browsers" model whose second browser was an IDE, told the reader the daemon was "spawned by the IDE's MCP client", and offered its sample script to "IDE agents". None of that is true for an agent holding only a shell, which is precisely the reader 3.2.1 gave these documents to. The model is now two sides, brain and hands, with the brain in an editor or a bare shell and no difference to the script you write. The primer `customaise init` writes stops contrasting its reader with "an IDE agent" for the same reason.

## [3.2.1] - 2026-08-31

### Added

- **`customaise resources` and `customaise resource <name|uri>`.** The server publishes four resources and two of them are the only documents that say how to build a UserScript or an AgentScript. An MCP client gets them from `resources/list` for free; the CLI had no verb that reached any of them, so an agent with only a shell could install scripts and never learn how to write one. That bit hardest where the CLI is the only option, since a cloud agent VM cannot attach a local MCP server at all. A bare name is accepted (`customaise resource agentscript-conventions`) because that is what an agent reading the list will type, and the primer `customaise init` writes now points at them.

### Fixed

- **`doctor` reported the port it assumed, not the one the daemon is on.** The CLI read the WebSocket port from an environment fallback rather than from the daemon's own record, so it could report 4050 while the daemon listened elsewhere. That made a local verification of the bridge meaningless: it confirmed the default, not the daemon. It reads the record now.

- **A failed share says why.** Sharing a script that the server refused left the row silent, with the reason discarded. The error text is surfaced instead.

## [3.2.0] - 2026-08-28

### Added

- **A consent wait now reaches the client as progress.** The extension's approval modal has a five-minute budget; most IDEs time a tool call out at sixty seconds. Until now the bridge extended its own timer on every `dispatch_tool_pending` frame and told the client nothing, so a user who took ninety seconds to approve on their phone approved into a void: the client had reported the call failed, the tool then ran, and the agent re-issued it. Every pending frame is now a `notifications/progress` on requests that carried a `progressToken`, on both the leader and the follower door. Clients that reset their timeout on progress (the MCP SDK from 1.9, Claude Code) wait with us. Claude Desktop and Cursor cap at a fixed sixty seconds regardless at the time of writing, so `call_webmcp_tool`'s description now tells the agent what a timeout there does and does not mean, and not to blindly re-issue a call with side effects.

- **`customaise schema`** prints the command tree as JSON: every verb, the flags it takes, the MCP tool it reaches, and the exit codes. An agent discovers a CLI by asking it. A test fails if the tree and the dispatcher disagree, or if it names a tool the server does not register.

- **A modern client appears in the extension's client list from its first request.** On the 2026-07-28 revision a client's name rides `_meta` on every request, and it was read only inside tool calls, so a client that had listed tools and not yet called one had no row: Claude Desktop, freshly launched, lists tools and resources and then waits for a human, and its row was absent until the first tool call. Identity is now read from any inbound request on either door.

- **The CLI daemon appears in the extension's client list by name.** It never runs MCP `initialize`, which is where an editor's identity comes from, so it held the port invisibly: Settings showed every editor as `(follower)` and nothing as the leader. It now shows as `customaise daemon`, and the extension (1.3.2) labels the leader row `(leader)` rather than leaving it as the one with no tag.

- **Noun-verb forms for the three short verbs**: `tab list`, `tab shot`, `tab use` alongside `tabs`, `shot`, `use`, so every tab operation lives under one noun in `--help` and in the schema. `-h` now works as well as `--help`.

### Changed

- **Error codes moved out of the range the specification reserved.** The 2026-07-28 revision claims `-32020`..`-32099` for itself ("Implementations MUST NOT emit any code from this sub-range that is not defined by this specification"), and ours sat at `-32028`..`-32033` with the spec's own allocations walking toward them. They are now `-40028`..`-40033`, same last digits. Nothing branches on the number (the CLI and the envelope key on `error.type`, which did not change), and the server accepts the old values from extensions and leaders built before the move, so a mixed fleet shows one number per condition. Ships with extension 1.3.2, which emits the new values.

### Fixed

- **A process that loses the leader of `:4050` now takes the port itself.** Only one `customaise-mcp` binds the extension's WebSocket port; the rest follow it. Leadership was decided once at startup and never revisited, which left two holes with one root. A process that lost the bind and dialled a leader that had already exited died with "connection closed before handshake", which Claude Desktop reported as `Version negotiation failed` and left the Cowork and Code sessions without Customaise until the app was restarted. A process whose leader exited AFTER greeting it lived on as an orphan, dialling a dead port forever, while nobody re-bound it; the extension gives up after three reconnect attempts, so the user saw MCP "randomly disconnect" and had to toggle it by hand. Claude Desktop hits both routinely: it spawns a disposable copy of this server purely to probe its protocol revision and reaps it a second later, and on a cold boot the probe runs slowly enough for a real server to lose the bind race to it.

  `createBridge` now returns an `ElectingBridge` that races the port at startup and again the moment a follower's leader goes away, promoting itself if the port is free and rejoining whoever won it otherwise. The bind is the arbiter, so several followers losing one leader converge on exactly one. A tool call that lands mid-election waits for it rather than failing, and a call that was in flight when the leader died now fails with the typed `leader_unreachable` (CLI exit 3) instead of a bare error (exit 1). A follower evicted over a relay-protocol mismatch still fails at once with the leader's own explanation rather than waiting out an election that would only be evicted again. The 3.0.x reconnect loop inside `RemoteBridge`, which could dial but never bind, is gone; its comment had argued promotion was unnecessary because "if no leader ever comes back there is nothing to talk to anyway", which is false whenever the leader that died was the only other process.

- **A leader steps down for a newer package.** A resident daemon idle-exits only when no extension is attached, so with Chrome open it held `:4050` indefinitely: after `npm i -g @customaise/mcp@<newer>`, every editor spawned the new version, lost the bind to the old daemon, and followed it, while Settings showed "update available" for an update the user had already installed. Only `customaise daemon stop` cleared it. Every follower's hello already carried its package version; a leader that sees a strictly newer one, once that follower has identified itself as a client (Claude Desktop's disposable protocol-probe copy of this server never does, and yielding to it meant two hand-overs per Desktop update), now releases the port with a close code naming that version, the other followers hold back 300ms so it binds first, and the old leader rejoins last as a follower. If nothing binds, the election takes the port straight back, so stepping down never leaves the seat empty, and a leader that stepped down for a version that then failed to take the port will not do so again for that version for a minute, so a newer process that cannot bind leaves an older leader in place rather than an extension that is disconnected more often than not. A hand-over that succeeded is never rate-limited: if the newer process restarts and the older one wins the bind in between, it yields again at once. The version check runs before the relay-protocol check, so a newer package that also changed the relay protocol is handed the port rather than evicted with advice to restart a daemon that never exits. Prerelease tags compare equal to their base, so two builds of one release never trade the port back and forth. The extension sees the hand-over as one reconnect, a few seconds, once per update.

- **A consent modal no longer outlives the call it was asking about.** When the bridge closed with a dispatch still waiting on the user (an IDE quitting, or now a step-down), the extension was never told, so the modal stayed on screen for its full five minutes asking about a call nobody was coming back for. `close()` now sends `cancel_dispatch` for every pending call before the socket goes, the same frame an aborted call already sends, and the modal closes with it.

- **A follower evicted over a relay-protocol mismatch fails at once with the leader's explanation**, rather than waiting out an election that would only be evicted again. A call in flight when the leader died now fails with the typed `leader_unreachable` (CLI exit 3) instead of a bare error (exit 1).

### Extension side (1.3.2)

- **Reconnect heartbeat 5 minutes → 30 seconds.** The extension retries a dropped bridge three times over 35 seconds, then falls back to a `chrome.alarms` heartbeat, which is the only timer that survives the service worker being torn down. At five minutes, quitting one IDE and opening another a minute later left MCP showing disconnected for up to four more. Thirty seconds is the alarm floor on Chrome 120, the extension's minimum; one failed TCP connect per thirty seconds while nothing is listening costs nothing.

## [3.1.0] - 2026-08-25

### Added

- **`output: "inline"`, so a chat client can actually read what it asked for.** `get_page_context` and `get_console_context` write their full payload to `.customaise/` in your workspace and return a summary plus the path. That is right for an IDE agent: a DOM snapshot is routinely hundreds of KB and belongs on disk rather than in a context window. It is a dead end in Claude Desktop, which runs this server over stdio so the write succeeds, while the model on the other end has no filesystem tool with which to open what was written. The agent received a path it could never read, and there was no second move.

  Three tools now take `output`: `"file"` (the default, unchanged), `"inline"` (returns the whole payload in the response and writes nothing), and `"auto"` (follows the `CUSTOMAISE_MCP_OUTPUT` environment variable, falling back to `file`). The `.mcpb` bundle ships with `CUSTOMAISE_MCP_OUTPUT=inline` because that bundle is installed into Claude Desktop and nowhere else, so it is the one place in the system that knows its own client for certain.

  There is deliberately no client detection. `clientInfo.name` is a string allowlist, wrong for every client not on it, and the `roots` capability says a client declares project directories, not that the model can read them. Instead every file-mode response carries the retry instruction literally: call again with `output: "inline"`. A wrong default costs one extra tool call rather than ending the run.

- **`take_screenshot` can attach the image to the response.** With `output: "inline"` the capture comes back as an MCP image block instead of a PNG on disk and a path a chat client cannot open. An image cannot be shortened the way a snapshot can, so a capture over `CUSTOMAISE_MCP_INLINE_IMAGE_MAX_KB` (1536 KB of base64) saves to a file and says so, suggesting `fullPage: false`.

- **Three environment variables**, all documented in the README: `CUSTOMAISE_MCP_OUTPUT`, `CUSTOMAISE_MCP_INLINE_MAX_KB` (64), `CUSTOMAISE_MCP_INLINE_IMAGE_MAX_KB` (1536).

### Fixed

- **Tool annotations described tools that do the opposite.** Nine of nineteen tools declared only `readOnlyHint` and `openWorldHint`, and four of those claimed `readOnlyHint: true` while their handlers wrote files. `sync_scripts` was the worst: annotated read-only, it writes a directory of scripts and overwrites any local edit it lands on. Annotations are the only thing a client has to decide whether a tool needs confirming before it runs, so "read-only" on a tool that overwrites files is a missing consent prompt rather than a documentation slip. All nineteen now declare all four hints as explicit booleans matching what the handler does, every writing tool says so in its description, and a test fails the build if either drifts. OpenAI's MCP directory also rejects tools where any of the four hints is missing.

- **An unwritable workspace no longer discards a paid-for result.** The context tools dispatch to the extension first and write second, so a failed write meant a cap unit was spent and the snapshot thrown away as an error. The workspace path is a guess on IDEs that do not set a useful working directory, which makes an unwritable path an environment fact rather than an exceptional one. File mode now falls back to inline delivery with `fileWriteError` naming the cause.

- **A capture with no pixels reported success.** A bridge fault (the tab closing mid-capture, a page that blocks capture) produced a zero-byte PNG and `success: true`. It now fails with a message saying what to try.

- **`take_screenshot` corrupted any non-PNG capture**, having stripped a hardcoded `data:image/png;base64,` prefix regardless of the actual mime type.

- **`ws` upgraded to 8.21.3**, clearing CVE-2026-45736 (uninitialized memory disclosure) and CVE-2026-48779 (memory-exhaustion denial of service). Shipped bundles already carried a patched build; the declared floor did not.

### Changed

- **Large inline payloads are shortened by trimming lists, never by truncating the JSON.** What arrives still parses and keeps every key and nesting level, and the response reports each shortened list and how many items it lost. Payloads with no lists to shorten are returned complete rather than flagged truncated.

- **`customaise shot -o FILE` always writes the file**, whatever `CUSTOMAISE_MCP_OUTPUT` says. The command's contract is the path it was given.

- **`customaise context page|console` read `CUSTOMAISE_MCP_OUTPUT` from the shell that ran them.** The tools' own default consults the resident daemon's environment, and the daemon inherited its environment from whichever invocation happened to spawn it, minutes or hours earlier. Exporting the variable in your shell therefore worked against a cold daemon and did nothing against a warm one. The CLI now forwards its own environment per call, so the setting behaves the same on both doors.

## [3.0.0] - 2026-08-21

### Added

- **`customaise`, a terminal control plane.** A second binary alongside `customaise-mcp`. It talks to a resident daemon over a loopback MCP endpoint, so a coding agent with a shell can list scripts, install them, drive tabs and call WebMCP tools without an IDE in the loop.

  ```sh
  npm i -g @customaise/mcp
  customaise doctor
  customaise scripts install ./my-tool.agent.js
  customaise tab reload 42
  customaise call my_tool --args '{"q":"hello"}'
  ```

  JSON on stdout, diagnostics on stderr, and exit codes an agent can branch on: `0` ok, `2` usage, `3` extension or daemon unreachable (signing out counts, because it takes the bridge down with it), `4` the token expired or could not refresh while the bridge was up, `5` cap reached, `6` consent denied, `7` consent timed out, `8` rejected by Customaise. `8` is the one to handle first when installing scripts: it means the sanitization pipeline refused the file and the diagnostics in the payload say what to change, where `1` means something broke and rewriting the script will not help. Everything routes through the same cap enforcement and the same human-in-the-loop consent gate as the IDE path; the CLI is another door onto the same room, not a way around it.

  The daemon starts on first use and stops with `customaise daemon stop`. It authenticates the CLI with a token in a `0600` file that only exists while the endpoint is live, and it binds `127.0.0.1` only.

- **The CLI now tells you when "Allow user scripts" is off.** That toggle lives on the Customaise card in `chrome://extensions`, it resets every time Chrome restarts or the extension reloads, and while it is off no script runs and no WebMCP tool registers. The warning existed, but only in the half of a tool result a model reads: the CLI parses the structured half, deliberately kept as clean JSON, so a terminal agent got silence in exactly the situation the warning exists for. Installs succeeded, tools never appeared, and nothing said why. It is now a field on the structured result, printed to stderr so stdout stays pipeable, and `customaise doctor` reports `userScripts` and exits 3 rather than claiming a healthy setup that cannot run anything.

- **The core loop no longer bills twice.** Five tools fetched the "Allow user scripts" banner with a second, invisible `dispatchTool`, and that dispatch spent a cap unit: `list_scripts`, `export_script`, `reload_tab`, `list_webmcp_tools` and `call_webmcp_tool`. The documented loop of install, reload, list, call therefore cost **eight units instead of four**, so the free tier's real budget for the workflow the product is built around was half what it advertises. The extension now attaches that state to every `dispatch_ack` and to `init_session`, so the banner is fresher than a cached fetch would be and costs nothing. No change to what counts as usage; the second call simply stopped existing.

- **`get_bridge_status`, and `doctor` now costs nothing.** Reports whether the extension is attached, your plan tier, whether you are signed in, whether remote approvals are on, and how much of the cap is left today and this week. It spends **no cap units**: everything it reports already arrives on the bridge's `init_session` frame, so the server answers from state it holds rather than calling the browser. `customaise doctor` previously ran `list_tabs`, which meant working out why MCP was failing cost one of the fifty daily calls that might have been why it was failing. Fields that the extension has not reported come back as `unknown` rather than as a confident `false`.

- **`--version` and `--help` on `customaise-mcp`.** The published install instructions have told every IDE flow to verify with `npx -y @customaise/mcp --version`. There was no argument handling, so that command started a stdio server and hung the terminal with no output: the one step meant to say "it worked" was the step that looked broken. It now prints the version and exits.

- **Machine-readable tool errors.** Every tool now fails with a structured payload carrying a stable `type` alongside the human message, instead of a thrown string: `auth_required`, `cap_exceeded`, `extension_not_connected`, `dispatch_timeout`, `extension_outdated`, `integrity_violation`, `consent_denied`, `consent_timeout`, `internal_error`. Sixteen handlers previously threw untyped, which reached the client as an opaque failure that an agent could only respond to by retrying. Branch on `type`, never on the message text or the numeric code: the numbers sit in a range the `2026-07-28` revision has since reserved and may yet move, and the strings will not.

### Changed

- **Speaks the MCP `2026-07-28` revision, and still speaks `2025-11-25`.** The server now runs on the v2 SDK (`@modelcontextprotocol/server`) through its `serveStdio` entry, which negotiates the protocol revision per connection. A client that has not moved gets `2025-11-25`, the exact revision this server spoke before, served from the same factory. A 2026-capable client gets `2026-07-28`. One binary, both eras, nothing to configure and no flag day.

  **Why the major version.** The package was at `2.0.7` while the specification revision is colloquially called "MCP 2.0", so `2.0.7` read as though it already spoke it. It did not. Shipping the real migration as `2.1.0` would have made that worse, so the version jumps to make the two numbers stop arguing. Nothing about the extension-to-server bridge protocol changed: `MIN_EXTENSION_VERSION` is still `1.2.3` and no working install is stranded.

- **Node 20 or newer is now required** (was 18), following the v2 SDK's floor. Claude Desktop bundles its own Node and clears this comfortably.

- **zod 4.2 or newer is now required** (was 3.24), also following the SDK. Tool descriptions written with `.describe()` are preserved through the new schema conversion, and the emitted JSON Schema now declares the 2020-12 dialect.

- **Tool and resource list results carry cache hints on 2026-07-28 connections.** `tools/list`, `resources/list`, `resources/templates/list` and `server/discover` advertise a one-hour TTL, because those registration sets are fixed at build time. `resources/read` deliberately does not: it covers `customaise://scripts`, which is your live script library, and a cached copy of that would have an agent writing against scripts you no longer have. The three static conventions handbooks opt into caching individually. Everything is `cacheScope: private`.

### Fixed

- **A second MCP process no longer breaks when the first one exits.** Only one `customaise-mcp` binds the extension's WebSocket port; the rest run as followers and proxy through it. When that leader went away, followers never reattached, so restarting one IDE left every other MCP client and the CLI daemon returning "extension not connected" until each was restarted by hand. Followers now reconnect with a capped backoff and pick up whichever process holds the port next. The code comment describing the old behaviour claimed a promotion mechanism that was never implemented, which is why this survived review.

- **The connected-IDE name no longer disappears on modern clients.** Client identity arrives through the `initialize` handshake on `2025-11-25` and through a per-request `_meta` envelope on `2026-07-28`, and neither source is populated in the other era. The server now reads both, so the extension's Settings panel names the connected IDE whichever revision it negotiated.

### Internal

- The test suite no longer substitutes a hand-written stub for the MCP SDK. It had done so since March, which meant 105 tests had never exercised the library they describe. Removing the substitution required no test changes.
- `mcp/` is covered by the repository's CI for the first time, along with a changelog currency gate mirroring the extension's.

## [2.0.7] - 2026-05-28

### Added
- **`CM_promptAI` on-device AI conventions.** New `CM_promptAI` section in both UserScript and AgentScript conventions resources covers the full Phase 1.5 surface shipping alongside this release. When to reach for the user's local Gemini Nano model (Chrome 148+) instead of routing every prompt through the calling IDE agent. The `@grant CM_promptAI` declaration. The bare call (`await CM_promptAI(input, opts?)`) with options (`schema`, `system`, `temperature`, `topK`, `timeoutMs`, `signal`, `omitResponseConstraintInput`). The sub-method surface: `CM_promptAI.availability()`, `CM_promptAI.params()`, `CM_promptAI.warm()`, `CM_promptAI.session(opts?)`, `CM_promptAI.stream(input, opts?)`. The session-instance shape (`.prompt`, `.promptStream`, `.append`, `.clone`, `.measureContextUsage`, `.refresh`, `.destroy`). Multimodal input as a parts array carrying text + image (Blob / ImageBitmap / BufferSource / ArrayBuffer) + audio (Blob / BufferSource). Token-by-token streaming returned as `AsyncIterable<string>` consumed with `for await`. The per-part 4 MB size cap and 16-megapixel ImageBitmap pre-encode guard. The sampling-pair rule (`temperature` and `topK` both-or-neither). The 16-sessions-per-tab cap with 10-minute idle GC. The `'downloadprogress'` event channel via `EventTarget`. The 13 typed error codes (`PROMPT_AI_UNAVAILABLE`, `PROMPT_AI_TIMEOUT`, `PROMPT_AI_SCHEMA_UNSUPPORTED`, `PROMPT_AI_SCHEMA_VIOLATION`, `PROMPT_AI_BAD_INPUT`, `PROMPT_AI_ENCODING`, `PROMPT_AI_CONTEXT_OVERFLOW`, `PROMPT_AI_NETWORK`, `PROMPT_AI_SESSION_GONE`, `PROMPT_AI_SESSION_RECYCLED`, `PROMPT_AI_ABORTED`, `PROMPT_AI_CANCELLED`, `PROMPT_AI_FAILED`). The 25-second default timeout with a 28-second bridge ceiling. A structured-output example using `opts.schema`. The "use it for classification, summarisation, JSON extraction, image and audio description, short multi-turn dialogue. NOT for large code generation or multi-step reasoning" use-case guidance.
- **`GM_cookie` sub-method documentation.** The `GM_cookie` entry now spells out the frozen-object shape (`.list` / `.set` / `.delete`), the `details` argument shape (mirroring `chrome.cookies.getAll`'s filter), the promise + Node-style callback dual-mode contract, and notes the `.store` method as a Firefox-container-specific Tampermonkey method that's stubbed and will reject on Chromium.
- **Bulk storage entries** (`GM_setValues`, `GM_getValues`, `GM_deleteValues`) under the Storage table, marked Tampermonkey v5.3+ parity, with the right argument shapes (object for set, array-or-object for get with defaults, array for delete).
- **`details` shapes for the previously-vague network and UI APIs.** `GM_xmlhttpRequest`, `GM_download`, `GM_notification`, `GM_setClipboard`, `GM_openInTab`, and `GM_getTab` / `GM_saveTab` / `GM_getTabs` now document every field IDE agents would otherwise have to guess (method, url, headers, data, responseType, timeout, onload + callbacks for the network APIs; title, image, highlight, silent, timeout, onclick, ondone for notification; active, insert, setParent for openInTab; the per-tab-vs-extension-wide storage distinction for the tab APIs).

### Changed
- **GM_* table count from 22 to 26.** Adding `GM_cookie` + the three bulk-storage entries brings the documented surface in line with the canonical `SUPPORTED_GRANTS` set in `extension/src/background/services/metadata-schema-normalizer.js`.
- **CM_devtools error code list completed.** Adds `DEBUGGER_PERMISSION_NOT_GRANTED` and clarifies the semantic split with `DEVTOOLS_DISABLED_BY_USER`: the former is the rare "Chrome's `debugger` permission itself is revoked" failure (user fixes via extension reload), the latter is the common "Settings → Scripts → Chrome DevTools Access toggle is OFF" failure (user fixes by flipping the toggle).
- **Paired with extension 1.2.7.** `MIN_EXTENSION_VERSION` stays at `1.2.3` (the v2-bridge-protocol floor, unchanged); the extension's `EXPECTED_MCP_VERSION` constants are bumped to `2.0.7` so the in-extension MCP status surface shows "current" for this release and "update available" for any 2.0.6 client still running.

## [2.0.6] - 2026-05-22

### Changed
- **Public script API renamed `VM_` → `CM_`.** The conventions resources (`customaise://userscript-conventions`, `customaise://agentscript-conventions`) and tool guidance now reference `CM_findElement`, `CM_findExternalElement`, `CM_devtools`, and `CM_withDevtools`. Internal storage keys and wire identifiers are unchanged.
- **`MIN_EXTENSION_VERSION` corrected to `1.2.3`** — the actual extension version that shipped the v2 bridge protocol. The previous `1.4.0` was a stale display string; it never gated the v2 handshake (which keys off `protocolVersion`), so functional behaviour is unchanged. It only affected the "update your extension" message shown to genuinely pre-v2 extensions, which now names the correct version.

### Added
- **Chrome DevTools access conventions.** New `CM_devtools` / `CM_withDevtools` section in both conventions resources: when CDP is the right tool, the `@grant CM_devtools` + `@devtools-justification` requirement, the per-session **Settings → Scripts → Chrome DevTools Access** toggle (off by default, resets every Chrome restart), session lifecycle, usage patterns, and the full error-code table.

## [2.0.5] - 2026-05-15

### Added
- **`take_screenshot` full-page and any-tab capture.** New `fullPage` boolean captures the whole scrollable page in one image. The response now includes `width`, `height` (parsed from the PNG), `captureMode`, and `truncated`. Background and cross-window tabs are captured without stealing OS focus.

### Changed
- **`open_tab` opens in the background by default** (`active: false`). Pass `active: true` to bring the new tab to the foreground. Stops AI agents from snatching the user's current tab while building or testing scripts.
- **`get_page_context` summary** reads `componentsSummary` and `overview.counts` for a richer DOM overview.

## [2.0.4] - 2026-05-15

### Added
- **Claude Desktop `.mcpb` bundle.** New `mcp/mcpb/` build pipeline (manifest, `build.mjs`, README, icon) producing `customaise.mcpb`, so Claude Desktop users install the same bridge that Cursor, Claude Code, and Codex users get through their MCP configs.

## [2.0.3] - 2026-05-13

### Added
- **AgentScript conventions: bare `navigator.modelContext` guidance.** New section in the `customaise://agentscript-conventions` resource telling AI agents to reference `navigator.modelContext` with the bare `navigator` identifier — never `globalThis.navigator.modelContext`, `window.navigator.modelContext`, or `self.navigator.modelContext`. Customaise wraps `navigator.modelContext` per-script with a function-scoped Proxy that enforces user-set Deny overrides, attributes tool-conflict signals to the right scriptId, and surfaces collisions through the Tool Conflict UI badge. Explicit-global lookups skip the lexical scope chain and hit the unwrapped browser navigator, bypassing those semantics. The section also documents a deliberate W3C spec deviation: the wrapper SWALLOWS the `InvalidStateError` throw on duplicate tool registration so multi-conflict UX surfaces all collisions in one pass — scripts that explicitly `try/catch` that error will never see it; rely on the Tool Conflict badge instead. No bridge code change; documentation-only.

## [2.0.2] - 2026-05-05

### Fixed
- **Doubled error prefix in IDE error popups.** Cap-exceeded and other typed errors surfaced in IDEs as `MCP error -32029: MCP error -32029: Daily MCP cap reached…`. The MCP SDK's `McpError` constructor prepends `MCP error <code>:` to the underlying message; when the server threw an `McpError` and the SDK serialized `error.message` over the wire, the client-side SDK prepended the prefix a second time on receipt. The bridge now throws a plain `Error` with `code` and `data` attached so the prefix appears exactly once in IDE error popups.

## [2.0.1] - 2026-05-05

### Fixed
- **Documentation only.** The 2.0.0 release notes referenced "Customaise extension 1.4.0 or newer" as the v2 bridge cutoff. The actual cutoff is **1.2.3**, which is the version that ships the v2 bridge to the Chrome Web Store. README and CHANGELOG corrected. No code change.

## [2.0.0] - 2026-05-05

### Added
- **Free tier with caps.** MCP Bridge is now free for any signed-in Customaise user. Free use is capped at **50 successful tool calls per UTC day** and **150 per rolling 7-day window**. Power User unlocks unlimited. The cap covers every successful tool dispatch (built-in tools and WebMCP calls alike); failed calls and protocol-level traffic do not count toward it.
- **Sign-in required.** The bridge no longer accepts anonymous sessions. Sign in to Customaise from the extension popup before adding the MCP server to your IDE config.
- **New JSON-RPC error codes** in the implementation-defined slot, returned with structured `data` payloads so IDEs can render rich messages:
  - `-32028 MCP_AUTH_REQUIRED`. Sign in to Customaise from the extension popup.
  - `-32029 MCP_CAP_EXCEEDED`. Free cap reached. `data` carries `scope`, `used`, `limit`, `resetAt` so the IDE can show when access resumes.
  - `-32030 MCP_DISPATCH_TIMEOUT`. Extension did not ack within the configured window (default 90s, override via `CUSTOMAISE_MCP_DISPATCH_TIMEOUT_MS`).
  - `-32031 MCP_EXTENSION_OUTDATED`. Update Customaise from the Chrome Web Store.
  - `-32032 MCP_INTEGRITY_VIOLATION`. Reconnect MCP from the Customaise extension Settings.
  - `-32033 MCP_RELAY_PROTOCOL_MISMATCH`. Two customaise-mcp processes on this machine were built against different relay frame vocabularies. The error names both versions; restart the older process (usually the IDE-spawned server, or `customaise daemon stop`).

### Changed (breaking)
- **Leader/follower relay contract.** When several customaise-mcp processes share one machine, the first binds `:4050` and the rest relay through it. That seam now carries its own protocol version, negotiated at attach: the leader evicts a follower from a different contract, and a follower refuses to dispatch through a leader from one, each with an error naming both versions and which process to restart. Package versions may differ freely across a rollout; only frame-shape changes move this number.

- **v2 bridge protocol.** The WebSocket frames between the MCP server and the Customaise extension changed shape. **This MCP server requires Customaise extension 1.2.3 or newer.** Older extensions return `-32031 MCP_EXTENSION_OUTDATED` on first dispatch.
- **Server version reported on the MCP handshake** is now `2.0.0`.

### Compatibility
- Requires Customaise extension 1.2.3 or newer.
- No change to `.cursor/mcp.json` / `.windsurf/mcp.json` / `claude_desktop_config.json` / Codex / Antigravity / Kiro configs. Existing IDE configs continue to work unchanged.

## [1.3.0] - 2026-04-23

### Added
- **Multi-IDE support.** Run `customaise-mcp` from more than one IDE at the same time (e.g. Cursor + Claude Code, or Antigravity + Windsurf). Previously a second instance exited with "MCP error -32000: Connection closed" because port 4050 was already taken; now the second instance automatically routes through the first and both IDEs can use the Customaise extension concurrently.
- **Connected-IDE visibility in the extension.** The Customaise sidebar (Settings → Developer Tools) now shows which MCP version is connected and which IDEs are using it — useful to confirm the right agent is wired in before issuing commands.

### Security
- **Loopback-only WebSocket bridge.** WS handshakes from non-loopback addresses are rejected at 403. Closes a narrow LAN-peer probing path. No compat impact — the extension and MCP client both connect via localhost.
- **Handshake validation on the second MCP instance.** If the second instance finds port 4050 held by something that isn't `customaise-mcp`, it fails fast with a clear error instead of hanging.

### Compatibility
- No MCP-client-side contract changes. Existing `.cursor/mcp.json` / `.windsurf/mcp.json` / etc. configs continue to work unchanged.
- Requires Customaise extension 1.3.0+ to see the new connected-IDE panel; older extensions still work with this MCP but won't render the version/client list.

## [1.2.0] - 2026-04-19

### Added
- **WebMCP agent tools** (2 tools): `list_webmcp_tools` and `call_webmcp_tool`. AgentScripts can now register tools on web pages via `navigator.modelContext.registerTool(...)`, callable from your IDE through the MCP bridge.
- **Tab control** (3 tools): `open_tab`, `close_tab`, `focus_tab`. Tool count is now **18** (was 13).
- **AgentScript conventions resource**: `customaise://agentscript-conventions` with the full reference for declaring and registering WebMCP tools.
- `CHANGELOG.md` and `LICENSE` now ship in the tarball.

### Changed (behavior MCP clients should know about)
- **`call_webmcp_tool` can block for up to 5 minutes** when the tool is declared with the `prompt` permission in the AgentScript `@webmcp` header. The Customaise extension surfaces an in-browser consent modal, and the tool body only runs if the user approves. Previously, tool calls were fire-and-forget; this is a **user-visible latency change** for any client that invokes prompt-gated tools. Surface a pending state to the end user rather than timing out aggressively.
- **"Always allow / Always deny"** persists per-script per-tool on the user's device, so subsequent identical calls may run without showing a modal. Transparent to the MCP client.
- **Remote HITL approvals (optional, user opt-in)**: if the user has Power User and has enabled Remote HITL Approvals on their account page, prompt-gated calls are also mirrored there. No MCP-client-side change; the tool simply returns whenever any authorised surface resolves.
- **Server-reported version now tracks `package.json`.** Previously the MCP handshake hardcoded `1.0.3` and drifted silently. The number IDE clients see is now the same as the published version.
- **`prompts` capability removed from the initialize handshake.** The server never registered any prompts, so advertising `prompts: {}` led clients to list an empty collection. If prompts ship later they will be added back alongside `server.prompt(...)` registrations.

### Security
- **WebSocket bridge enforces an Origin allowlist.** Only connections from Chrome extension service workers with the known Customaise extension IDs are accepted. A malicious webpage can no longer open `new WebSocket('ws://localhost:4050')` and issue tool calls behind the user's back. See the README "Security Boundary" section for the threat model and the `CUSTOMAISE_MCP_EXTRA_EXTENSION_IDS` / `CUSTOMAISE_MCP_ALLOW_INSECURE` env vars for dev and test flexibility.
- **Tool-call arguments are KMS-encrypted at rest** in Firestore when remote approvals are enabled. Metadata (toolName, scriptName, origin, timestamps) stays plaintext, matching the sensitivity tier of billing records. Arguments transit HTTPS in plaintext to the backend, then encrypt before persistence.
- No MCP client-side secrets, cookies, or session tokens cross the bridge. Tool calls run inside the user's browser session; the MCP server only initiates them.

## [1.1.1] - 2026-03-29

### Fixed
- Documented `CUSTOMAISE_WORKSPACE` for IDEs that don't set cwd to the project root (Claude Desktop, Antigravity).
- Clarified where `.customaise/dom-context/` files are saved in the README.

## [1.1.0] - 2026-03-29

### Added
- **Visual DOM Targeting** (1 tool): `get_selected_elements` retrieves user-selected DOM elements with bulletproof tiered selectors and cropped screenshots.
- **Real-time DOM context push**: when MCP is connected, `.dom.md` files and element screenshots are pushed to the workspace as the user selects elements in the browser.
- **Screenshot element highlighting**: `take_screenshot` now supports optional high-contrast red element highlighting for visual debugging.

### Fixed
- **Screenshot reliability**: hardened the capture pipeline with a defensive retry mechanism and pre-injection of content scripts to eliminate race conditions.
- **Message queueing**: MCP commands are queued via the onboarding queue if the React UI hasn't finished initializing, preventing silently dropped messages on fresh tabs.

### Changed
- Added Kiro to the supported IDE list in description and README.
- Added `kiro` and `antigravity` npm keywords for discoverability.
- Updated tool count from 12 to 13 in README.

## [1.0.1] - 2026-03-23

### Fixed
- Corrected repository URL in package metadata.

## [1.0.0] - 2026-03-23

### Added
- **Script Lifecycle** (5 tools): `list_scripts`, `import_script`, `export_script`, `delete_script`, `toggle_script`.
- **Browser Context** (3 tools): `get_page_context`, `get_console_context`, `list_tabs`.
- **Testing & Verification** (2 tools): `reload_tab`, `take_screenshot`.
- **UI Control** (1 tool): `toggle_ui`.
- **Batch Operations** (1 tool): `sync_scripts` with `.customaise-manifest.json` mapping.
- **File Watcher**: auto-exports `.user.js` files on save with a 500ms debounce.
- **MCP Resources**: `customaise://scripts`, `customaise://scripts/{id}`, `customaise://conventions`.
- **Rich validation feedback**: structured diagnostics from the Customaise sanitization pipeline.
- **Cross-platform `take_screenshot`**: uses `os.tmpdir()` for auto-generated paths.
- **Console log filtering**: client-side `level` parameter for `get_console_context`.
- **Filename collision handling**: deduplication in `sync_scripts` bulk export.

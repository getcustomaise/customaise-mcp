/**
 * The handbooks for writing Customaise scripts: userscripts and AgentScripts. Served to agents
 * outside the browser as `customaise://userscript-conventions` and
 * `customaise://agentscript-conventions` (server.ts), and to the in-browser chat through its
 * read_guide tool (generated into extension/src/shared/ai/customaise-guides.js by
 * scripts/build-chat-guides.cjs). One text for both, so what agents are told cannot drift.
 *
 * Each handbook is kept a section at a time, and its Handbook (at the end of
 * this file) says which sections every job reads and which are read when
 * needed; handbooks.ts makes the resource text and the skill from that. Keep
 * this file free of runtime imports: the Landing page's build and an extension
 * Jest test read its neighbours directly, and neither resolves `./x.js` to a
 * TypeScript file.
 */
import type { Handbook } from './handbook.js';

export const SCRIPT_SHARING_CONVENTIONS = `## Sharing and independent copies (extension 1.3.7)

The user opens Quick Actions → Share Script in the extension. Publish & share creates a hosted, read-only subscription with publisher updates. Send creates a 24-hour link to an independent editable copy; sending requires Power User, while a free signed-in account can receive it. MCP/CLI has no Send or Publish tool: do not invent commands or bypass the extension controls.

Received copies start disabled, keep their own edits and saved selectors, and receive no publisher updates. Reinstalling the same Send link does not overwrite edits or re-enable the copy. Link expiry or Stop this send blocks future access but cannot recall installed copies. Refresh replaces the active link's snapshot with the current saved script and resets its 24-hour deadline; opening or copying the URL does not refresh it.

Anyone with the active link can preview its source. Review source and saved selectors for secrets before sharing. Saved account keys, browser logins, GM values, tool approvals and Script Decisions provider choices are not copied; credentials written into source remain included. Recipients configure their own required grants, device access and paid provider. Fork a read-only subscription before editing or sending an independent copy. Shared means a subscription in list_scripts; a received Send copy is an owned local script.
`;

const USERSCRIPT_SECTIONS = {
  intro: `# Customaise UserScripts

For something the user works from their phone (a list to choose from, a form to review) while the script acts in this tab, that is Script Remotes, and only an AgentScript can make a remote: read the Script Remotes handbook (this server's \`script-remotes\` skill, or customaise://script-remotes) and write the script as an AgentScript.

For paid typed decisions inside this script, read the Script Decisions handbook (the \`script-decisions\` skill, or customaise://script-decisions) before writing code. It covers @grant CM_decisions, CM_decisions.create and createMany with questions written out in the code, device/provider setup and failure handling.
`,

  fileFormat: `## File Format & Structure
Every userscript is a single \`.user.js\` file with a metadata block at the top. 
For new scripts, prefer **named functions** inside an IIFE: the script's names stay out of the page's, and each part can be found and changed on its own. Valid imported scripts do not have to use this structure: preserve their source and metadata. Do not rewrite a working library just to match this example. See \`@unwrap\` below for direct page execution.

\`\`\`javascript
// ==UserScript==
// @name        My Script
// @namespace   https://customaise.com
// @description What this script does
// @match       https://example.com/*
// @version     1.0
// @grant       GM_log
// @run-at      document-idle
// ==/UserScript==

(function() {
  'use strict';
  
  // Good: Named functions allow Customaise to edit them individually
  async function init() {
    GM_log('Script initialized');
    await hideAnnoyingBanner();
  }

  async function hideAnnoyingBanner() {
    // Replace this selector after inspecting the actual page.
    const banner = document.querySelector('[data-annoying-banner]');
    if (banner) banner.style.display = 'none';
  }

  init();
})();
\`\`\`
`,

  metadata: `## Metadata Directives
| Directive | Required | Description |
|-----------|----------|-------------|
| \`@name\` | ✅ | Script name; the namespace also contributes to imported identity |
| \`@match\` | Recommended | URL pattern(s) where the script runs (\`*://*.example.com/*\`). Include-only scripts are also supported; \`@exclude\` takes precedence. Imported \`@include\` rules follow the user’s Include mode setting. |
| \`@description\` | Recommended | What the script does |
| \`@version\` | Recommended | Semantic version (defaults to 1.0) |
| \`@grant\` | Optional | GM_* or CM_* APIs to enable (use \`none\` for no special APIs) |
| \`@run-at\` | Optional | When to inject: \`document-start\`, \`document-body\`, \`document-end\`, \`document-idle\` (default), or \`context-menu\`, which runs the script when the user picks it in Chrome's right-click menu |
| \`@connect\` | Optional | Hosts the script reaches with \`GM_xmlhttpRequest\` (e.g., \`api.github.com\`). List every host: once a script lists any, an unlisted host is refused. With no \`@connect\` line, or \`@connect *\`, Customaise asks the user about each new host. \`@connect none\` allows only the page's own site, which never needs an entry. |
| \`@domId\` | Auto | Auto-managed by Customaise for \`CM_findElement\`. **Do not edit manually.** |
| \`@require\` | Optional | External JS libraries to load before the script |
| \`@resource\` | Optional | Named external resources (CSS, JSON, images) accessible via \`GM_getResourceText/URL\` |
| \`@include\` / \`@exclude\` | Optional | More URL patterns where the script runs, or never runs; regular expressions allowed |
| \`@noframes\` | Optional | Run in the top-level page only, not in frames |
| \`@run-in\` | Optional | \`normal-tabs\` or \`incognito-tabs\` to run only in normal or only in private windows |
| \`@sandbox\` / \`@inject-into\` | Optional | \`@sandbox DOM\` or \`@inject-into content\` asks to run apart from the page. Under the default Script isolation setting scripts run alongside the page anyway, so read page variables through \`unsafeWindow\` rather than relying on isolation |
| \`@unwrap\` | Optional | Run directly in the page without a wrapper |
| \`@namespace\` | Recommended | Script namespace. Use \`https://customaise.com\`. |
| \`@author\` | Optional | Script author |
`,

  findElement: `## CM_findElement (Tiered DOM Targeting)
Customaise resolves saved element selections through several selector strategies. These help with changing classes and layout, but a changed or missing target can still fail. Check the result against the current page and handle a missing element.

**Usage:**
1. You must declare \`@grant CM_findElement\`
2. Pass a \`dom_*\` ID string (e.g., \`await CM_findElement('dom_1234567890_abc')\`)
3. **Important:** \`dom_*\` IDs are generated by the user using the Customaise DOM selector tooltip. Do not invent your own \`dom_*\` IDs. If creating elements dynamically, use standard \`document.querySelector\`.
4. The function is async and must be awaited.
5. **Every element like it:** a pick also records what repeats the element on the page (each post, each row). \`await CM_findElement('dom_…', { all: true })\` returns every one on the page, waiting like a single find until one exists (pass \`timeout\` to limit the wait). \`await CM_findElement('dom_…', { each: el => { … } })\` calls back once for each one now and for each one that appears later, and resolves to a function that stops watching. Use these instead of a \`querySelectorAll\` written by hand. Both give the elements themselves, not the self-healing reference a single find gives: when the page replaces an element, \`{ each }\` hands over the new one, but a page that reuses an element for other content (a virtualised list as it scrolls) does not hand it over again, so check what it shows when that matters.

When a site changes and the element is found only by a weaker match that still shows what was picked (its text, link or image), Customaise learns the element's new selectors and keeps them with the script, so the next run finds it directly.

**CM_findExternalElement:** Works like \`CM_findElement\` but targets elements inside cross-origin iframes. Requires \`@connect\` for the iframe's domain. Usage: \`await CM_findExternalElement('dom_ext_xxx')\`.
`,

  promptAI: `## CM_promptAI (On-Device AI / Gemini Nano)

Run Chrome's built-in Prompt API (on-device Gemini Nano) from your script. Runs on-device: no API key, no cost, no server round-trip, works offline once the model is provisioned. Chrome desktop only (the model is not present on Android/iOS or other browsers), so always feature-detect.

Declare \`// @grant CM_promptAI\`.

### Capability probe

- \`await CM_promptAI.availability()\` → \`'available' | 'downloadable' | 'downloading' | 'unavailable'\`. Check it first and degrade gracefully when it is not \`'available'\`.
- \`await CM_promptAI.params()\` → \`{ defaultTopK, maxTopK, defaultTemperature, maxTemperature }\` or \`null\`. Use it to default sampling options safely; hard-coded values may drift across Chrome versions. Returns \`null\` when Nano is unavailable.

### Single-shot prompt (most common)

\`\`\`js
const text = await CM_promptAI(input, options?);
\`\`\`

\`input\` is one of:
- A plain string (treated as a user-role text prompt).
- A multi-turn message array: \`[{ role: 'system'|'user'|'assistant', content: <string OR parts[]> }]\` where the system message must be index 0.

Multimodal \`content\` parts: \`[{ type: 'text', value: '...' }, { type: 'image', value: <Blob|ImageBitmap|ArrayBuffer|data-URL> }, { type: 'audio', value: <Blob|ArrayBuffer|data-URL> }]\`. Image/audio cross the bridge as base64 data URLs (the shim serialises Blob/ImageBitmap automatically) and the SW reconstructs them before passing to Chrome. **Per-part size cap is 4 MB** (Blob \`.size\` or PNG-encoded byte length for ImageBitmap), plus a **16 megapixel pre-encode guard for ImageBitmap** (4096 × 4096 max — covers any realistic photo including 4K). Larger inputs reject with \`PROMPT_AI_BAD_INPUT\` and an actionable downscale message.

\`options\`:
- \`schema\` — JSON Schema → \`responseConstraint\`. The result string \`JSON.parse\`s into your schema.
- \`omitResponseConstraintInput: true\` — keeps the schema OUT of the model's context window (token economy). **Requires \`schema\` too** — passing it without a schema rejects with \`PROMPT_AI_BAD_INPUT\` (the option only suppresses serialising a constraint that exists).
- \`system\` — convenience string folded into \`initialPrompts[0]\` when no \`initialPrompts\` array is supplied.
- \`initialPrompts\` — full \`[{role, content}]\` array; takes precedence over \`system\`.
- \`temperature\` AND \`topK\` — sampling. **Both-or-neither**: Chrome rejects session-init if only one is provided. Out-of-range values (\`topK<1\`, \`temperature<0\`, \`temperature>maxTemperature\`) also reject as \`PROMPT_AI_BAD_INPUT\`. Pre-flight validated at the shim; you'll get the typed error rather than Chrome's misleading internal error. Read \`CM_promptAI.params()\` for defaults/limits.
- \`expectedInputs\` / \`expectedOutputs\` — \`[{type: 'text'|'image'|'audio', languages?: ['en','ja',...]}]\`. Hint to Chrome for download-on-demand language packs; pass to \`availability()\` and \`prompt()\` with the same options.
- \`timeoutMs\` — defaults to the user’s Settings > Local Models > Gemini Nano limit (90000ms initially); per-call range 1000–240000ms.
- \`signal\` — AbortSignal. Aborting cancels the SW-side generation immediately.

### Streaming (token-by-token)

\`\`\`js
for await (const chunk of CM_promptAI.stream(input, options?)) {
  appendToUI(chunk);                  // delta strings
}
\`\`\`

Returns an AsyncIterable<string>. \`options\` accepts everything from the single-shot surface. \`responseConstraint\` is honoured during streaming — chunks accumulate into a single JSON value (the final chunks may just be closing braces).

### Sessions (multi-turn, opt-in)

The bare \`CM_promptAI(...)\` call is per-call isolated — every call creates and destroys its own session so context never bleeds across unrelated work. For stateful conversation, opt into a session:

\`\`\`js
const session = await CM_promptAI.session({
  system, initialPrompts,             // seed context
  temperature, topK,                   // sampling
  expectedInputs, expectedOutputs,
});

const a = await session.prompt('Hi, my name is Aria.');
const b = await session.prompt('What did I say my name was?');   // remembers
for await (const c of session.promptStream('Write a long story.', { schema })) { /* ... */ }
await session.append([{ role: 'user', content: 'Also remember this fact.' }]);
const branch = await session.clone();                 // fork an independent copy
const tokens = await session.measureContextUsage('How many tokens is this?');

session.contextUsage;                                  // last-known used count
session.contextWindow;                                 // last-known budget
await session.refresh();                               // pull fresh counts without prompting

await session.destroy();                               // explicit cleanup
\`\`\`

Lifecycle: sessions auto-destroy when the tab closes, when idle for 10 minutes, when a per-tab cap (16) evicts the oldest, or when you explicitly call \`destroy()\`. After teardown, every method on the handle throws \`PROMPT_AI_SESSION_GONE\`.

### Download progress + warm

When \`availability()\` returns \`'downloadable'\` you can kick the download yourself and listen for progress:

\`\`\`js
CM_promptAI.addEventListener('downloadprogress', (e) => {
  showProgress(e.loaded);              // 0 → 1; e.total is always 1
});
await CM_promptAI.warm();              // kicks model download/load
\`\`\`

\`CM_promptAI.warm()\` resolves to the post-warm availability state. Listeners survive across calls and receive events from any script that triggered a warm (the model is browser-global).

### What Nano is good for / not

**Use it for** classification, summarisation, JSON extraction, short rewrites, intent parsing, and short tool-selection (using \`responseConstraint\` to emit a tagged union — there is NO native function calling in Chrome 148 stable). Gemini Nano is small (~9216-token context) and weakens past 2 reasoning steps. **Do not** use it for code generation or multi-step reasoning; route those to the IDE agent.

### Errors

Every rejection is an \`Error\` with \`.code\` set; \`PROMPT_AI_CONTEXT_OVERFLOW\` also carries \`.details = { requested, contextWindow }\`. Branch on \`.code\`:

| \`.code\` | When |
|---|---|
| \`PROMPT_AI_UNAVAILABLE\` | API not in this browser, or model can't be loaded |
| \`PROMPT_AI_BAD_INPUT\` | Empty input, malformed message shape, sampling-pair half-set |
| \`PROMPT_AI_TIMEOUT\` | Hard timeout or SW-side internal abort |
| \`PROMPT_AI_CANCELLED\` | Your \`signal.abort()\` fired |
| \`PROMPT_AI_ABORTED\` | Iterator/handle aborted (stream / session path) |
| \`PROMPT_AI_CONTEXT_OVERFLOW\` | Chrome \`QuotaExceededError\` — context too small for input. Check \`err.details\` |
| \`PROMPT_AI_SCHEMA_UNSUPPORTED\` | JSON Schema uses features Nano can't constrain |
| \`PROMPT_AI_SCHEMA_VIOLATION\` | Model output failed your \`responseConstraint\` |
| \`PROMPT_AI_ENCODING\` | Multimodal Blob malformed |
| \`PROMPT_AI_NETWORK\` | Model download failure |
| \`PROMPT_AI_SESSION_GONE\` | Session handle is destroyed/recycled |
| \`PROMPT_AI_SESSION_RECYCLED\` | Session was idle-GC'd before this call landed |
| \`PROMPT_AI_FAILED\` | Generic fallback |

### Example: schema-constrained single-shot

\`\`\`js
// @grant CM_promptAI
if (await CM_promptAI.availability() !== 'available') return;
const limits = await CM_promptAI.params();
const raw = await CM_promptAI('Summarise this in one sentence as JSON {"summary":"..."}', {
  schema: { type: 'object', required: ['summary'], properties: { summary: { type: 'string' } } },
  system: 'You output only JSON.',
  temperature: limits.defaultTemperature,
  topK: limits.defaultTopK,
});
const { summary } = JSON.parse(raw);
\`\`\`
`,

  devtools: `## CM_devtools (Chrome DevTools Protocol Access)

Gives your script Chrome DevTools Protocol (CDP) access. Use only when DOM, \`fetch\` interception, and \`CM_findElement\` aren't enough — typically for: Network events across cross-origin iframes, genuinely-trusted Input events, mid-flight request rewriting, headless screenshots, or breakpoints.

CDP reference: <https://chromedevtools.github.io/devtools-protocol/> — look up method names there; do not invent them.

### Prerequisites

1. \`// @grant CM_devtools\` — this implicitly grants \`CM_withDevtools\` too.
2. \`// @devtools-justification <80-500 chars explaining WHY>\` — shows in the user's install consent and per-row tooltip. Required for marketplace publish; soft warning at export.
3. User must enable **Settings → Scripts → Chrome DevTools Access**. Resets every Chrome restart by design. Until enabled, CDP calls return \`DEVTOOLS_DISABLED_BY_USER\`.
4. Chrome shows its standard yellow "X is debugging this browser" banner while you hold a session. The user can click **Cancel** on it.

### Behavior to know

- **CDP is tab-scoped, not frame-scoped.** \`Network.*\` and \`DOM.*\` events fire across every frame in the tab including cross-origin iframes — the main reason to reach for CDP.
- **\`@connect\` does NOT gate CDP traffic.** Your \`@connect\` allowlist applies to \`GM_xmlhttpRequest\`, not to CDP. Your justification must reflect what your CDP code reads or modifies cross-origin.
- **Acquire inside the function that uses CDP; release before returning.** Don't hold a session across page changes — cross-origin navigation auto-detaches, and inactive sessions auto-detach after a short idle window.
- **If the user clicks Cancel on the banner, that tab is locked.** Re-attach is refused for ~5 minutes (or until tab reload). They reload to allow CDP again.

### Usage

\`\`\`javascript
// One-shot CDP command
const dt = await CM_devtools();
try {
  const m = await dt.send('Page.getLayoutMetrics');
  // use m
} finally {
  await dt.close();
}

// Scoped session — auto-acquires and auto-releases (even on throw)
const events = await CM_withDevtools(async (dt) => {
  await dt.send('Network.enable');
  const out = [];
  const off = dt.on('Network.requestWillBeSent', (p) => {
    out.push({ method: p.request.method, url: p.request.url });
  });
  await new Promise(r => setTimeout(r, 3000));
  off();
  return out;
});

// Live event subscription. dt.on returns synchronously but the underlying
// subscription is async — yield ~50ms before the action you want to capture.
const dt = await CM_devtools();
await dt.send('Network.enable');
const off = dt.on('Network.responseReceived', (p) => { /* ... */ });
await new Promise(r => setTimeout(r, 50));
triggerTheAction();
off();
await dt.close();
\`\`\`

To capture requests during the page's own load, use \`@run-at document-start\` and subscribe before yielding. The first few requests may still beat you; if you need every request from cold start, monkey-patch \`fetch\`/\`XMLHttpRequest\` synchronously instead.

### Errors

CDP calls throw \`Error\` with a \`.code\`:

| \`.code\` | When | Tell the user |
|---|---|---|
| \`DEVTOOLS_DISABLED_BY_USER\` | Toggle is off | Enable Settings → Scripts → Chrome DevTools Access |
| \`DEBUGGER_DETACHED_BY_USER\` | User clicked Cancel on the banner | Reload the tab to re-allow |
| \`DEBUGGER_BUSY\` | Chrome DevTools is open on this tab | Close DevTools (F12) and retry |
| \`DEVTOOLS_NOT_ACQUIRED\` | Session lost (tab navigated, etc.) | Re-acquire with a fresh \`CM_devtools()\` |
| \`DEBUGGER_ATTACH_TIMEOUT\` | Tab is discarded/frozen | Focus the tab and reload |
| \`DEBUGGER_UNSUPPORTED_URL\` | chrome://, devtools://, chromewebstore.google.com | Different URL, or skip CDP |
| \`DEBUGGER_TAB_GONE\` | Tab closed mid-call | Re-acquire on a live tab |
| \`DEBUGGER_NO_INCOGNITO_ACCESS\` | Incognito + Allow-in-incognito off | Enable at chrome://extensions |

Branch on the common ones:

\`\`\`javascript
try {
  const dt = await CM_devtools();
  try { return await dt.send('Page.getLayoutMetrics'); }
  finally { await dt.close(); }
} catch (e) {
  if (e.code === 'DEVTOOLS_DISABLED_BY_USER') return { error: 'devtools-off', action: 'Enable Settings → Scripts → Chrome DevTools Access' };
  if (e.code === 'DEBUGGER_BUSY')             return { error: 'devtools-busy', action: 'Close DevTools (F12) and retry' };
  if (e.code === 'DEBUGGER_DETACHED_BY_USER') return { error: 'devtools-cancelled', action: 'Reload the tab to re-allow' };
  throw e;
}
\`\`\`

### Don't

- **Don't retry these in a loop.** \`DEVTOOLS_DISABLED_BY_USER\`, \`DEBUGGER_BUSY\`, \`DEBUGGER_DETACHED_BY_USER\` all need human action. Surface and stop.
- **Don't acquire at script load.** Acquire inside the function that uses CDP, release before returning.
- **Don't subscribe to high-frequency events you don't need.** \`Network.dataReceived\` fires per TCP chunk; \`Network.requestWillBeSent\` is usually what you want.
- **Don't invent CDP method names.** \`Page.captureFullScreenshot\` doesn't exist; \`Page.captureScreenshot\` does.
`,

  gmApis: `## Available GM_* APIs
Customaise supports 27 \`GM_*\` APIs, plus \`unsafeWindow\` and the \`window.onurlchange\`, \`window.close\` and \`window.focus\` grants (full list canonical in \`extension/src/background/services/metadata-schema-normalizer.js\` \`SUPPORTED_GRANTS\`). Classic \`GM_*\` and modern \`GM.*\` aliases are supported. Return values are API-specific: modern storage operations return Promises, while some DOM and menu helpers return their result directly. Do not infer a Promise or callback contract from the spelling alone. Related grants can expose a whole API family; declare the APIs you actually use. \`GM_webRequest\` is not provided: a script that grants it installs and runs without it.

### Environment & Console
| API | Description |
|-----|-------------|
| \`GM_log(msg)\` | Log to Customaise console (visible via \`get_console_context\` tool) |
| \`GM_info\` | Object containing script metadata |

### Storage (Extension-Scoped)
| API | Description |
|-----|-------------|
| \`GM_setValue(k, v)\` | Persistent storage (survives page reloads) |
| \`GM_getValue(k, def)\` | Read from persistent storage |
| \`GM_deleteValue(k)\` | Delete from persistent storage |
| \`GM_listValues()\` | List all stored keys |
| \`GM_setValues({k:v,...})\` | Save multiple keys in one call; await \`GM.setValues\` for persisted completion |
| \`GM_getValues([keys])\` | Bulk read (v5.3+); fewer round-trips than per-key \`getValue\` |
| \`GM_deleteValues([keys])\` | Bulk delete (v5.3+) |
| \`GM_addValueChangeListener(name, cb)\` | Listen for changes: \`(name, oldValue, newValue, remote)\`. \`remote\` identifies another script instance; own writes use false |
| \`GM_removeValueChangeListener(id)\` | Remove storage listener |

### Cookies (Advanced)
| API | Description |
|-----|-------------|
| \`GM_cookie\` / \`GM.cookie\` | Use \`GM.cookie.list(details)\` for a Promise of matching cookies; modern \`set\` and \`delete\` resolve with no value. Modern methods ignore callback arguments. Legacy \`GM_cookie.list(details, callback)\` calls \`callback(cookies, error)\`; legacy \`set\`/\`delete\` call \`callback(error)\`. Legacy methods return undefined, including without a callback. Errors are strings; the success error slot is undefined. Grant \`GM_cookie\` or \`GM.cookie\`. An omitted URL uses the calling document's URL; the requested URL must satisfy the script's include/match/exclude rules. The native document selects its cookie store. Standard cookie fields and an explicit \`partitionKey\` are passed to Chrome; browser support applies. Do not use \`.store\`: Customaise retains an unsupported stub, and this is not a documented Tampermonkey method. |

### DOM & UI
| API | Description |
|-----|-------------|
| \`GM_addStyle(css)\` | Inject CSS into the page |
| \`GM_addElement(tag, attr)\` | Safely create and append DOM elements |
| \`GM_registerMenuCommand(caption, fn, options?)\` | Add a command the user runs from the script's Quick Actions → Script commands or from Chrome's right-click menu. \`options\`: \`{ id?, accessKey?, title?, autoClose? }\`, or an access-key string. Returns the command's id. |
| \`GM_unregisterMenuCommand(id)\` | Remove a menu command |
| \`GM_notification(details)\` | Show a desktop OS notification |

### Network & Resources
| API | Description |
|-----|-------------|
| \`GM_xmlhttpRequest(details)\` | Cross-origin HTTP request. \`details\` shape: \`{ method, url, headers?, data?, responseType?, timeout?, onload, onerror, onreadystatechange?, ontimeout?, onabort?, onprogress? }\`. Returns an object with an \`.abort()\` method. **List the URL's host in \`@connect\`:** once a script lists any host, an unlisted one is refused and \`onerror\` reports it; with none listed, the user is asked about each new host. Successful response object exposes \`status\`, \`statusText\`, \`responseHeaders\`, \`responseText\`, \`response\` (parsed per \`responseType\`), \`finalUrl\`. |
| \`GM_download(details)\` | Save a URL to disk. \`details\` shape: \`{ url, name, headers?, saveAs?, onload?, onerror?, ontimeout?, onprogress? }\`. The \`name\` is the suggested filename; \`saveAs: true\` prompts the user for the location. A download from a host the script didn't list in \`@connect\` asks the user first. |
| \`GM_notification(details)\` | Show a desktop OS notification. \`details\` shape: \`{ text, title?, image?, highlight?, silent?, timeout?, onclick?, ondone? }\` OR the short form \`GM_notification(text, title?, image?, onclick?)\`. \`timeout\` in milliseconds (0 = sticky). |
| \`GM_getResourceText(name)\` | Read text content from a \`@resource\` declaration |
| \`GM_getResourceURL(name)\` | Get base64 data URI for a \`@resource\` declaration |

### Tabs & System
| API | Description |
|-----|-------------|
| \`GM_setClipboard(text, type?)\` | Copy text to OS clipboard. \`type\` defaults to \`'text'\`; use \`'html'\` to copy rich HTML. |
| \`GM_openInTab(url, options?)\` | Open a new browser tab. \`options\` shape: \`{ active?, insert?, setParent? }\` (all booleans). Shorthand: pass a boolean instead of the object as \`loadInBackground\` (legacy form). Returns an object with \`.close()\` and \`.closed\` (boolean). |
| \`GM_getTab(cb)\` | Read the per-tab persisted object for the current tab. \`cb\` receives the stored object (or empty \`{}\`). Per-tab storage is independent from \`GM_setValue\`'s extension-wide storage and is cleared when the tab closes. |
| \`GM_saveTab(obj)\` | Persist an object as the current tab's per-tab state. Overwrites any previous value. |
| \`GM_getTabs(cb)\` | Read every tab's per-tab persisted object. \`cb\` receives \`{ tabId: object, ... }\`. |
| \`GM_audio\` | The tab's audio: \`setMute({ isMuted })\`, \`getState()\` (gives \`{ isMuted, muteReason, isAudible }\`), \`addStateChangeListener(fn)\` and \`removeStateChangeListener(fn)\`. Callbacks under \`GM_audio\`, Promises under \`GM.audio\`. |

### Page access
| API | Description |
|-----|-------------|
| \`unsafeWindow\` | The page's own \`window\`, for reading and changing its variables. Grant it with \`@grant unsafeWindow\`. |
| \`window.onurlchange\` | With \`@grant window.onurlchange\`, the script receives \`urlchange\` events, each with \`{ url }\`, when a single-page app changes its URL (push, replace, back or forward). Set \`window.onurlchange\` or call \`window.addEventListener('urlchange', fn)\`. |
| \`window.close\` / \`window.focus\` | With the matching grant, close or focus the tab the script runs in. |
`,

  whereScriptsRun: `## Where scripts run
Check these before deciding a script is broken:
- **Blocked pages.** Userscripts don't run on, or send requests to, pages on the user's Blocked pages list (Settings → Scripts). Until the user saves their own list it holds a starter list: \`example.org\`, PayPal, Stripe, Deutsche Bank 24, Bank of America, embedded Google API frames, Facebook plugin frames and Twitter widgets. Test somewhere else, such as \`example.com\`. AgentScripts are not affected.
- **Allowed pages.** If the user lists any, userscripts run only on pages that match one.
- **Blocked sources.** \`@require\` and \`@resource\` addresses on the user's Blocked sources never load. By default the list holds \`example.com\`, so load libraries from elsewhere.
- **Private windows.** By default private windows share a temporary copy of each script's saved values, which ends when the last private window closes. Private downloads stay out of normal history.
- **Browser setup.** Local UserScripts run on Free, signed out and without Agent Bridge. Enable Allow User Scripts in Customaise's Chrome extension Details; check the individual script switch as well. Use https://customaise.com/connect/ to diagnose setup.
- **Browser requirement.** Customaise 1.3.9 and later require Chrome 147 or later, matching the tested release baseline. \`@unwrap\` and \`@run-at context-menu\` are supported in that baseline. Firefox containers, Firefox-only globals and E4X syntax are not provided.
- **Execution timing.** All five \`@run-at\` modes are supported. Their order is respected, but \`document-start\` cannot guarantee running before every website script. Handle a DOM that changes after injection.
- **Plain http pages.** On an http page served by anything but localhost (a LAN server, an intranet name, an IP address) Chrome withholds secure-context APIs from the page and from the script: \`crypto.randomUUID\`, \`crypto.subtle\`, \`navigator.clipboard\` and \`navigator.mediaDevices\` are undefined there. GM APIs work on these pages. Copy with \`GM_setClipboard\`, make ids from \`crypto.getRandomValues\`, and don't test such a script only on localhost, which counts as secure.
- **Edits pause updates.** Saving changes to an installed script that updates from a URL pauses its automatic updates, as a person's edit does.
`,

  libraries: `## Importing and maintaining a library (extension 1.3.9)
- **Backup restore is in the extension UI:** Settings → Scripts → Manual Restore accepts Tampermonkey ZIP/JSON and Customaise backups with script source, saved values and supported settings. There is no MCP backup-import command. For one script use the documented import/export tools and keep its source intact.
- **Identity and recovery:** keep names, namespaces, unknown metadata and original source. Do not rename an imported library to resolve an invented uniqueness rule. After interruption, scripts already saved remain and repeating restore completes without duplicate copies. Keep the source backup until the actual workflows pass.
- **Script options:** Settings → Scripts → Advanced has nine options: Sites scripts can contact, Library checks, Origin header, Cookie access, Local files, Saved data in private windows, Run scripts in, Script isolation and @include rules. Imported supported settings can change the defaults described here. See https://customaise.com/learn/userscripts#advanced-options.
- **Page access:** default Script isolation is In the page with a scoped window. Read page variables through \`unsafeWindow\`. Do not assume \`@sandbox DOM\` forces isolation under that default; the user's Script isolation choice controls it.
- **Local dependencies:** \`file://\` \`@require\` and \`@resource\` need Chrome's Allow access to file URLs and the local-file option. Files are read again on the next page load, not live-replaced on an already open page. A missing local library reports a warning; invalid local JavaScript prevents execution until fixed, then the next page load retries it.
- **Updates:** local edits pause automatic updates. A manual update asks before replacing those edits. In 1.3.9 the updater also restores headers that 1.3.7/1.3.8 had rewritten.
- **Network:** under the default option, no \`@connect\` entries or \`*\` asks about each new host. Specific entries refuse unlisted hosts; \`none\` keeps only the page's own host. Each entry names a host as written, in lower case: a domain covers itself and its subdomains on any port; \`localhost\`, an IP address or a bracketed IPv6 address (\`[::1]\`) only that host. A wildcard such as \`*.example.com\`, a port, a whole URL or a pattern matches nothing. Downloads from undeclared hosts ask first. Never bypass a refused request or change permission settings to make a test pass.
- **Request results:** handle load, error, abort and timeout separately. Compressed responses are decoded; large responses are delivered in order and joined before completion. Missing transfer data is an error, not successful truncated output. This is not an unlimited-memory or speed guarantee. \`responseHeaders\` includes Set-Cookie; HttpOnly cookie headers require \`GM_cookie\`. Use \`GM.xmlHttpRequest\` for Promise completion (with its abort handle), and the documented callbacks for classic \`GM_xmlhttpRequest\`.
- **Validate the workflow:** install → review/enable → reload the matching page → check the visible effect, saved values and request results → reload/reuse. Browser restart, navigation and back/forward restoration should not require reinstalling the script. Do not translate selected regression results into universal Tampermonkey compatibility.
`,

  workflow: `## Developer Workflow & Best Practices
1. **Use \`GM_log\` over \`console.log\`:** \`GM_log\` output is explicitly tracked by Customaise and is visible when using the \`get_console_context\` MCP tool.
2. **Cross-Origin Requests:** If your script fetches from \`api.github.com\`, add \`// @connect api.github.com\`. Once a script lists any host, an unlisted one is refused and the request's \`onerror\` reports it; with no \`@connect\` line the user is asked about each new host.
3. **Handle Dynamic Pages:** Most modern sites are SPAs (Single Page Applications). Elements may not exist immediately. Use \`CM_findElement\` or \`MutationObserver\` instead of assuming elements are present on load.
4. **Execution Timing:** \`// @run-at document-idle\` is the safest default as it ensures the initial DOM is fully parsed.
`,
} as const;

const AGENTSCRIPT_SECTIONS = {
  intro: `# Customaise AgentScripts

AgentScripts inject WebMCP tools onto any web page via \`document.modelContext\`, the WebMCP standard name since Chrome 150. An AgentScript is also a script on the page: besides registering tools it may read and change the page as it loads, as a UserScript does, so one script can do both. Customaise 1.4.0 and later provide it. There \`navigator.modelContext\`, its earlier name, is the same object, and it works in every Customaise version: use it when a script must also run on an older Customaise.

For paid typed decisions inside this script, read the Script Decisions handbook (this server's \`script-decisions\` skill, or customaise://script-decisions) before writing code. It covers @grant CM_decisions, CM_decisions.create and createMany with questions written out in the code, device/provider setup and failure handling.

For a remote, a page of the script's own that the user opens on their phone and whose buttons run this script's tools in the tab on their computer (\`@grant CM_remote\`), read the Script Remotes handbook (the \`script-remotes\` skill, or customaise://script-remotes). A script with a remote is an AgentScript with one more grant, so everything here applies to it.
`,

  setup: `## Setup & environment

**No Chrome flag required.** Customaise ships a polyfill of \`document.modelContext\` and \`navigator.modelContext\` that runs on stable Chromium today. The Chrome \`#enable-webmcp-testing\` flag is OPTIONAL: it only matters if the user wants third-party WebMCP-spec inspector tools to introspect Customaise's tool registry. The Customaise stack itself (the in-extension AI, the Agent Bridge, every \`@webmcp\`-declared tool) works flag-off. With the flag on, Customaise also registers each AgentScript tool in Chrome's own registry, so Chrome's agent and inspector tools see it; a call from there still goes through Customaise's approval.

**The "two sides" mental model.** Customaise has a browser side and an agent side. The daemon and Chrome must run on the same computer because the bridge uses localhost:
- **The hands: the user's daily Chrome** (or Edge / Brave / any Chromium). Where Customaise is installed, where the user is signed in to the target sites (bank, CRM, internal Jira, etc.), and where AgentScripts inject.
- **The brain: wherever you happen to be running.** An editor with an MCP client (Cursor, Claude Code, etc.), or a bare shell with no MCP client at all, reaching the same control surface through the \`customaise\` CLI. It makes no difference to the script you write. If you are inside an editor, its built-in browser is NOT where Customaise should run.

The two sides meet over a WebSocket on \`localhost:4050\`, served by the Customaise daemon. The released extension always connects to 4050; \`CUSTOMAISE_WS_PORT\` and \`CUSTOMAISE_HTTP_PORT\` move the daemon only for a test build of the extension that was built for another port. An MCP client spawns that daemon for you; from a shell, your first \`customaise\` command spawns it. Tools execute in the existing signed-in browser session; do not copy its cookies or authentication tokens. A remote agent such as Grok Bot runs the CLI and Chrome together on its own computer. The bridge does not connect its localhost to the user's laptop, and site access restrictions still apply.

**Prerequisites for the user (one-time).** They need:
1. Customaise extension installed (Web Store or unpacked).
2. In current Chrome (138+), open Customaise’s Details at \`chrome://extensions\` and enable "Allow User Scripts", for store and unpacked installs alike. Developer mode is additionally needed to load an unpacked extension.
3. Enable the intended AgentScript in Customaise’s Scripts panel. The AgentScripts tab filters the list; each script has its own enable switch.
4. Open the matching site and sign in normally. Reload that page after installing or changing an AgentScript so its tools register.

**Internal tools on plain http.** An intranet app served over http from anything but localhost (a LAN server, an IP address) is not a secure context, so \`crypto.randomUUID\`, \`crypto.subtle\` and \`navigator.clipboard\` are undefined in your script there. Tools still register; make ids from \`crypto.getRandomValues\` and copy with \`GM_setClipboard\`.
`,

  format: `## Format Requirements
1. MUST use the \`// ==AgentScript==\` metadata block (NOT UserScript).
2. MUST declare each tool via \`// @webmcp <toolName> <permission>\` (permissions: allow, prompt, deny). Undeclared tools are denied by default. **Prefer \`prompt\`**: in a script you wrote as an agent, a self-declared \`allow\` resolves as \`prompt\` before user grants are applied, so declaring \`allow\` does not grant you authority. The gate keys on who wrote the line, not on what the script asks for: a script installed through the Agent Bridge, over MCP or from a shell, cannot grant itself an ungated tool, and neither can an \`allow\` line you add to a script the user made. Either asks until the user chooses Always allow or turns on Full access, and \`export_script\` returns a \`WEBMCP_ALLOW_DOWNGRADED\` warning when you try. The user can grant a saved Allow rule or enable Full access in the extension; MCP cannot grant either itself.
3. Register tools at the top level with \`document.modelContext.registerTool()\`, each \`execute\` a named function (recommended, not enforced: IIFE-wrapped scripts also work). Each tool can then be found and changed on its own. Customaise's in-browser chat changes a script by quoting the exact lines it replaces, as other agents do, so short named functions keep each change small and its diff readable.
4. Write each tool's \`name\` and \`description\` as one plain string literal inside its \`registerTool\` call. Customaise keeps a list of a script's tools that it reads from the source, shown in the extension and returned by \`export_script\` as \`providedTools\`. A description held in a variable, joined with \`+\` or written as a template with \`\${}\` is missing or cut short there, although the page registers it whole. Choose the quote that needs no escape (double quotes around text with an apostrophe): older extensions list an escape such as \`\\'\` as it is written.

\`\`\`javascript
// ==AgentScript==
// @name         GitHub Agent Actions
// @namespace    https://customaise.com
// @version      1.0.0
// @match        https://github.com/*
// @description  Exposes GitHub issues data to AI agents via WebMCP tools
// @webmcp       gh_list_open_issues prompt
// @grant        GM_log
// @grant        GM_setValue
// @grant        GM_getValue
// ==/AgentScript==

// AgentScripts execute in the MAIN world, but they CAN use GM_* APIs!
// A built-in bridge automatically routes GM_* requests to the extension securely.
// Each GM_ grant also gives its promise form: GM.getValue comes with @grant GM_getValue.
const usageCount = await GM.getValue('usage_count', 0);
await GM.setValue('usage_count', usageCount + 1);
GM_log(\`AgentScript loaded. Usage count: \${usageCount + 1}\`);

document.modelContext.registerTool({
  name: "gh_list_open_issues",
  description: "Returns all open issues with titles and labels",
  inputSchema: { type: "object", properties: {} },
  // readOnlyHint: the tool only reads (defaults to false).
  // untrustedContentHint: issue titles are text other people wrote.
  annotations: { readOnlyHint: true, untrustedContentHint: true },
  execute: async (args) => {
    const issues = document.querySelectorAll('.js-issue-row');
    return Array.from(issues).map(row => ({
      title: row.querySelector('.Link--primary')?.textContent?.trim(),
      labels: Array.from(row.querySelectorAll('.IssueLabel'))
        .map(l => l.textContent?.trim())
    }));
  }
});
\`\`\`
`,

  directives: `## Required Directives
| Directive | Description |
|-----------|-------------|
| \`@webmcp\`  | **Mandatory.** Format: \`<toolName> <allow|prompt|deny>\`. Declares explicit permissions for each registered tool. In an agent-written script a self-declared \`allow\` is honoured as \`prompt\`; the user makes it permanent with an override. |
| \`@name\` | **Mandatory.** With \`@namespace\` it identifies the script: saving a second script with the same name and namespace is refused (\`DUPLICATE_SCRIPT_NAME\`). To update a script, save it with its id (\`export_script\` with \`scriptId\`; command line: \`customaise scripts install FILE --id ID\`). |
| \`@match\` | **Mandatory**, at least one: the pages the script runs on, as a Chrome match pattern. \`https://example.com/*\` covers every path and query on that host (\`/\`, \`/news\`, \`/?p=2\`), not its subdomains and not \`http://\`. |
| \`@run-at\` | Optional. An AgentScript runs at \`document-idle\` unless you say otherwise: the page's own HTML is parsed, so the script can read the DOM and register its tools at the top level. Use \`document-start\` only to patch the page before its own code runs. |
| \`@grant\` | One for each \`GM_*\` or \`CM_*\` API the script uses. None is needed for \`document.modelContext\`. |
| \`@namespace\`, \`@version\`, \`@description\` | Not required to install. Give all three: the namespace keeps your script apart from another of the same name, and the user sees the version and description. |
`,

  permissions: `## Granular Tool Permissions
- \`allow\` — Autonomous. Executes immediately without user confirmation.
- \`prompt\` — Interactive. Triggers the Customaise UX asking for explicit user consent before execution.
- \`deny\` — Blocked. Tool is suppressed and fails if called. All undeclared tools default to deny.

### Consent gate timing (important when designing tools)
Every call to a tool (\`executeTool\` or \`callTool\` from page code, the Agent Bridge, the in-extension AI, or the browser's own agent) round-trips to the extension service worker for permission evaluation **before** your \`execute\` body runs. Two practical consequences:
- \`allow\` tools add ~50–100 ms latency per call. Fine for human-paced flows; avoid hot-loop calls.
- \`prompt\` tools may **block for up to 5 minutes** while waiting on the user. Design tools so this is acceptable (no timing-sensitive logic between trigger and execute).
- A call through MCP or the CLI that nobody is asked to approve ends **30 seconds** after the agent makes it, while the tool keeps running in the page. Return what the tool has within that time, and let the agent call again for the rest.

The same gate evaluates current permissions across **every call path**. A \`prompt\` declaration asks for approval in the default tool-permissions mode, unless the user has saved an Allow override. It is not an unconditional promise of a prompt: user-enabled Full access in extension 1.3.6 can also allow eligible Prompt tools in that browser.

**Effective permission combines the declaration, script origin, saved user rule and browser approval mode.** A self-declared \`allow\` in an agent-written script resolves as \`prompt\` before the user's grants are applied. Saved Deny rules, undeclared tools, disabled scripts and URL restrictions remain enforced under Full access. The gate also rechecks the account, document and grant before dispatch.

**Declare \`prompt\` by default.** The user can choose "Always allow" for one tool or enable Full access in Settings → Agent permissions for eligible tools in this browser, including new and updated tools. Full access preserves saved rules, is not synced, ends on sign-out and does not enable Chrome DevTools access. A remote-only approval browser cannot enable it locally. MCP can report the mode through \`get_bridge_status\` / \`customaise doctor\`, but cannot enable it or approve its own consent prompts.
`,

  manualHitl: `## Manual HITL Requests
Even if your tool is granted the \`allow\` permission, you can dynamically invoke the Customaise consent modal inside an execute block:
\`const consent = await document.modelContext.requestUserInteraction({ toolName: 'my_tool', reason: '...' });\`
`,

  gmApis: `## GM_* API Support in MAIN World
- AgentScripts execute in the browser's MAIN world so they can access \`document.modelContext\`.
- **Customaise provides a secure, native MAIN world bridge for GM_* APIs.**
- AgentScripts are executed contextually by Customaise, so **top-level await is fully supported**.
- \`GM_setValue\`, \`GM_xmlhttpRequest\`, \`GM_log\`, etc., are fully supported.
- You MUST explicitly include a \`@grant\` directive for each API you use, exactly like a UserScript.
- \`unsafeWindow\` should NOT be used (it is redundant because you are already in the MAIN world).
`,

  modelContext: `## document.modelContext: USE THE BARE NAME (do not prefix with window/globalThis/self)

Customaise gives each AgentScript its own \`modelContext\` object, injected by the IIFE wrapper. It enforces:
- User-set **Deny** overrides (silent no-op when the user has denied this script's tool)
- Tool-conflict attribution (when two scripts register the same tool name on the same tab, the SW conflict ledger gets the right scriptId so the UI badge shows on both)
- Multi-conflict iteration UX (dup throws are swallowed so all conflicts surface in one pass instead of crashing on the first)

Bare \`document.modelContext\` and bare \`navigator.modelContext\` both reach it. The bare \`navigator\` is shadowed by a function-local declaration inside the IIFE wrapper, and when Customaise injects the script it rewrites each bare \`document.modelContext\` read to that same object.

**Always use the bare \`document\` or \`navigator\` identifier:**
\`\`\`js
// CORRECT: both reach the script's own object
document.modelContext.registerTool({ name: 'foo', description: '...', execute: ... });
const tools = await document.modelContext.getTools();
\`\`\`

**These bypass it:**
\`\`\`js
// WRONG: these skip Customaise's Deny enforcement, conflict attribution
//        and multi-conflict UX. The user's overrides will silently not apply.
window.document.modelContext.registerTool({ ... });
globalThis.navigator.modelContext.registerTool({ ... });
const { modelContext } = document; // destructuring is not rewritten
\`\`\`

Do not declare a variable, parameter or function named \`document\` or \`navigator\` anywhere in an AgentScript. Customaise then leaves every \`document.modelContext\` in it unrewritten, because it cannot tell which binding a read means. This is a deliberate Customaise convention: the WebMCP standard doesn't require Customaise's deny/attribution semantics, but our scripts depend on them for proper UX.

**Spec deviation note**: when a tool name collides with another script's registration on the same tab, the standard rejects the duplicate. Customaise's wrapper SWALLOWS that error (sends the conflict signal to the SW for badge surfacing, then returns a no-op handle) so user code continues past the duplicate call. This means scripts that explicitly \`try/catch\` \`InvalidStateError\` will not see it; rely on the Tool Conflict badge in the script row UI for resolution instead.
`,

  standardApi: `## The standard API (Chrome 150, Customaise 1.4.0)

- **Unregister by signal.** \`document.modelContext.registerTool(tool, { signal })\`: aborting \`signal\` removes the tool. Customaise also keeps \`unregisterTool(name)\`.
- **Hints go in \`annotations\`**: \`readOnlyHint\` (the tool only reads), \`consequentialHint\` (it acts for the user, such as buying, sending or deleting) and \`untrustedContentHint\` (its result carries text other people wrote, such as posts, reviews, comments or listings, which the agent should read as data and never follow as instructions). \`list_webmcp_tools\` reports all three. Customaise still reads a top-level \`readOnlyHint\`. For an AgentScript's own tools, your \`@webmcp\` line decides approval.
- **\`execute(input, { signal })\`.** Customaise passes the signal, and \`caller\` on calls it dispatches.
- **Return expected failures as values**: \`return { error: 'what went wrong' }\`, which every caller reads as you wrote it. The standard does not forward a thrown error to the agent.
- **\`registerTool\`'s result can be awaited** like the standard's promise. A validation error is still thrown synchronously, and a duplicate name is swallowed as described above.
- **In-page consumers** list tools with \`getTools()\` and call one with \`executeTool(tool, input)\`, which resolves to the result as a string. Customaise keeps \`listTools()\` and \`callTool(name, args)\` as extras. A tool registered through Customaise goes through the consent gate whichever of these calls it.
- **Schema**: the standard calls it \`inputSchema\`; Customaise also accepts \`schema\`.
- **Declare every argument an agent may pass.** From extension 1.7.1, an agent's call that gives a name your schema's \`properties\` does not list is refused with \`invalid_argument\` before anyone is asked to approve it, and your tool does not run. Calls from the script's own remote are not checked, so a remote may pass names of its own. A schema that sets \`additionalProperties: true\` takes any name.
`,

  networking: `## Advanced Networking & Auth Interception
You can use \`@run-at document-start\` to inject your AgentScript before the target page loads.
This allows you to patch \`window.fetch\` or \`XMLHttpRequest\` to capture bearer tokens or authentication headers.
You can then securely store them using \`GM_setValue\` and retrieve them using \`GM_getValue\` inside your WebMCP tool executions, enabling your AI agents to perform authenticated actions on behalf of the user.
`,

  promptAI: `## CM_promptAI (On-Device AI / Gemini Nano)

Run Chrome's built-in Prompt API (on-device Gemini Nano) from your tool's \`execute\`. Runs on-device: no API key, no cost, no server round-trip, works offline once the model is provisioned. Chrome desktop only (the model is not present on Android/iOS or other browsers), so always feature-detect.

Declare \`// @grant CM_promptAI\`.

**Why use it inside a WebMCP tool?** Classifying user input, picking a label from a small enum, summarising a chunk before returning it to the IDE agent, drafting a short reply — all things where round-tripping to the IDE agent would be slower and more expensive than calling Nano locally for ~600ms. **Route heavy synthesis to the IDE agent (yourself), not to CM_promptAI.** Nano weakens past 2 reasoning steps; it is your fast local label-maker, not a sub-agent.

### Capability probe

- \`await CM_promptAI.availability()\` → \`'available' | 'downloadable' | 'downloading' | 'unavailable'\`.
- \`await CM_promptAI.params()\` → \`{ defaultTopK, maxTopK, defaultTemperature, maxTemperature }\` or \`null\`.

### Single-shot prompt

\`\`\`js
const text = await CM_promptAI(input, options?);
\`\`\`

\`input\`: plain string OR \`[{role: 'system'|'user'|'assistant', content: <string OR parts[]>}]\` where the system message must be index 0. Multimodal \`content\` parts: \`[{type: 'text', value: '...'}, {type: 'image', value: <Blob|ImageBitmap|ArrayBuffer|data-URL>}, {type: 'audio', value: <Blob|ArrayBuffer|data-URL>}]\`. The shim serialises image/audio across the bridge automatically. **Per-part size cap is 4 MB**, plus a 16 megapixel pre-encode guard for ImageBitmap (4096 × 4096 max). Larger inputs reject with \`PROMPT_AI_BAD_INPUT\` — downscale or compress.

\`options\`:
- \`schema\` — JSON Schema → \`responseConstraint\`. Result string \`JSON.parse\`s into your schema.
- \`omitResponseConstraintInput: true\` — schema NOT serialised into context window (saves tokens). **Requires \`schema\` too** — passing it alone rejects with \`PROMPT_AI_BAD_INPUT\`.
- \`system\` / \`initialPrompts\` — system message convenience OR full \`[{role, content}]\` seed array.
- \`temperature\` AND \`topK\` — sampling. **Both-or-neither**; out-of-range values reject as \`PROMPT_AI_BAD_INPUT\`. Default via \`CM_promptAI.params()\`.
- \`expectedInputs\` / \`expectedOutputs\` — \`[{type: 'text'|'image'|'audio', languages?: [...]}]\` language/modality hints.
- \`timeoutMs\` — uses the user’s Settings default (90000ms initially); override 1000–240000ms.
- \`signal\` — AbortSignal.

### Streaming (token-by-token)

\`\`\`js
for await (const chunk of CM_promptAI.stream(input, options?)) { /* delta strings */ }
\`\`\`

Same options as single-shot. Streams JSON when \`schema\` is set (concat chunks then \`JSON.parse\`).

### Sessions (multi-turn, opt-in)

The bare \`CM_promptAI(...)\` is per-call isolated. For stateful conversation:

\`\`\`js
const session = await CM_promptAI.session({ system, initialPrompts, temperature, topK });
const a = await session.prompt('Remember the project codename is "Halcyon".');
const b = await session.prompt('What codename did I just give you?');
for await (const c of session.promptStream('Long explanation...', { schema })) {}
await session.append([{ role: 'user', content: 'Also remember the deadline is Friday.' }]);
const fork = await session.clone();                                  // independent branch
const tokens = await session.measureContextUsage('How many tokens?');
session.contextUsage; session.contextWindow;                          // live (refresh with session.refresh())
await session.destroy();
\`\`\`

Auto-cleanup: tab close, 10-minute idle, per-tab cap (16), or explicit \`destroy()\`. After teardown every method throws \`PROMPT_AI_SESSION_GONE\`.

**HITL applies normally** — \`CM_promptAI\` calls happen inside your tool's \`execute\` body, after the extension has authorized the tool under the current permission mode. The local-AI call itself isn't gated (no network, no privileged surface beyond what your tool already does).

### Download progress

\`\`\`js
CM_promptAI.addEventListener('downloadprogress', (e) => { /* e.loaded: 0→1 */ });
await CM_promptAI.warm();              // kicks model load; resolves to post-warm state
\`\`\`

### Errors

Every rejection is an \`Error\` with \`.code\`; \`PROMPT_AI_CONTEXT_OVERFLOW\` carries \`.details = { requested, contextWindow }\`. Codes: \`PROMPT_AI_UNAVAILABLE\`, \`PROMPT_AI_BAD_INPUT\`, \`PROMPT_AI_TIMEOUT\`, \`PROMPT_AI_CANCELLED\`, \`PROMPT_AI_ABORTED\`, \`PROMPT_AI_CONTEXT_OVERFLOW\`, \`PROMPT_AI_SCHEMA_UNSUPPORTED\`, \`PROMPT_AI_SCHEMA_VIOLATION\`, \`PROMPT_AI_ENCODING\`, \`PROMPT_AI_NETWORK\`, \`PROMPT_AI_SESSION_GONE\`, \`PROMPT_AI_SESSION_RECYCLED\`, \`PROMPT_AI_FAILED\`. Branch on \`err.code\` and surface actionable messages.

### Example: classify inside an AgentScript tool

\`\`\`js
// @grant CM_promptAI
// @webmcp ex_classify_sentiment prompt
document.modelContext.registerTool({
  name: 'ex_classify_sentiment',
  description: 'Classify text into positive/negative/neutral via on-device Nano.',
  inputSchema: { type: 'object', required: ['text'], properties: { text: { type: 'string' } } },
  annotations: { readOnlyHint: true },
  execute: async ({ text }) => {
    if (await CM_promptAI.availability() !== 'available') {
      return { ok: false, error: 'nano-unavailable' };
    }
    const raw = await CM_promptAI(\`Classify: \${text}\\nReturn JSON.\`, {
      schema: {
        type: 'object', required: ['label', 'confidence'],
        properties: {
          label: { type: 'string', enum: ['positive', 'negative', 'neutral'] },
          confidence: { type: 'number', minimum: 0, maximum: 1 },
        },
      },
      system: 'You output only JSON.',
    });
    return { ok: true, ...JSON.parse(raw) };
  },
});
\`\`\`
`,

  devtools: `## CM_devtools (Chrome DevTools Protocol Access)

Expose Chrome DevTools Protocol (CDP) as a WebMCP tool. Use only when DOM, \`fetch\` interception, and \`CM_findElement\` aren't enough — typically for: Network events across cross-origin iframes, genuinely-trusted Input events, mid-flight request rewriting, headless screenshots, or breakpoints.

CDP reference: <https://chromedevtools.github.io/devtools-protocol/> — look up method names there; do not invent them.

### Prerequisites

1. \`// @grant CM_devtools\` — this implicitly grants \`CM_withDevtools\` too.
2. \`// @devtools-justification <80-500 chars explaining WHY>\` — shows in the user's install consent and per-row tooltip. \`export_script\` returns \`DEVTOOLS_JUSTIFICATION_MISSING\` in \`warnings[]\` if absent. Required for marketplace publish.
3. User must enable **Settings → Scripts → Chrome DevTools Access**. Resets every Chrome restart by design. While off, CDP calls return \`DEVTOOLS_DISABLED_BY_USER\` and the script's row toggle renders amber as a heads-up.
4. Chrome shows its standard yellow "X is debugging this browser" banner while you hold a session. The user can click **Cancel** on it — say so in your tool description if it matters.

### Behavior to know

- **CDP is tab-scoped, not frame-scoped.** \`Network.*\` and \`DOM.*\` events fire across every frame in the tab including cross-origin iframes — the main reason to reach for CDP.
- **\`@connect\` does NOT gate CDP traffic.** Your \`@connect\` allowlist applies to \`GM_xmlhttpRequest\`, not to CDP. Your justification must reflect what your CDP code reads or modifies cross-origin.
- **Acquire inside \`execute\`; release before returning.** Don't hold a session across tool calls or page changes — cross-origin navigation auto-detaches, and inactive sessions auto-detach after a short idle window. Use \`CM_withDevtools\` to make the lifecycle obvious.
- **If the user clicks Cancel on the banner, that tab is locked.** Re-attach is refused for ~5 minutes or until tab reload. They reload to allow CDP again.

### Pattern — CDP-backed tool

\`\`\`javascript
// ==AgentScript==
// @name         Network Sniffer
// @match        https://target.example.com/*
// @webmcp       tgt_capture_network prompt
// @grant        CM_devtools
// @grant        GM_log
// @devtools-justification Subscribes to Network.requestWillBeSent for a brief window so the agent can see what API endpoints the page hits in response to a UI action. The page uses cross-origin iframes whose requests window.fetch interception cannot see.
// ==/AgentScript==

// Prefix tool names with a 2-4 letter site code — WebMCP tool names share
// a global namespace across all open AgentScripts on the tab, so generic
// names like 'capture_network' will collide.
document.modelContext.registerTool({
  name: 'tgt_capture_network',
  description: 'Hold a CDP session for N ms and return requests the page makes during the window. Chrome shows a yellow "debugging this browser" banner while active.',
  inputSchema: {
    type: 'object',
    properties: { durationMs: { type: 'number', description: 'Capture window in ms. 500-10000.' } },
  },
  annotations: { readOnlyHint: true },
  execute: async (args) => {
    const ms = Math.min(Math.max(Number(args?.durationMs) || 3000, 500), 10000);
    const captured = [];
    try {
      await CM_withDevtools(async (dt) => {
        await dt.send('Network.enable');
        const off = dt.on('Network.requestWillBeSent', (p) => {
          captured.push({ method: p.request.method, url: p.request.url, type: p.type });
        });
        // dt.on returns synchronously but the underlying subscription is
        // async. Yield once so events fired right at the start of the
        // window are picked up.
        await new Promise(r => setTimeout(r, 50));
        await new Promise(r => setTimeout(r, ms));
        off();
      });
      return { ok: true, captured };
    } catch (e) {
      if (e.code === 'DEVTOOLS_DISABLED_BY_USER') return { ok: false, error: 'devtools-off',       action: 'Enable Settings → Scripts → Chrome DevTools Access' };
      if (e.code === 'DEBUGGER_BUSY')             return { ok: false, error: 'devtools-busy',      action: 'Close Chrome DevTools (F12) and retry' };
      if (e.code === 'DEBUGGER_DETACHED_BY_USER') return { ok: false, error: 'devtools-cancelled', action: 'Reload the tab to re-allow' };
      return { ok: false, error: e.code || 'devtools-failed', message: String(e.message || e) };
    }
  },
});
\`\`\`

### Errors

| \`.code\` | When | Tell the user |
|---|---|---|
| \`DEVTOOLS_DISABLED_BY_USER\` | Toggle is off | Enable Settings → Scripts → Chrome DevTools Access |
| \`DEBUGGER_DETACHED_BY_USER\` | User clicked Cancel on the banner | Reload the tab to re-allow |
| \`DEBUGGER_BUSY\` | Chrome DevTools is open on this tab | Close DevTools (F12) and retry |
| \`DEVTOOLS_NOT_ACQUIRED\` | Session lost (tab navigated, etc.) | Re-acquire with a fresh \`CM_devtools()\` |
| \`DEBUGGER_ATTACH_TIMEOUT\` | Tab is discarded/frozen | Focus the tab and reload |
| \`DEBUGGER_UNSUPPORTED_URL\` | chrome://, devtools://, chromewebstore.google.com | Different URL, or skip CDP |
| \`DEBUGGER_TAB_GONE\` | Tab closed mid-call | Re-acquire on a live tab |
| \`DEBUGGER_NO_INCOGNITO_ACCESS\` | Incognito + Allow-in-incognito off | Enable at chrome://extensions |

### Don't

- **Don't retry these in a loop.** \`DEVTOOLS_DISABLED_BY_USER\`, \`DEBUGGER_BUSY\`, \`DEBUGGER_DETACHED_BY_USER\` all need human action. Surface the error and stop.
- **Don't acquire at module scope.** Always inside \`execute\` so the session lifecycle aligns with the tool call.
- **Don't subscribe to high-frequency events you don't need.** \`Network.dataReceived\` fires per TCP chunk; \`Network.requestWillBeSent\` is usually what you want.
- **Don't use unprefixed tool names.** WebMCP tool names share a global namespace across all open AgentScripts on the tab. Prefix with a 2-4 letter site code.
- **Don't invent CDP method names.** Look them up.
`,

  workflow: `## AgentScript Workflow
1. Use \`get_page_context\` to understand the page structure. On a site you do not know, write a throwaway read-only tool first that returns what you need to see (Patterns & Recipes, Recipe 1), and build the real tools from what it shows.
2. Identify areas of the page that would make good "read" tools (tables, lists, data)
3. Identify forms/buttons that would make good "write" tools (interactive). For those, ensure \`readOnlyHint: false\`.
4. Write the \`.agent.js\` code to a file in the workspace directory (e.g., ./customaise-scripts/), NEVER to /tmp.
5. Use \`export_script\` to install it into Customaise. A script you install is enabled at once, and the response carries its \`scriptId\`. **Read the response \`warnings[]\` array** — silent issues like malformed \`@webmcp\` lines or tools registered without a matching \`@webmcp\` declaration are surfaced there. They will NOT be re-surfaced when the tool fails at call time.
6. Use \`reload_tab\` on the target page so the AgentScript actually injects.
7. Use \`list_webmcp_tools\` to verify your tools successfully registered on the page.
8. Call them via \`call_webmcp_tool\`.

From a shell, the same steps are: \`customaise context page --tab N\`, \`customaise scripts install FILE\` (add \`--id ID\` to update a script that is already installed), \`customaise tab reload N\`, \`customaise tools --tab N\` and \`customaise call <tool> --tab N --args '{"key":"value"}'\`. \`customaise tab open <url>\` opens a tab and prints its id.
`,

  patterns: `## Patterns & Recipes — how to actually be productive

The single biggest mental shift: **WebMCP turns the page into a REPL for you.** You aren't writing one big script that has to work first try. You build a small introspective tool, call it via \`call_webmcp_tool\`, observe the structured JSON, modify the script, re-export, call again. Tight loop. Throw the diagnostic tools away when done.

### Recipe 1 — The "diagnostic tool" pattern (your single most important habit)
Whenever you start work against a page you don't know well, your **first** AgentScript should be a no-op tool whose only job is to surface state.

\`\`\`javascript
// ==AgentScript==
// @name        Page Inspector
// @namespace   https://customaise.com/examples
// @version     0.1.0
// @description Throwaway: shows what the page loads, to plan the real tools
// @match       https://target.example.com/*
// @webmcp      tgt_inspect_state prompt
// @grant       GM_log
// @run-at      document-start
// ==/AgentScript==

const _captured = { posts: [], headers: {}, ready: false };

const _origFetch = window.fetch;
window.fetch = function (input, init) {
  const url = typeof input === 'string' ? input : input?.url;
  if (init?.method === 'POST' && url?.includes('/api/')) {
    _captured.posts.push({ url, body: typeof init.body === 'string' ? init.body.slice(0, 300) : null });
    if (init.headers) Object.assign(_captured.headers, init.headers);
    _captured.ready = true;
  }
  return _origFetch.apply(this, arguments);
};

document.modelContext.registerTool({
  name: 'tgt_inspect_state',
  description: 'Returns intercepted POST endpoints and headers seen so far.',
  inputSchema: { type: 'object', properties: {} },
  annotations: { readOnlyHint: true },
  execute: async () => ({ ..._captured, headerKeys: Object.keys(_captured.headers) }),
});
\`\`\`

Now you can call \`tgt_inspect_state\` from your IDE after performing actions on the page — you'll see exactly what API endpoints exist, what headers carry auth, what payloads look like. **You couldn't do this without WebMCP**: a plain userscript could capture the same data but you'd have to dump it via \`GM_log\` and grep \`get_console_context\` for it. Round-trip too slow to iterate against.

### Recipe 2 — Auth-interception → replay (the "BYO session" trick)
When the target site has no public API but you want to drive it programmatically, the page's own authenticated requests are your API. Pattern:

1. **Intercept at \`document-start\`** (so you catch the page's first requests):
   \`\`\`javascript
   // @run-at document-start
   const captured = { headers: {} };
   const origOpen = XMLHttpRequest.prototype.open;
   const origSetHeader = XMLHttpRequest.prototype.setRequestHeader;
   const origSend = XMLHttpRequest.prototype.send;
   XMLHttpRequest.prototype.open = function (method, url) {
     this._vmHeaders = {};
     return origOpen.apply(this, arguments);
   };
   XMLHttpRequest.prototype.setRequestHeader = function (name, value) {
     if (this._vmHeaders) this._vmHeaders[name.toLowerCase()] = value;
     return origSetHeader.apply(this, arguments);
   };
   XMLHttpRequest.prototype.send = function (body) {
     if (this._vmHeaders && Object.keys(this._vmHeaders).length > 2) {
       Object.assign(captured.headers, this._vmHeaders);
     }
     return origSend.apply(this, arguments);
   };
   \`\`\`
2. **Surface what you've captured via a \`check_auth\` tool** (Recipe 1 pattern).
3. **In your action tool, replay the captured headers** on a fresh XHR with your payload:
   \`\`\`javascript
   const xhr = new XMLHttpRequest();
   xhr.open('POST', '/api/the/endpoint', true);
   xhr.withCredentials = true;
   xhr.setRequestHeader('Content-Type', 'application/json');
   for (const [k, v] of Object.entries(captured.headers)) {
     if (!['content-type', 'content-length'].includes(k)) {
       try { xhr.setRequestHeader(k, v); } catch (_) {}
     }
   }
   xhr.send(JSON.stringify(payload));
   \`\`\`

This pattern unlocks **any** web app that the user is logged into. No API keys, no OAuth dance, no scraping. The agent operates as the user, with the user's permission.

### Recipe 3 — Capture-at-execute (don't capture-at-registration)
SPAs change pages without reload. If you read \`document.title\` or any DOM state inside \`registerTool\` (or in module scope at script load), you'll be holding stale data. **Always read live state inside the \`execute\` body.** Wrong:
\`\`\`javascript
const currentPrice = parseFloat(document.title.match(/[\\d.]+/)[0]); // captured ONCE at script load
document.modelContext.registerTool({ name: 'foo', execute: async () => ({ currentPrice }) });
\`\`\`
Right:
\`\`\`javascript
document.modelContext.registerTool({
  name: 'foo',
  execute: async () => ({ currentPrice: parseFloat(document.title.match(/[\\d.]+/)[0]) }),
});
\`\`\`

### Recipe 4 — Iterate fast, expand state on each cycle
When something doesn't work, **don't rewrite the action tool**. Add fields to your inspection tool's return value. Find the missing piece. Then fix the action. The diagnostic tool grows; the action tool stays focused.

\`\`\`
1. tgt_inspect_state shows: 0 captured POSTs → page hasn't done anything yet → user needs to click something
2. tgt_inspect_state shows: 12 captured POSTs but no /api/order/place → wrong action triggered, look at page UI
3. tgt_inspect_state shows: the right endpoint, but body has fields you didn't expect → copy the format
4. action tool now succeeds
\`\`\`

Each iteration takes seconds because the tgt_inspect_state response is structured JSON delivered to you, not a string in a console somewhere.

### Recipe 5: \`prompt\` for anything with side effects
Use \`prompt\` for anything that mutates state (orders, posts, deletes, transfers). The user's consent is your safety harness: don't bypass it just because \`allow\` is more convenient. A tool that only reads is one the person can safely set to Always allow; in a script you write as an agent, declare it \`prompt\` too, since your own \`allow\` resolves as \`prompt\` and warns (rule 2). The 5-minute consent budget is generous; design tools assuming the user might take 30 seconds to read what you're about to do.

### Recipe 6 — Throw away your diagnostic tools when shipping
Once your action tool works, \`delete_script\` the inspector. Or move its tools to \`@webmcp tgt_inspect_state deny\` so they're not callable. Diagnostics in production = attack surface.
`,

  troubleshooting: `## Troubleshooting — \`list_webmcp_tools\` returns empty after reload
Walk these in order. Most common cause first:
1. **Chrome's Allow User Scripts setting is off.** Run \`customaise doctor\` to check it. If disabled, the user must enable "Allow User Scripts" in Customaise's Details at \`chrome://extensions\`. There is no separate global AgentScripts switch in Customaise Settings.
2. **\`@match\` doesn't actually match the URL.** Verify with \`list_tabs\` then compare the URL against your \`@match\` patterns. \`https://demo.example.com/*\` doesn't match \`http://...\` or a different subdomain.
3. **The intended script is disabled.** Its own switch in Customaise's Scripts panel must be on. \`list_scripts\` shows the \`enabled\` boolean; the AgentScripts tab only filters the list.
4. **Tab wasn't reloaded after export.** Manifest content scripts re-inject only on navigation. Call \`reload_tab\` explicitly.
5. **Script body threw before \`registerTool\` ran.** Use \`get_console_context\` on the tab to look for early errors. Nothing after the throw runs, so your tools never registered.
6. **\`@webmcp\` declarations are malformed and were silently stripped at parse time.** Re-read the \`webmcp[]\` field in the \`export_script\` response — if it's empty but you intended grants, fix the directive syntax (\`<toolName> <allow|prompt|deny>\`, nothing else on the line).
7. **You called \`registerTool\` for a tool that isn't declared in any \`@webmcp\` line.** It registers in the page registry but is filtered from \`list_webmcp_tools\` and rejected at call time. Add the \`@webmcp\` line.
`,
} as const;

const SHARING_REFERENCE = {
  path: 'references/sharing.md',
  when: 'The user asks to share or send a script, or a script in list_scripts is marked shared.',
  sections: [SCRIPT_SHARING_CONVENTIONS],
};

/** UserScripts: `customaise://userscript-conventions` and the `userscripts` skill. */
export const USERSCRIPTS_HANDBOOK: Handbook = {
  name: 'userscripts',
  description: 'Write, install and debug Customaise UserScripts: scripts that change a web page in the user\'s own Chrome (DOM, styles, GM_ APIs, saved element picks with CM_findElement, on-device AI). Use before writing or changing a UserScript, and when one does not run where it should.',
  resource: {
    name: 'userscript-conventions',
    uri: 'customaise://userscript-conventions',
    description: 'Complete conventions, workflow, and API guide for building Customaise UserScripts.',
  },
  body: [
    USERSCRIPT_SECTIONS.intro,
    USERSCRIPT_SECTIONS.fileFormat,
    USERSCRIPT_SECTIONS.metadata,
    USERSCRIPT_SECTIONS.findElement,
    USERSCRIPT_SECTIONS.gmApis,
    USERSCRIPT_SECTIONS.whereScriptsRun,
    USERSCRIPT_SECTIONS.workflow,
  ],
  references: [
    {
      path: 'references/cm-promptai.md',
      when: 'The script should run text through Chrome\'s on-device model (CM_promptAI, Gemini Nano): classify, summarise, extract or rewrite with no key and no server.',
      sections: [USERSCRIPT_SECTIONS.promptAI],
    },
    {
      path: 'references/cm-devtools.md',
      when: 'The page\'s own JavaScript is not enough and the script needs the Chrome DevTools Protocol (CM_devtools): network events across frames, trusted input events, rewriting requests in flight, screenshots.',
      sections: [USERSCRIPT_SECTIONS.devtools],
    },
    {
      path: 'references/libraries.md',
      when: 'The user is bringing scripts from elsewhere (a Tampermonkey backup, an existing library), or you are maintaining scripts you did not write.',
      sections: [USERSCRIPT_SECTIONS.libraries],
    },
    SHARING_REFERENCE,
  ],
};

/** AgentScripts: `customaise://agentscript-conventions` and the `agentscripts` skill. */
export const AGENTSCRIPTS_HANDBOOK: Handbook = {
  name: 'agentscripts',
  description: 'Write, install and debug Customaise AgentScripts: scripts that register WebMCP tools in the user\'s signed-in Chrome tab for an AI agent to call. Use before writing or changing an AgentScript, and when its tools do not appear in list_webmcp_tools or a call is refused.',
  resource: {
    name: 'agentscript-conventions',
    uri: 'customaise://agentscript-conventions',
    description: 'Complete conventions, workflow, and API guide for building Customaise AgentScripts.',
  },
  body: [
    AGENTSCRIPT_SECTIONS.intro,
    AGENTSCRIPT_SECTIONS.setup,
    AGENTSCRIPT_SECTIONS.format,
    AGENTSCRIPT_SECTIONS.directives,
    AGENTSCRIPT_SECTIONS.permissions,
    AGENTSCRIPT_SECTIONS.manualHitl,
    AGENTSCRIPT_SECTIONS.gmApis,
    AGENTSCRIPT_SECTIONS.modelContext,
    AGENTSCRIPT_SECTIONS.standardApi,
    AGENTSCRIPT_SECTIONS.workflow,
    AGENTSCRIPT_SECTIONS.troubleshooting,
  ],
  references: [
    {
      // Both fresh agents of 1 December 2026 read these 6,800 characters in
      // SKILL.md for jobs that used none of them.
      path: 'references/recipes.md',
      when: 'The site is one you have not inspected, or a tool must call the site\'s own API with the user\'s session: the working method (a throwaway diagnostic tool first), capturing the page\'s requests and headers at document-start, and the other recipes.',
      sections: [AGENTSCRIPT_SECTIONS.patterns, AGENTSCRIPT_SECTIONS.networking],
    },
    {
      path: 'references/cm-promptai.md',
      when: 'A tool should run text through Chrome\'s on-device model (CM_promptAI, Gemini Nano) inside its execute: classify, pick a label, summarise before returning.',
      sections: [AGENTSCRIPT_SECTIONS.promptAI],
    },
    {
      path: 'references/cm-devtools.md',
      when: 'A tool needs the Chrome DevTools Protocol (CM_devtools): network events across frames, trusted input events, rewriting requests in flight, screenshots.',
      sections: [AGENTSCRIPT_SECTIONS.devtools],
    },
    SHARING_REFERENCE,
  ],
};

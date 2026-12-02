/**
 * The four handbooks, in their two shapes: the resource text each
 * `customaise://` address serves, and the skill each becomes for a client that
 * speaks Skills over MCP. The text lives a section at a time in the guide
 * files; handbook.ts says how a Handbook becomes either shape.
 *
 * The in-browser chat reads the same resource texts: scripts/build-chat-guides.cjs
 * loads this file and takes the four `*_CONVENTIONS` exports, so they keep
 * their names. Its loader resolves only `./[a-z-]+.js` files beside this one,
 * so nothing here may import Node, the SDK or a folder.
 */
import { toResourceText, type Handbook } from './handbook.js';
import { USERSCRIPTS_HANDBOOK, AGENTSCRIPTS_HANDBOOK } from './script-guides.js';
import { SCRIPT_DECISIONS_HANDBOOK } from './script-decisions-guide.js';
import { SCRIPT_REMOTES_HANDBOOK } from './script-remotes-guide.js';

/**
 * Every handbook, in the order `resources/list` has always shown them (a
 * client's cached list should not differ from a fresh one for no reason).
 */
export const HANDBOOKS: readonly Handbook[] = [
  USERSCRIPTS_HANDBOOK,
  SCRIPT_DECISIONS_HANDBOOK,
  SCRIPT_REMOTES_HANDBOOK,
  AGENTSCRIPTS_HANDBOOK,
];

/** `customaise://userscript-conventions`. */
export const USERSCRIPT_CONVENTIONS = toResourceText(USERSCRIPTS_HANDBOOK);
/** `customaise://agentscript-conventions`. */
export const AGENTSCRIPT_CONVENTIONS = toResourceText(AGENTSCRIPTS_HANDBOOK);
/** `customaise://script-decisions`. */
export const SCRIPT_DECISIONS_CONVENTIONS = toResourceText(SCRIPT_DECISIONS_HANDBOOK);
/** `customaise://script-remotes`. */
export const SCRIPT_REMOTES_CONVENTIONS = toResourceText(SCRIPT_REMOTES_HANDBOOK);

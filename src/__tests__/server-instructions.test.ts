/**
 * The server's instructions arrive whole.
 *
 * Claude Code shows its model the first 4,096 characters of a server's
 * instructions (its MCP docs: "Server instructions, and descriptions of tools
 * that load upfront") and drops the rest without a word to the server. Ours
 * were 5,211 characters through MCP 3.6.1, so every Claude Code agent lost the
 * last workflow steps, the rule that shared scripts are read-only and the rule
 * to ask for the user's element selections first. Nothing failed: the text was
 * simply not there.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { SERVER_INSTRUCTIONS } from '../build-server.js';
import { HANDBOOKS } from '../handbooks.js';

describe('the server instructions', () => {
  it('fit inside what Claude Code keeps, with room to add a line', () => {
    assert.ok(SERVER_INSTRUCTIONS.length <= 4_000,
      `the instructions are ${SERVER_INSTRUCTIONS.length} characters; Claude Code keeps 4,096. Move detail into a handbook.`);
  });

  it('name every handbook near the top, as a skill and as a resource', () => {
    const top = SERVER_INSTRUCTIONS.slice(0, 1_600);
    for (const handbook of HANDBOOKS) {
      assert.ok(top.includes(`skill \`${handbook.name}\``), `the ${handbook.name} skill is not named in the first 1,600 characters`);
      assert.ok(top.includes(handbook.resource.uri), `${handbook.resource.uri} is not named in the first 1,600 characters`);
    }
  });

  it('still carry the rules that were being cut off', () => {
    assert.match(SERVER_INSTRUCTIONS, /Shared scripts are read-only/);
    assert.match(SERVER_INSTRUCTIONS, /import_script` with `fork: true`/);
    assert.match(SERVER_INSTRUCTIONS, /get_selected_elements/);
    assert.match(SERVER_INSTRUCTIONS, /output: "inline"/);
    assert.match(SERVER_INSTRUCTIONS, /\*\*Iterate:\*\*/);
    assert.doesNotMatch(SERVER_INSTRUCTIONS, /—/);
  });
});

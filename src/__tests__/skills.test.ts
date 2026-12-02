/**
 * The handbooks as skills (Skills over MCP), and as the resources every other
 * client reads: one text, two shapes.
 *
 * What this holds:
 *   - each handbook is a valid Agent Skill, and its entry is what the SDK's own
 *     `skillEntry()` makes of the same files (skills.ts builds entries with
 *     node:crypto because a server factory cannot wait);
 *   - a real client, over a real connection, lists the skills and reads every
 *     file with the SDK's host-side verification (size, digest, frontmatter);
 *   - a client without skills sees exactly the resources it saw before, and
 *     each handbook's resource carries every section of its skill;
 *   - a skill's bytes change only on purpose: a host keeps a person's approval
 *     of a skill for exactly the files its manifest names, so any changed byte
 *     asks them again.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { skillEntry } from '@modelcontextprotocol/server/ext/skills';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { SkillsClient } from '@modelcontextprotocol/client/ext/skills';
import { createServerFactory } from '../build-server.js';
import { createDaemonHttpHandler, workspaceHeaders } from '../daemon-http.js';
import { HANDBOOKS, AGENTSCRIPT_CONVENTIONS } from '../handbooks.js';
import { SKILL_REFERENCES_HEADING, toResourceText, toSkillFiles } from '../handbook.js';
import { SKILLS, SKILLS_BASE_URI, buildSkill, skillUri } from '../skills.js';

function findSrcDir(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 6; i++) {
    const candidate = join(dir, 'src');
    if (existsSync(join(candidate, 'skills.ts'))) return candidate;
    dir = dirname(dir);
  }
  throw new Error('Could not locate mcp/src from ' + import.meta.url);
}

/** Outside code fences, the lines that are headings of this level. */
function headings(text: string, level: number): string[] {
  const found: string[] = [];
  let fence = false;
  for (const line of text.split('\n')) {
    if (line.startsWith('```')) fence = !fence;
    else if (!fence && line.startsWith('#'.repeat(level) + ' ')) found.push(line);
  }
  return found;
}

describe('each handbook is a valid skill', () => {
  for (const handbook of HANDBOOKS) {
    const files = toSkillFiles(handbook);

    it(`${handbook.name}: name, description and files follow the Agent Skills rules`, () => {
      assert.match(handbook.name, /^[\da-z]+(?:-[\da-z]+)*$/);
      assert.ok(handbook.name.length <= 64);
      assert.ok(handbook.description.length >= 1 && handbook.description.length <= 1024,
        `description is ${handbook.description.length} characters; the limit is 1,024`);
      // Says what it is for AND when to use it: the description is all a model sees before loading.
      assert.match(handbook.description, /\bUse (?:before|when)\b/);
      assert.doesNotMatch(handbook.description, /—/);
      assert.ok(files['SKILL.md'].startsWith(`---\nname: ${handbook.name}\ndescription: "`));
      const paths = handbook.references.map((reference) => reference.path);
      assert.equal(new Set(paths).size, paths.length, 'two references share a path');
      for (const path of paths) assert.match(path, /^references\/[a-z-]+\.md$/);
    });

    it(`${handbook.name}: its entry is the one the SDK builds from the same files`, async () => {
      const ours = buildSkill(handbook).entry;
      const theirs = await skillEntry(`customaise/${handbook.name}`, files);
      assert.deepEqual(ours, theirs);
    });

    it(`${handbook.name}: SKILL.md names every reference file, and names no file that is not there`, () => {
      const skill = files['SKILL.md'];
      const listed = [...skill.slice(skill.indexOf(SKILL_REFERENCES_HEADING)).matchAll(/\]\((references\/[^)]+)\)/g)].map((m) => m[1]);
      assert.deepEqual(listed, handbook.references.map((reference) => reference.path));
      for (const reference of handbook.references) {
        assert.ok(reference.when.length > 20 && reference.when.length < 320, `${reference.path}: "when" should be one sentence`);
        assert.doesNotMatch(reference.when, /—/);
      }
      // Any other relative link in a skill file must point at one of its files.
      for (const [path, text] of Object.entries(files)) {
        for (const m of text.matchAll(/\]\(((?:references|assets|scripts)\/[^)]+)\)/g)) {
          assert.ok(m[1] in files, `${path} links to ${m[1]}, which this skill does not have`);
        }
      }
    });

    it(`${handbook.name}: every reference opens with a "## " heading`, () => {
      // The in-browser chat opens a guide one "## " section at a time
      // (extension, read_guide): a reference that began with any other
      // heading would fold into the section before it.
      for (const reference of handbook.references) {
        assert.match(reference.sections[0].trimStart(), /^## \S/, reference.path);
      }
    });

    it(`${handbook.name}: SKILL.md stays small enough to be worth loading first`, () => {
      // A budget, so that growth is a decision: what every job needs goes in
      // the body, what only some need goes in a reference.
      assert.ok(files['SKILL.md'].length <= 28_000, `SKILL.md is ${files['SKILL.md'].length} characters`);
    });

    it(`${handbook.name}: the resource carries every section of the skill, once`, () => {
      const resource = toResourceText(handbook);
      for (const section of [...handbook.body, ...handbook.references.flatMap((reference) => reference.sections)]) {
        const text = section.trim();
        assert.equal(resource.split(text).length - 1, 1, `"${text.slice(0, 50)}…" is in the resource ${resource.split(text).length - 1} times`);
      }
      assert.doesNotMatch(resource, new RegExp(SKILL_REFERENCES_HEADING), 'the list of reference files belongs to SKILL.md alone');
    });
  }

  it('no heading is in two handbooks, but for the one section they share on purpose', () => {
    // Until MCP 4.0.0 the AgentScript handbook carried the whole Script
    // Remotes reference as a chapter, 34,724 characters of it, and both fresh
    // agents of 22 November 2026 read it twice.
    const seen = new Map<string, string>();
    for (const handbook of HANDBOOKS) {
      for (const heading of headings(toResourceText(handbook), 2)) {
        if (/^## (Sharing and independent copies|CM_promptAI|CM_devtools)/.test(heading)) continue; // each kind of script has its own
        assert.ok(!seen.has(heading), `"${heading}" is in ${seen.get(heading)} and in ${handbook.name}`);
        seen.set(heading, handbook.name);
      }
    }
    assert.doesNotMatch(AGENTSCRIPT_CONVENTIONS, /CM_remote\.open\(/);
    assert.ok(AGENTSCRIPT_CONVENTIONS.length < 45_000, `the AgentScript handbook is ${AGENTSCRIPT_CONVENTIONS.length} characters`);
  });
});

describe('a skill changes only on purpose', () => {
  it('every skill has the files recorded in skill-digests.json', () => {
    // A host keeps a person's "allow this version" for exactly the files a
    // skill's manifest names: any changed byte asks them again. This fails
    // when a skill's files changed, so the release that re-asks does so
    // knowingly. Meant it? `UPDATE_SKILL_DIGESTS=1 npm test` records it.
    const path = join(findSrcDir(), 'skill-digests.json');
    const now: Record<string, string> = {};
    for (const skill of SKILLS) {
      const manifest = (skill.entry.resources as Array<{ uri: string; digest: string }>).map((r) => `${r.uri} ${r.digest}`).join('\n');
      now[String(skill.entry.frontmatter.name)] = createHash('sha256').update(manifest).digest('hex').slice(0, 16);
    }
    if (process.env.UPDATE_SKILL_DIGESTS === '1') writeFileSync(path, JSON.stringify(now, null, 2) + '\n');
    const recorded = JSON.parse(readFileSync(path, 'utf8')) as Record<string, string>;
    const changed = Object.keys({ ...now, ...recorded }).filter((name) => now[name] !== recorded[name]);
    assert.deepEqual(changed, [], `the files of ${changed.join(', ')} changed: people who allowed that skill will be asked again. ` +
      'If the change is meant, run `UPDATE_SKILL_DIGESTS=1 npm test` in mcp/ and say so in the changelog.');
  });
});

describe('a client reads the skills over a real connection', () => {
  let server: http.Server;
  let client: Client;
  let skills: SkillsClient;

  before(async () => {
    const bridge = {
      setOwnClientInfo() {}, onPush() {}, getSystemStatus: () => null, getSessionSnapshot: () => ({}),
      dispatchTool: async () => ({}), request: async () => ({}), close: async () => {}, start: async () => {},
      role: 'leader' as const, isConnected: false,
    };
    const factory = createServerFactory({ bridge: bridge as never, fileWatcher: { stop() {} } as never, log: () => {}, reportClientIdentity: false });
    const handler = createMcpHandler(factory);
    server = http.createServer(createDaemonHttpHandler({
      authorize: () => true,
      fetch: (request) => handler.fetch(request),
      activeWorkspaces: new Map(),
      onActivity: () => {},
    }));
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as { port: number };
    client = new Client({ name: 'skills-test', version: '0.0.0' }, { versionNegotiation: { mode: 'auto' } });
    await client.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/mcp`), {
      requestInit: { headers: workspaceHeaders(process.cwd(), true) },
    }));
    skills = new SkillsClient(client);
  });

  after(async () => {
    await client?.close().catch(() => {});
    await new Promise((resolve) => server?.close(resolve));
  });

  it('the server declares the extension, without a directory method', () => {
    assert.equal(skills.supported, true);
    assert.equal(skills.directoryRead, false);
  });

  it('lists the four skills, each with a complete manifest and no invalid entry', async () => {
    const listing = await skills.list();
    assert.deepEqual(listing.invalid, []);
    assert.deepEqual(listing.skills.map((skill) => skill.frontmatter.name), ['agentscripts', 'script-decisions', 'script-remotes', 'userscripts']);
    assert.deepEqual(listing.skills, SKILLS.map((skill) => skill.entry));
    assert.equal(listing.ttlMs, 60 * 60 * 1000);
    assert.equal(listing.cacheScope, 'private');
    for (const skill of listing.skills) {
      assert.ok(Array.isArray(skill.resources), 'never a "dynamic" manifest: a host could not keep an approval for it');
      assert.ok(skill.uri.startsWith(SKILLS_BASE_URI));
    }
  });

  it('every file of every skill reads and passes the host-side checks', async () => {
    const { skills: entries } = await skills.list();
    for (const entry of entries) {
      const main = await skills.read(entry);
      assert.equal(main.verified, true);
      assert.deepEqual(main.frontmatter, entry.frontmatter);
      assert.ok(main.body && main.body.length > 1000);
      for (const resource of entry.resources as Array<{ uri: string }>) {
        if (resource.uri === entry.uri) continue;
        const file = await skills.read(entry, resource.uri.slice(entry.uri.length - 'SKILL.md'.length));
        assert.equal(file.verified, true, resource.uri);
        assert.match(file.text ?? '', /^## \S/);
      }
    }
  });

  it('finds a skill by its address, and refuses one it does not serve', async () => {
    const found = await skills.get(skillUri('script-remotes'));
    assert.equal(found.skill.frontmatter.name, 'script-remotes');
    await assert.rejects(() => skills.get(skillUri('no-such-skill')), (error: { code?: number }) => error.code === -32602);
  });

  it('a client without skills sees the resources it always saw, and reads each handbook whole', async () => {
    const { resources } = await client.listResources();
    assert.deepEqual(resources.map((resource) => resource.uri), [
      'customaise://scripts',
      'customaise://conventions',
      'customaise://userscript-conventions',
      'customaise://script-decisions',
      'customaise://script-remotes',
      'customaise://agentscript-conventions',
    ]);
    for (const handbook of HANDBOOKS) {
      const read = await client.readResource({ uri: handbook.resource.uri });
      assert.equal((read.contents[0] as { text: string }).text, toResourceText(handbook));
    }
  });
});

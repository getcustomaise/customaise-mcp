/**
 * Skills over MCP (the `io.modelcontextprotocol/skills` extension, SEP-2640):
 * each handbook served as a skill.
 *
 * A client that speaks the extension shows its model each skill's name and
 * description, loads `SKILL.md` when the job calls for it, and reads a
 * reference file only when SKILL.md says its case applies. A client that does
 * not reads the same sections whole as a `customaise://` resource (server.ts).
 * Both are made from one Handbook (handbook.ts), so they cannot drift.
 *
 * Entries are built here, once, when the module loads: the server factory runs
 * per connection on stdio and per request in the daemon and must not allocate
 * (build-server.ts). They are built with node:crypto, not the SDK's
 * `skillEntry()`, because that one is async and a factory cannot wait; the SDK
 * checks every entry again each time it serves one (`strict`), and
 * __tests__/skills.test.ts holds each to what `skillEntry()` makes of the
 * same files.
 *
 * A `SkillSource`, not the SDK's catalog (`SkillsExtension.load`): the catalog
 * adds every SKILL.md to `resources/list`, where a client without skills would
 * see each handbook twice, and serves a directory method nothing here needs.
 * Skill files stay out of `resources/list` and readable by URI.
 *
 * Never a "dynamic" manifest. A host keeps a person's approval of a skill for
 * exactly the bytes its manifest names, so every file is fixed at build and
 * changes only when its meaning does (__tests__/skills.test.ts prints which
 * skills a change re-asks for).
 */
import { createHash } from 'node:crypto';
import type { McpServer } from '@modelcontextprotocol/server';
import { SkillsExtension, type Skill, type SkillSource } from '@modelcontextprotocol/server/ext/skills';
import { HANDBOOKS } from './handbooks.js';
import { toSkillFiles, type Handbook } from './handbook.js';

/** Every skill URI starts with this: `skill://customaise/<name>/SKILL.md`. */
export const SKILLS_BASE_URI = 'skill://customaise/';

/** As for the other lists that change only on release (build-server.ts). */
const STATIC_TTL_MS = 60 * 60 * 1000;

export interface ServedSkill {
  /** What `skills/list` and `skills/get` answer. */
  entry: Skill;
  /** Each file's text, by its URI. */
  files: ReadonlyMap<string, string>;
}

/** The address of one of a skill's files. `path` defaults to its SKILL.md. */
export function skillUri(name: string, path = 'SKILL.md'): string {
  return `${SKILLS_BASE_URI}${name}/${path}`;
}

export function buildSkill(handbook: Handbook): ServedSkill {
  const files = new Map<string, string>();
  for (const [path, text] of Object.entries(toSkillFiles(handbook))) files.set(skillUri(handbook.name, path), text);
  const resources = [...files].map(([uri, text]) => {
    const bytes = Buffer.from(text, 'utf8');
    return { uri, digest: `sha256:${createHash('sha256').update(bytes).digest('hex')}`, size: bytes.length };
  }).sort((a, b) => (a.uri < b.uri ? -1 : a.uri > b.uri ? 1 : 0));
  return {
    entry: {
      uri: skillUri(handbook.name),
      frontmatter: { name: handbook.name, description: handbook.description },
      resources,
    },
    files,
  };
}

/** Every skill this server serves, by URI order, so a listing never differs between builds for no reason. */
export const SKILLS: readonly ServedSkill[] = HANDBOOKS.map(buildSkill)
  .sort((a, b) => (a.entry.uri < b.entry.uri ? -1 : 1));

const entryByUri = new Map(SKILLS.map((skill) => [skill.entry.uri, skill.entry]));
const textByUri = new Map(SKILLS.flatMap((skill) => [...skill.files]));

const source: SkillSource = {
  async list() { return { skills: SKILLS.map((skill) => skill.entry) }; },
  async get(uri) { return entryByUri.get(uri); },
  async read(uri) {
    const text = textByUri.get(uri);
    return text === undefined ? undefined : { text, mimeType: 'text/markdown' };
  },
};

const extension = new SkillsExtension({
  source,
  baseUri: SKILLS_BASE_URI,
  // A skill the SDK finds fault with fails the call, and the tests, rather
  // than vanishing from a listing with a line on stderr nobody reads.
  strict: true,
  cacheHint: { ttlMs: STATIC_TTL_MS, cacheScope: 'private' },
});

/**
 * Serve the skills on this server. Before it connects, and after its own
 * resources are registered: an exact `customaise://` address is tried before
 * the skills' `skill://customaise/{+path}` template, so neither shadows the
 * other.
 */
export function attachSkills(server: McpServer): void {
  extension.attach(server);
}

/**
 * A handbook is what an agent reads before it builds one kind of script. Each
 * has one text and two shapes made from it:
 *
 *   - a skill (`skill://customaise/<name>/SKILL.md` plus reference files), for
 *     a client that speaks Skills over MCP: the model sees the name and the
 *     description, loads SKILL.md when the job calls for it, and reads a
 *     reference file only when SKILL.md's last section says its case applies;
 *   - a resource (`customaise://…`), the same sections as one document, for
 *     every other client, the command line and the in-browser chat.
 *
 * The body is what every job of that kind needs. A reference is what only some
 * jobs need. Before this split a resource was the only shape, so an agent read
 * the whole of it: two fresh agents on 22 November 2026 read 731 lines of the
 * AgentScript handbook for a job that needed about 150
 * (Documentation/ARDs/ARD-MCP-Skills-And-Tasks.md).
 *
 * Pure string functions, and it must stay that way: the in-browser chat's
 * build (scripts/build-chat-guides.cjs) loads handbooks.ts with a loader that
 * resolves only `./[a-z-]+.js` files beside it, so nothing here may import
 * Node, the SDK or a folder.
 */

export interface HandbookReference {
  /** Its path inside the skill, e.g. `references/cm-devtools.md`. */
  path: string;
  /** When to read it: one sentence naming the case, shown in SKILL.md's last section. */
  when: string;
  /**
   * Its sections. The first starts with a `## ` heading: the in-browser chat
   * opens a guide one `## ` section at a time, and a reference that began with
   * any other heading would fold into the section before it.
   */
  sections: readonly string[];
}

export interface Handbook {
  /** The skill's name and folder: lowercase letters, digits and single hyphens, at most 64 characters. */
  name: string;
  /** The skill's description: what it is for and when to use it. At most 1,024 characters. */
  description: string;
  /** The resource that serves the same text whole. */
  resource: { name: string; uri: string; description: string };
  /** What every job of this kind needs, a section at a time. */
  body: readonly string[];
  /** What only some jobs need. */
  references: readonly HandbookReference[];
}

/** Sections as one text: each trimmed, one blank line between them. */
function join(sections: readonly string[]): string {
  return sections.map((section) => section.trim()).join('\n\n');
}

/** The whole handbook as one document: what its `customaise://` resource serves. */
export function toResourceText(handbook: Handbook): string {
  return join([...handbook.body, ...handbook.references.flatMap((reference) => reference.sections)]) + '\n';
}

/** Heading of the section SKILL.md ends with, which lists the reference files. */
export const SKILL_REFERENCES_HEADING = '## More in this skill';

/**
 * The skill's files, by path inside its folder. `SKILL.md` is the frontmatter,
 * the body, then one line per reference file saying when to read it.
 *
 * The description is written as a JSON string, which is also a YAML
 * double-quoted string: the SDK's frontmatter parser refuses a plain value
 * that contains ": ".
 */
export function toSkillFiles(handbook: Handbook): Record<string, string> {
  const files: Record<string, string> = {};
  const more = handbook.references.length === 0 ? '' : [
    '',
    '',
    SKILL_REFERENCES_HEADING,
    '',
    'Each file below is part of this skill. Read one when its line applies to the job, not before.',
    `From a terminal: \`customaise skill ${handbook.name} <file>\`.`,
    '',
    ...handbook.references.map((reference) => `- [${reference.path}](${reference.path}): ${reference.when}`),
  ].join('\n');
  files['SKILL.md'] = `---\nname: ${handbook.name}\ndescription: ${JSON.stringify(handbook.description)}\n---\n\n${join(handbook.body)}${more}\n`;
  for (const reference of handbook.references) files[reference.path] = join(reference.sections) + '\n';
  return files;
}

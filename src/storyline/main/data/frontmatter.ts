/**
 * Frontmatter parse/serialize. Pure (no filesystem) for testability.
 *
 * Decisions log: round-trip via gray-matter. The markdown body
 * (`## Notes` / `## Research`) is preserved verbatim; only frontmatter is
 * rewritten (see Requirements/CLAUDE.md).
 *
 * Zyx Plot: StoryLine uses `gray-matter`. Zyx Plot copies gray-matter's framing
 * rules here (how the `---` block is found, how the body is cut, how the output
 * is assembled) and takes the YAML engine from outside:
 *  - in Obsidian, Obsidian's own `parseYaml` / `stringifyYaml` (adds nothing to the bundle);
 *  - in tests, js-yaml 3, the engine gray-matter itself uses, so outputs can be
 *    compared byte for byte (tests/zyx/frontmatter-parity.test.ts).
 */

export interface ParsedFile {
  /** Parsed YAML frontmatter as a plain object. */
  data: Record<string, unknown>
  /** Raw markdown body, exactly as it followed the frontmatter block. */
  body: string
}

export interface YamlEngine {
  parse(text: string): unknown
  stringify(data: Record<string, unknown>): string
}

let yaml: YamlEngine | null = null

/** Install the YAML engine. */
export function setYaml(engine: YamlEngine): void {
  yaml = engine
}

function engine(): YamlEngine {
  if (!yaml) throw new Error('Zyx Plot: no YAML engine installed (call setYaml first).')
  return yaml
}

const OPEN = '---'
const CLOSE = '\n---'

/** Parse a raw `.md` file into its frontmatter data and body (gray-matter's rules). */
export function parseFrontmatter(input: string): ParsedFile {
  const raw = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input
  if (raw === '' || !raw.startsWith(OPEN)) return { data: {}, body: raw }
  // `----` is not a delimiter.
  if (raw.charAt(OPEN.length) === '-') return { data: {}, body: raw }

  let str = raw.slice(OPEN.length)
  // A language name may follow the opening delimiter (`---yaml`). It is skipped.
  const nl = str.search(/\r?\n/)
  const language = str.slice(0, nl)
  if (language) str = str.slice(language.length)

  const len = str.length
  let closeIndex = str.indexOf(CLOSE)
  if (closeIndex === -1) closeIndex = len

  const block = str.slice(0, closeIndex)
  let data: Record<string, unknown> = {}
  if (block.replace(/^\s*#[^\n]+/gm, '').trim() !== '') {
    // Zyx Plot: CRLF files (git autocrlf on Windows) leave a bare `\r` after the
    // last frontmatter line, because the block is cut at `\n---`. js-yaml shrugs
    // it off; Obsidian's parser fails ("Unexpected error at node end"). Line
    // endings don't change what the YAML means, so normalise them.
    const parsed = engine().parse(block.replace(/\r\n?/g, '\n'))
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      data = parsed as Record<string, unknown>
    }
  }

  let body = ''
  if (closeIndex !== len) {
    body = str.slice(closeIndex + CLOSE.length)
    if (body[0] === '\r') body = body.slice(1)
    if (body[0] === '\n') body = body.slice(1)
  }
  return { data, body }
}

const newline = (s: string): string => (s.slice(-1) !== '\n' ? s + '\n' : s)

/**
 * Serialize frontmatter + body back into a `.md` string.
 * The body is written unchanged; only `data` is re-emitted as YAML.
 */
export function serializeFrontmatter(data: Record<string, unknown>, body: string): string {
  // Drop keys that are undefined so they don't serialize as `null`/`~`.
  const clean: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(data)) {
    if (v !== undefined) clean[k] = v
  }
  const matter = engine().stringify(clean).trim()
  const head = matter !== '{}' && matter !== '' ? newline(OPEN) + newline(matter) + newline(OPEN) : ''
  return head + newline(body)
}

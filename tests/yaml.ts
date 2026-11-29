import matter from 'gray-matter'

/**
 * gray-matter's own YAML engine (js-yaml 3: `safeLoad` / `safeDump`), so the
 * frontmatter Zyx Plot writes can be compared byte for byte with StoryLine's.
 * Reached through gray-matter rather than importing js-yaml directly; its
 * `engines` export is real but missing from gray-matter's type definitions.
 */
interface YamlEngine {
  parse(text: string): unknown
  stringify(data: unknown): string
}
const engine = (matter as unknown as { engines: { yaml: YamlEngine } }).engines.yaml

export const safeLoad = (text: string): unknown => engine.parse(text)
export const safeDump = (data: unknown): string => engine.stringify(data)

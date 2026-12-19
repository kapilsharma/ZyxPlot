/** The built-in example project (#80), bundled from examples/ by scripts/example-module.mjs. */
declare module 'virtual:zyx-example' {
  const example: {
    /** The project's folder name. */
    name: string
    /** Each file's text, keyed by its `/`-joined path inside the project folder. */
    files: Record<string, string>
  }
  export default example
}

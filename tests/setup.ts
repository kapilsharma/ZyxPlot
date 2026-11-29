import { safeDump, safeLoad } from './yaml'
import { setIo } from '../src/storyline/main/data/io'
import { setYaml } from '../src/storyline/main/data/frontmatter'
import { nodeIo } from './nodeIo'

// Tests run StoryLine's data layer on the real file system...
setIo(nodeIo)
// ...and on the same YAML engine gray-matter uses (js-yaml 3), so the
// frontmatter StoryLine writes and the frontmatter Zyx Plot writes can be
// compared byte for byte.
setYaml({ parse: (text) => safeLoad(text), stringify: (data) => safeDump(data) })

// Plugin code calls window.setTimeout (popout-window safe); in plain Node `window` is the global object.
const g = globalThis as unknown as { window?: unknown }
g.window ??= globalThis

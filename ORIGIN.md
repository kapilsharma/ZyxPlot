# Where the code came from

Zyx Plot started as an Obsidian rebuild of **ZN Story Line**, the author's
desktop app (https://github.com/kapilsharma/StoryLine). Zyx Plot is now the
main product, and StoryLine is no longer developed for others. This file
records what came from StoryLine, and the one rule that still ties the two
together.

## The rule: keep the file format readable by StoryLine

The author still publishes novels as static websites with StoryLine's
`npm run export:static`, which reads the same project folders Zyx Plot writes.
So:

- A change to the on-disk format (files, folders, frontmatter keys, JSON shape,
  `schemaVersion`, how assets are stored) needs a matching StoryLine change, or
  the published site breaks. Open a StoryLine issue for it.
- So does anything new that should appear on the published site.
- `tests/zyx/round-trip.test.ts` compares Zyx Plot's writes with a StoryLine
  checkout (found at `../../../ZoeyNyxx/StoryLine`, or set `STORYLINE_DIR`), so
  it catches format drift. Keep it passing.

Everything else (Obsidian UI, commands, settings, CSV and Markdown export) is
Zyx Plot's own and needs nothing in StoryLine.

## What came from StoryLine

`src/storyline/` mirrors StoryLine's `src/` layout, with the `@shared`, `@main`
and `@renderer` aliases pointing into it. It was last synced from StoryLine
commit `148f023` (2026-12-06, v2.25.0). Since then it is Zyx Plot's own code:
change it freely, within the rule above.

| Zyx Plot | Came from StoryLine | How |
|---|---|---|
| `src/storyline/shared/**` | `src/shared/**` | as it was |
| `src/storyline/renderer/src/lib/{reorder,text,tooltip}.ts`, `.../board/grid-utils.ts`, `.../tree/layout/**` | same paths | as it was |
| `src/storyline/main/data/{mappers,slug,relations,searchIndex}.ts` | same paths | as it was |
| `src/storyline/main/data/{repository,migrate,fsutil,journal,uid}.ts`, `main/projectService.ts`, `main/projectIndex.ts` | same paths | **adapted**: `fs`/`path`/`crypto`/`Buffer` replaced by `io.ts` / `paths.ts` / Web Crypto; changes marked `Zyx Plot:` |
| `src/storyline/main/data/frontmatter.ts` | same path | **rewritten**: YAML engine injected (Obsidian's at runtime) |
| `src/storyline/main/ipc.ts`, `preload/index.ts` | same paths | **adapted**: runs in-process (`electronShim.ts`); dialogs, static export and PDF removed |
| `src/storyline/main/data/watcher.ts` | same path | **trimmed** to `classify`; vault events replace the watcher |
| `src/storyline/main/{electronShim.ts}`, `main/data/{io,paths}.ts` | — | Zyx Plot only |
| `tests/storyline/**` | `tests/unit/**`, `tests/fixtures/**` | as it was, import paths adjusted |

StoryLine's React UI was ported by hand to plain TypeScript in `src/plugin/`
(for example `BoardGrid.tsx` → `board/boardGrid.ts`, `FamilyView` →
`views/familyView.ts`), with its board and tree CSS copied into `styles.css`
under `.zyx-plot`.

Not taken over: StoryLine's Markdown editor and renderer (Obsidian does that),
project groups, the static-site export, PDF rendering, app config and the
Electron menus.

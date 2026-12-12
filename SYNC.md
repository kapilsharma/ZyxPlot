# Syncing with StoryLine

Zyx Plot copies StoryLine's UI-free code by hand. StoryLine stays a few features
ahead, and the two must keep the same on-disk format.

**Last synced from StoryLine commit:** `148f023` (2026-12-06, v2.25.0)

## What is copied, and how

`src/storyline/` mirrors StoryLine's `src/` layout, so a sync is a folder diff.
The `@shared`, `@main` and `@renderer` aliases point into it, as they do in StoryLine.

| Zyx Plot | StoryLine | How |
|---|---|---|
| `src/storyline/shared/**` | `src/shared/**` | verbatim |
| `src/storyline/renderer/src/lib/{reorder,text,tooltip}.ts` | same path | verbatim |
| `src/storyline/renderer/src/components/board/grid-utils.ts` | same path | verbatim |
| `src/storyline/renderer/src/components/tree/layout/**` | same path | verbatim |
| `src/storyline/main/data/{mappers,slug,relations}.ts` | same path | verbatim |
| `src/storyline/main/data/{repository,migrate,fsutil,journal,uid}.ts` | same path | **adapted**: `fs`/`path`/`crypto`/`Buffer` replaced by `io.ts` / `paths.ts` / Web Crypto; assets are imported as bytes, not base64 (`AssetImport` in `shared/assets.ts`). Every change is marked `Zyx Plot:` |
| `src/storyline/main/data/frontmatter.ts` | same path | **rewritten**: gray-matter's framing rules, YAML engine injected (Obsidian's at runtime) |
| `src/storyline/main/projectService.ts` | same path | **adapted** (`path` → `paths.ts`) |
| `src/storyline/main/ipc.ts` | `src/main/ipc.ts` | **adapted**: runs in-process (`electron` → `electronShim.ts`); watcher, app config, recents, dialogs, static export and PDF removed; document export goes to the plugin's sink |
| `src/storyline/main/projectIndex.ts` | same path | **adapted** (`fs`/`path` → `io.ts`/`paths.ts`) |
| `src/storyline/main/data/searchIndex.ts` | same path | verbatim |
| `src/storyline/main/data/watcher.ts` | same path | **trimmed**: only `classify` (and its helpers); `ProjectWatcher` replaced by vault events in `src/plugin/main.ts` |
| `src/storyline/preload/index.ts` | `src/preload/index.ts` | **adapted**: `ipcRenderer.invoke` → in-process `invoke`; Electron-only calls go to an `ApiHost` the plugin installs |
| `src/storyline/main/{electronShim.ts}`, `src/storyline/main/data/{io,paths}.ts` | — | Zyx Plot only |
| `tests/storyline/**` (incl. `replies.ts`, `read-counter.ts`, `column-ipc`, `family-ipc`, `ipc-boards`, `project-index`, `search-index`) | `tests/unit/*.test.ts`, `tests/family-fixtures.ts`, `tests/fixtures/**` | verbatim, except relative imports `'../../src/` → `'../../../src/storyline/'` and the fixture path in `family-fixture-project.test.ts`; `watcher.test.ts` keeps only the `classify` tests |

The two lint fixes from Obsidian's plugin review (1.0.1) in `shared/characterImport.ts`
and `shared/search.ts` are in StoryLine since 2.24.0, so those files are verbatim again.

The adapted files `migrate.ts`, `uid.ts`, `ipc.ts` and `projectIndex.ts` carry
lint fixes of their own (no `as number`, `crypto` instead of `globalThis.crypto`,
`window.setTimeout`), marked `Zyx Plot:` where they are not self-explanatory.

Not copied (Obsidian does the job, or not needed): the markdown renderer and editor
helpers (`markdown`, `mdBlocks`, `mdFormat`, `blockPreview`, `wikiLinkComplete`),
`menuBridge`, `projectGroup`, the file watcher class and own-write tracking, PDF
rendering, the static-site export (`exportBundle`), app config, and the Electron
main/menu code.

The React UI is **ported by hand** to plain TypeScript in `src/plugin/` (it is a
guide, not copied code): `BoardGrid.tsx` → `board/boardGrid.ts`, `BoardsView` +
`BoardToolbar` → `board/boardView.ts`, `BoardFilterBar` → `board/filterBar.ts`,
`BoardUiContext` → `board/boardUi.ts`, `NotePopup` / `CharacterNotePopup` /
`ColumnNotePopup` / `CardImageField` → `notes.ts`, the card's right-click menu
(built from `shared/cardMenu.ts`, drawn with Obsidian's `Menu`) → `board/boardGrid.ts`, the forms and paste dialogs →
`forms.ts`, `CharacterEditor` → `views/charactersView.ts`, `TimelineEditor` +
`ColumnDialogs` → `views/timelineView.ts`, `FamilyView` + `TreeCanvas` + `ViewTabs`
+ `ViewSettings` + `AddToTree` + `NewTreeModal` → `views/familyView.ts`, the Project
part of `Settings.tsx` → `views/projectSettings.ts`. CSS from `index.css` (board
parts) and `tree.css` is copied into `styles.css`, scoped under `.zyx-plot`. When
StoryLine changes one of these components, port the change by hand.

## How to sync

```bash
SL=../../../ZoeyNyxx/StoryLine          # from ZyxPlot/ZyxPlot
git -C $SL log --oneline 148f023..HEAD -- src/shared src/main/data src/main/projectService.ts \
  src/renderer/src/lib src/renderer/src/components/board/grid-utils.ts src/renderer/src/components/tree/layout tests/unit
git -C $SL diff 148f023..HEAD -- src/shared        # then apply by hand, same for the other paths
diff -r $SL/src/shared src/storyline/shared         # should show only the changes not yet applied
```

1. Apply verbatim files as they are. For adapted files, apply the StoryLine change and keep the `Zyx Plot:` edits.
2. Copy any new or changed unit tests for the copied code.
3. `npm run typecheck && npm test`. The round-trip tests (`tests/zyx/round-trip.test.ts`) compare Zyx Plot's writes with the StoryLine checkout's, so they catch format drift.
4. Update the commit at the top of this file.

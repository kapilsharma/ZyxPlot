# Zyx Plot

Visual story planning using famous plot-grid method and more.

Main board is a **characters × timeline** plot grid, with family trees and notes.

Zyx Plot is the Obsidian version of [ZN Story Line](https://github.com/kapilsharma/StoryLine). A project is a plain folder of Markdown and JSON, and **the same folder opens in both apps**.

> Zyx (pronounced *Ziks*) is one of the nicknames of [Zoey Nyxx](https://zoeynyxx.com), the lead character of Kapil Sharma's novels.

## Screenshots

The screenshots show the planning board of *Thettana, The Great Exodus*, a story that is free to read on [Wattpad](https://www.wattpad.com/story/413201580-thettana-the-great-exodus). You can also browse the [same project as a website](https://zoeynyxx.com/StoryLine/thettana/), exported from StoryLine.

### Board

![The board: characters as rows, chapters as columns, cards where they meet](./images/01-board.png)

The board is where most of the planning happens. It uses the plot-grid method:

- **Rows** are characters, or anything else you want to follow through the story.
- **Columns** are the timeline: books, parts, chapters, scenes, or whatever unit suits you. Columns can be grouped, like "Act 1" above.
- Both row and columns can be grouped that can collapse.
- **Cards** sit where a row meets a column: what this character does at this point in the story.

The board can also show or hide rows and columns, collapse groups, zoom in and out, mark each card's status and percent complete, show an image on a card (right-click a card to set these), add a Manuscript row, filter, and save views as presets.

### Cards are notes

![A card's note open beside the board](./images/02-card.png)

Every card is an ordinary Markdown note. Click a card to see its note. By default it opens as a quick read-only popup. Set **Note opened from a board** to *To the side* (as in the screenshot) and the note opens in a tab beside the board, ready to edit. Press `Esc` to close it and go back to the board. Switching to another tab, such as Characters, closes it too, so that view gets the full width. To switch between the two quickly, use the command **Zyx Plot: Switch board notes between popup and side tab**, and give it a hotkey in **Settings → Hotkeys** if you like.

Keep the board short and high level, and put the details in the note. Because cards are plain Obsidian notes, links, backlinks, search and other plugins all work on them.

### Characters

![The Characters tab: list, properties and notes](./images/03-character.png)

- Edit a character's properties in a form, and add your own properties.
- Keep notes about the character next to the form.

### Family tree

![A family tree drawn from character properties](./images/04-family-tree.png)

- Set parents, partners and birth dates on characters, and Zyx Plot draws the family tree for you, with a colour for each family.
- No birth dates? Drag people where you want them and bend the lines yourself.

### Settings

<table>
  <tr>
    <td><img src="./images/05-settings-1.png" alt="Project settings: general, project and column levels" /></td>
    <td><img src="./images/06-settings-2.png" alt="Project settings: rows, project kind and card statuses" /></td>
  </tr>
</table>

Each project has its own settings (above): column levels, row labels, card statuses and more. Settings for the whole plugin are in Obsidian's **Settings → Zyx Plot**, and Obsidian's settings search finds them.

## Status

**Early but working (version 1).** Boards, cards, filters, presets, revision mode, the Manuscript and plot rows, Characters, Chapters, family trees, Markdown export and spreadsheet (CSV) export all work. It has not yet had much real-world use, so keep a backup of projects you care about.

### Compared with StoryLine
- **Same files.** A project folder opens in both apps (StoryLine schema v4). A project saved by a newer
  StoryLine opens read-only.
- **Notes are ordinary Obsidian notes:** search, backlinks, graph and other plugins work on them.
  They open in a side tab; Escape closes it.
- **Not included:** publishing a static website and project groups. Exporting a website writes files outside your vault, and Zyx Plot only reads and writes files inside it. To publish, open the same folder in StoryLine. The Notes tab is left out too: Obsidian's file explorer and search replace it.
- **No React.** Plain TypeScript keeps the plugin small (no UI framework bundled), and Obsidian already
  provides the editor, Markdown rendering and popups that React drew in StoryLine.
- **Known limits:** desktop only; not yet tested on very large projects; some visual differences from
  StoryLine are still being polished.
- **Your own properties are kept.** Properties added in Obsidian (for example `aliases`) stay on
  notes when either app saves them. With StoryLine, this needs version 2.24.0 or later.

## Install

1. In Obsidian, open **Settings → Community plugins** and select **Browse**.
2. Search for **Zyx Plot**, then select **Install** and **Enable**.

Zyx Plot needs **Obsidian 1.13 or later** and runs on **desktop only** (Windows, macOS and Linux). The board and family tree need a large screen, so it isn't offered on phones or tablets. On an older Obsidian, Obsidian installs the last version that supports it (1.0.1 for Obsidian 1.7.2 to 1.12).

<details>
<summary>Manual install</summary>

1. Download `main.js`, `manifest.json` and `styles.css` from the latest [release](https://github.com/kapilsharma/ZyxPlot/releases).
2. Put them in a new folder `<your vault>/.obsidian/plugins/zyx-plot/`.
3. Reload Obsidian, then turn on **Zyx Plot** in **Settings → Community plugins**.

</details>

**Getting started:** right-click a folder in the file explorer and choose **New Zyx Plot project here…**. To open a project made in StoryLine, right-click its folder and choose **Open as Zyx Plot project**. The command palette also has **Zyx Plot: Open project** and **Zyx Plot: Create project…**.

Found a problem or have an idea? Open an [issue](https://github.com/kapilsharma/ZyxPlot/issues).

## Development

```bash
npm install
npm run dev        # watch build; copies into the vault named in .obsidian-plugin-dir
npm run build      # type-check + production build
npm test           # unit tests, then e2e tests (below)
npm run test:unit  # unit tests only (Vitest); on Windows, run from PowerShell or cmd, not Git Bash
npm run test:e2e   # build, then run the plugin inside a real Obsidian
npm run lint
```

`.obsidian-plugin-dir` (git-ignored) holds the plugin folder of the test vault, e.g.
`../ZyxPlotDocs/.obsidian/plugins/zyx-plot`.

**End-to-end tests** (`tests/e2e/`) use [wdio-obsidian-service](https://github.com/jesse-r-s-hines/wdio-obsidian-service).
The first run downloads Obsidian into `.obsidian-cache/` (git-ignored). Each run opens a
throwaway copy of `tests/e2e/vaults/basic` (a copy of StoryLine's Dracula example) with the
freshly built plugin, and drives it: open the project, draw the board, add a card from an
empty cell, open a note, live reload, the other views, creating a project. Every spec also
fails if Zyx Plot logged an error. Your installed Obsidian and your own vaults are never used.
An Obsidian window opens while they run; leave it alone until they finish.

- Run one spec: `npx wdio run ./wdio.conf.mts --spec tests/e2e/specs/board.e2e.ts`
- Other Obsidian versions: set `OBSIDIAN_VERSIONS` (e.g. `earliest,latest`; `earliest` is `minAppVersion`).
- CI runs unit tests only.

Code layout:

- `src/storyline/`: code copied from StoryLine, in StoryLine's layout. See [SYNC.md](SYNC.md).
- `src/core/`: Zyx Plot logic with no Obsidian dependency (unit-tested).
- `src/plugin/`: the Obsidian plugin (views, commands, settings).

### Release

1. Set the new version in four files: `version` in `manifest.json`, `package.json` and
   `package-lock.json` (two places, at the top), and a new line in `versions.json` with the
   minimum Obsidian version (`minAppVersion` in `manifest.json`).
2. Commit, then tag with the same version (no `v`) and push the tag:
   `git tag -a 1.2.1 -m "1.2.1"` and `git push origin 1.2.1`.
3. The release workflow runs the tests, checks the tag matches `manifest.json`, builds, attests
   the build and attaches `main.js`, `manifest.json` and `styles.css` to a draft GitHub release.
   Review and publish it.

## License

MIT © Kapil Sharma

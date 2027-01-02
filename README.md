# Zyx Plot

Plan a novel, series or world's history on a **characters × timeline** grid, with family trees and fictional calendars. Every card is a note.

For novelists planning a series, worldbuilders keeping a world's history, and game masters keeping a campaign's history.

Questions, or a board to show? Join the [Discussions](https://github.com/kapilsharma/ZyxPlot/discussions).

![A 30-second tour of the example project: the board, a card's note, status and colour, dragging a card, filters, swapping rows and columns, the calendar view and the Characters tab](./images/demo.webp)

[Watch the tour on YouTube](https://www.youtube.com/watch?v=BO_oIRsVxsM)

A project is a plain folder of Markdown and JSON inside your vault, so your plot stays readable and editable with any tool.

**For planning, not writing.** Zyx Plot is built to plan a story: who does what, when, and how everyone is related, across books and even across thousands of years. It is not a writing tool, and it is not trying to become one. The Manuscript row is for quick notes on the text and for links to where the text is written. It does not compile a book, and Zyx Plot will not export to Word or PDF. Write in the tool you like, such as Longform, Scrivener or plain notes, and plan here.

## Screenshots

The screenshots show the planning board of *Thettana, The Great Exodus*, a story that is free to read on [Wattpad](https://www.wattpad.com/story/413201580-thettana-the-great-exodus). You can also browse the [same project as a website](https://zoeynyxx.com/StoryLine/thettana/).

### Board

![The board: characters as rows, chapters as columns, cards where they meet](./images/01-board.png)

The board is where most of the planning happens. It is a plot grid: a table with the story's people down the side and its timeline across the top, so you can see at a glance who does what, and when.

- **Rows** are characters, or anything else you want to follow through the story.
- **Columns** are the timeline: books, parts, chapters, scenes, or whatever unit suits you. Columns can be grouped, like "Act 1" above.
- Rows and columns can both be grouped, and a group can be collapsed.
- **Cards** sit where a row meets a column: what this character does at this point in the story.

The board can also show or hide rows and columns, collapse groups, zoom in and out, mark each card's status and percent complete, give a card its own background colour, show an image on a card (right-click a card to set these), add a Manuscript row, filter, and save views as presets. **👀** shows or hides kinds of rows (calendar, story structure, Manuscript, plot, character) from one menu. **⇄** swaps a board's rows and columns, so chapters run down the side and characters across the top.

### Cards are notes

![A card's note open beside the board](./images/02-card.png)

Every card is an ordinary Markdown note. Click a card to see its note.
- **In a new tab** (the default): the note opens in a tab next to the board's, ready to edit. The next card reuses that tab.
- **Popup:** a quick read-only preview over the board.
- **To the side** (as in the screenshot): the note opens in a tab split off beside the board.

Choose with **Note opened from a board** in Settings. Press `Esc` to close the note and go back to the board. To switch quickly, use the command **Zyx Plot: Switch how board notes open**, and give it a hotkey in **Settings → Hotkeys** if you like.

Keep the board short and high level, and put the details in the note. Because cards are plain Obsidian notes, links, backlinks, search and other plugins all work on them.

### Characters

![The Characters tab: list, properties and notes](./images/03-character.png)

- Edit a character's properties in a form, and add your own properties.
- Keep notes about the character next to the form.
- Characters belong to the project, so one character can be a row on several boards (books of a series, say) without being typed twice. Each board picks its own rows: **Add to this board** and **Remove from this board** (allowed once the row has no cards there). A row's group is set per board. **Delete everywhere** removes a character from the whole project, and **Merge into…** folds a duplicate into the character you keep.

### Places

- Add the places of your story in the **Places** tab, each with an icon and its own note. Every board shares them.
- Right-click a card → **Place…** to say where it happens. The card shows the place's icon.
- Filter the board by place to see only what happens there, or the cards that have no place yet.
- The **Place row** at the top of the board names the places of each column's cards, so you can read where the story goes at a glance. Rest the mouse on a cell to see who is where.

### Story structure

- Draw a known story shape over a board as a guide: **Hero's Journey** (12 stages in 3 acts) or **Save the Cat** (15 beats in 4 acts). Pick it in a board's **Edit board…**, or when you create a project.
- Its beats sit above the Manuscript row, each where it usually falls in a book. Drag them to where they happen in your story, rename them, or rest the mouse on one to read what it is for.
- It is only a guide: your cards don't have to fit it. Switch to another structure and back without losing your changes.

### Family tree

![A family tree drawn from character properties](./images/04-family-tree.png)

- Set parents, partners and birth dates on characters, and Zyx Plot draws the family tree for you, with a colour for each family.
- No birth dates? Drag people where you want them and bend the lines yourself. To make room for someone new, select several people and move them together.

### Settings

<table>
  <tr>
    <td><img src="./images/05-settings-1.png" alt="Project settings: general, project and column levels" /></td>
    <td><img src="./images/06-settings-2.png" alt="Project settings: card statuses and calendars" /></td>
  </tr>
</table>

Each project has its own settings (above): column levels, row labels, card statuses and more. Settings for the whole plugin are in Obsidian's **Settings → Zyx Plot**, and Obsidian's settings search finds them.

**Calendars.** A story can have its own calendars besides Gregorian. In **Project settings → Calendars**, give each one a name, a short name, the Gregorian year its year 1 starts in, and how many Earth years its year lasts (for example *Visok*, `VC`, `376640 BC`, `20`). **Zyx Plot: Convert a date…** then shows any year in every calendar: type `85000 BC` or `14583 VC`. Dates are always saved as Gregorian years and the other calendars are worked out from them, so they can never disagree. The calendars are kept in `calendars.json` in the project folder.

**Dates on cards.** Right-click a card → **Set date…** and type when it happens, in Gregorian or any of your calendars, with an optional end for a span of time. It is saved in the card's note as a Gregorian year (`date: 85000 BC`). The hover tip shows the date in every calendar, and a board tab's **Dates on cards…** puts it under each card's title in the calendars you pick. Characters' **Born** and **Died** take BC years too. Zyx Plot tells you, without stopping you, when a card is dated before its character was born, after they died, or out of order with the columns.

**Board % complete.** Right-click a board tab → **% complete…** to say how far along that book or board is; the tab shows the number and a thin bar. It is your own estimate, never calculated: nobody knows a novel's final length.

**Calendar view.** The 🗓 button shows the same board with time drawn to scale, like a Gantt chart: a ruler for each calendar, each dated card as a bar (or a point for a single year), faint life bars for characters with Born and Died, and the cards without a date listed below. Long empty stretches fold into a short break mark, so events 300,000 years apart stay readable. Zoom with − / Fit / +, Ctrl/Cmd + scroll, or two fingers. Drag a card to move it in time, drag a bar's ends to change its span, or click an empty spot in a row to add a card dated there. A row of the **Calendar** type (set in the row's form) holds periods such as eras or books. On the grid, calendar rows form the **timeline band** at the top of the board, above the Manuscript row: thin rows whose cards are solid one-line bars, so a few of them make a Gantt chart in story order; a bar can start and end part-way into a column (drag its end, or **Position…** in its menu), and **Depends on…** draws an arrow from the bars it is plotted on, red when it starts before one of them ends. Columns and column groups can have dates too (right-click a column header → **Set date…**): a **Dates row** on top of the band shows when each column happens, and a group with no dates of its own spans its columns'. The calendar view is a way of looking at a board, saved per board on this device: it changes nothing in your files.

## Status

**Early but working (version 2).** Boards, cards, filters, presets, revision mode, the Manuscript and plot rows, story structures, Characters, Places, Chapters, family trees, Markdown export and spreadsheet export (Excel and CSV) all work. It has not yet had much real-world use, so keep a backup of projects you care about.

### Good to know
- **Notes are ordinary Obsidian notes:** search, backlinks, graph and other plugins work on them.
  They open in a new tab by default; Escape closes it.
- **A tidy file explorer.** A project is one folder, so collapse it to hide its notes; Obsidian
  remembers that. To hide project files from the explorer altogether, use a plugin such as
  File Explorer++ or File Hider with the project folder's path. Zyx Plot doesn't hide files itself.
- **Your own properties are kept.** Properties added in Obsidian (for example `aliases`) stay on
  notes when Zyx Plot saves them.
- **Small and plain.** Written in plain TypeScript with no UI framework bundled: Obsidian provides the
  editor, Markdown rendering and popups.
- **Several projects at once.** Each project opens in its own tabs, beside the ones already open.
  Commands act on the project in the active tab.
- **Newer projects open read-only.** A project saved by a newer version of the file format opens
  read-only until you update Zyx Plot.
- **Upgrading from Zyx Plot 1.x.** Zyx Plot 2 keeps characters, family trees and pictures at
  project level instead of in each board. The first time you open a project made with 1.x, it asks
  before upgrading it and saves a backup first (`.zn-story-line-backup-v4` in the project folder).
  If two boards had a character with the same name, the later one is renamed (nothing is merged):
  check the list it shows, and use **Merge into…** in the Characters tab for real duplicates.
  After the upgrade, Zyx Plot 1.x opens the project read-only, so update Zyx Plot on every
  device that syncs the vault.
- **Vault files:** Zyx Plot lists the vault's files only to find project folders (folders with a
  `project.json`) for **Open project**, and folders for **Create project**. It reads and writes
  only inside project folders (pictures pasted into a project note go to the project's `assets`
  folder there), plus two kinds of file beside a project folder:
  - its `.zyxp` link file;
  - exports you ask for (Markdown and Excel).
- **Clipboard:** Zyx Plot writes to the clipboard only when you choose to copy:
  - **Copy as table** (board export);
  - **Copy Zyx Plot link**;
  - **Copy path**;
  - **Copy web link**;
  - the copy button beside a year in **Convert a date**.

  It reads only pictures you paste into a project note, to save them in the project's assets folder.
  It never reads the clipboard on its own.
- **Known limits:** not yet tested on very large projects.

## Install

1. In Obsidian, open **Settings → Community plugins** and select **Browse**.
2. Search for **Zyx Plot**, then select **Install** and **Enable**.

Zyx Plot needs **Obsidian 1.13 or later**. It runs on desktop (Windows, macOS and Linux) and, from 1.7.0, on phones and tablets, which suits checking a plot made on the desktop and synced to a phone.
- **Create a project on a phone:** open any note, pull down on it, type `create project`, and tap **Zyx Plot: Create project…** (or **Create example project…**). The tutorial shows [each step](docs/tutorial/01-first-project.md#on-a-phone).
- **On a phone or tablet:** a long-press opens the menus that a right-click opens on desktop. On a phone, the tabs and the toolbar are in one **☰** menu, and a note opens in place of the board, and **Back** returns to it; on a tablet it opens in a new tab.
- **Without dragging:** drag and drop doesn't work with touch, so a card's menu has **Move card…** and **Columns…** (to span several columns), a row header's has **Move up** and **Move down**, and a board tab's has **Move left** and **Move right**. Pinch to zoom the family tree.
- **Obsidian Sync:** turn on **Settings → Sync → Sync all other types** on every device. Boards are JSON files, which Obsidian Sync skips by default: without it, the notes sync but the boards don't.
- **Older Obsidian:** on an older version, Obsidian installs the last Zyx Plot that supports it (1.0.1 for Obsidian 1.7.2 to 1.12).

<details>
<summary>Manual install</summary>

1. Download `main.js`, `manifest.json` and `styles.css` from the latest [release](https://github.com/kapilsharma/ZyxPlot/releases).
2. Put them in a new folder `<your vault>/.obsidian/plugins/zyx-plot/`.
3. Reload Obsidian, then turn on **Zyx Plot** in **Settings → Community plugins**.

</details>

**New to Zyx Plot?** Follow the [tutorial](https://zoeynyxx.com/zyxplot/tutorial/) ([also on GitHub](docs/tutorial/HOME.md)): step by step from installing to a planned story, with the example below.

**Try the example:** run **Zyx Plot: Create example project…** and pick a folder (a vault with no folders isn't asked), or click the Zyx Plot ribbon icon: in a vault with no projects it opens a welcome tab with **Try the example project**, and with two or more projects the picker lists it last. It writes **Zyx Stories**, a small project with the Thettana short stories (Publishing on Wattpad), into your vault and opens it. Nothing is downloaded: the example comes with the plugin for you to try possibilities of ZyxPlot.

**Getting started:** right-click a folder in the file explorer and choose **New Zyx Plot project here…**. To open an existing project folder, right-click it and choose **Open as Zyx Plot project**. Each project can have a link file beside its folder (`Thettana.zyxp` for `Thettana`): click it, or link to it with `[[Thettana.zyxp]]`, to open the project. Add `#` parts to go further: `[[Thettana.zyxp#Act One#card:The Arrival#Aftermath]]` opens the board **Act One**, outlines the card **The Arrival** and opens its note at the heading **Aftermath** (`chapter:` and `character:` work too). Right-click a card, chapter, character or board tab → **Copy path** to get such a link. **Copy Zyx Plot link** gives an `obsidian://` link that opens it from outside Obsidian. The command palette also has **Zyx Plot: Open project** and **Zyx Plot: Create project…**.

## Questions and ideas

- **Questions:** ask in [Q&A](https://github.com/kapilsharma/ZyxPlot/discussions/categories/q-a).
- **Your boards:** share them in [Show and tell](https://github.com/kapilsharma/ZyxPlot/discussions/categories/show-and-tell).
- **Ideas:** suggest a feature in [Ideas](https://github.com/kapilsharma/ZyxPlot/discussions/categories/ideas).
- **Found a problem?** Open an [issue](https://github.com/kapilsharma/ZyxPlot/issues).

> Zyx (pronounced *Ziks*) is one of the nicknames of [Zoey Nyxx](https://zoeynyxx.com), the lead character of Kapil Sharma's novels.

## Development

```bash
npm install
npm run dev        # watch build; copies into the vault named in .obsidian-plugin-dir
npm run build      # type-check + production build
npm test           # unit tests, then e2e tests (below)
npm run test:unit  # unit tests only (Vitest); on Windows, run from PowerShell or cmd, not Git Bash
npm run test:e2e   # build, then run the plugin inside a real Obsidian: desktop, phone, and the tutorial
npm run test:e2e:earliest  # the desktop e2e tests on the oldest public Obsidian that meets minAppVersion
npm run tutorial:shots     # follow the tutorial and retake its screenshots in docs/tutorial/images
npm run demo:video         # record the README tour of the example into images/demo.webp (needs ffmpeg)
npm run clips:video        # record the board, family tree and calendar clips, and a vertical board clip (needs ffmpeg)
npm run lint       # ESLint, and type-checks the e2e tests
```

`.obsidian-plugin-dir` (git-ignored) holds the plugin folder of the test vault, e.g.
`../ZyxPlotDocs/.obsidian/plugins/zyx-plot`.

**End-to-end tests** (`tests/e2e/`) use [wdio-obsidian-service](https://github.com/jesse-r-s-hines/wdio-obsidian-service).
The first run downloads Obsidian into `.obsidian-cache/` (git-ignored). Each run opens a
throwaway copy of `tests/e2e/vaults/basic` (the Dracula example project) with the
freshly built plugin, and drives it: open the project, draw the board, add a card from an
empty cell, open a note, live reload, the other views, creating a project. Every spec also
fails if Zyx Plot logged an error. Your installed Obsidian and your own vaults are never used.
An Obsidian window opens while they run; leave it alone until they finish.

- On a real phone: [docs/phone-testing.md](docs/phone-testing.md) has the steps to copy a build to an Android phone, drive it from the computer, and see its styles and errors.
- Run one spec: `npx wdio run ./wdio.conf.mts --spec tests/e2e/specs/board.e2e.ts`
- Other Obsidian versions: `npm run test:e2e:earliest`, or set `OBSIDIAN_VERSIONS` (e.g. `earliest,latest`; `earliest` is `minAppVersion`).
- The tutorial run (`tests/e2e/tutorial/`) saves its screenshots to a temporary folder, except from `npm run tutorial:shots`.
- The README tour (`tests/e2e/demo/`) runs only from `npm run demo:video`. ffmpeg records the screen under the Obsidian window, so keep other windows off it. It writes `images/demo.webp`, plus a GIF and an MP4 in a temporary folder (or `DEMO_DIR`). `DEMO_SHOTS=1` takes a screenshot per scene instead of recording.
- The clips (`tests/e2e/clips/`) are recorded the same way by `npm run clips:video`, from the public vault's example. Each one's MP4 goes in a temporary folder (or `CLIPS_DIR`). `CLIPS_ONLY=board,family,calendar,board-tall` picks some; `board-tall` is vertical (1080×1920, for reels) and recorded from the page itself, not the screen; `CLIPS_SHOTS=1` takes screenshots instead.
- Shared steps (menus, toolbar buttons, dialogs, the wait after Zyx Plot's own write) are in `tests/e2e/helpers.ts`.
- CI runs unit tests only.

Code layout:

- `src/storyline/`: the data layer and shared board logic, which came from the ZN Story Line desktop app. See [ORIGIN.md](ORIGIN.md).
- `src/core/`: Zyx Plot logic with no Obsidian dependency (unit-tested).
- `src/plugin/`: the Obsidian plugin (views, commands, settings).

### Release

1. Set the new version in four files: `version` in `manifest.json`, `package.json` and
   `package-lock.json` (two places, at the top), and a new line in `versions.json` with the
   minimum Obsidian version (`minAppVersion` in `manifest.json`).
2. If the example project changed in the public vault, run `npm run example:sync`. It copies
   `ZyxPublicObsidian/Projects/ZyxPlot/Zyx Stories` (or the folder in `ZYXPLOT_EXAMPLE_DIR`) into
   `examples/zyx-stories/`, text files only, which the build bundles into `main.js`. Check its
   git diff. `npm run build` never runs it.
3. Commit, then tag with the same version (no `v`) and push the tag:
   `git tag -a 1.2.1 -m "1.2.1"` and `git push origin 1.2.1`.
4. The release workflow runs the tests, checks the tag matches `manifest.json`, builds, attests
   the build and attaches `main.js`, `manifest.json` and `styles.css` to a draft GitHub release.
   Review and publish it.

## License

The code is MIT © Kapil Sharma.

The example project in `examples/` (Zyx Stories, the Thettana story), which the plugin can write into your vault, is © 2026 Kapil Sharma under a separate licence, [CC BY-NC-ND 4.0](https://creativecommons.org/licenses/by-nc-nd/4.0/). See [examples/LICENSE.md](examples/LICENSE.md).

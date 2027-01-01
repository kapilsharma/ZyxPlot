# 8. Export, phone and AI

[← Links and notes](07-links-and-notes.md) · [Tutorial home](HOME.md) · Next: [Places →](09-places.md)

## Export a board

On the **Thettana** board of the example, press **📤** in the toolbar:

![The export window](images/08-export.png)

**Format: Markdown note** writes the whole board as one note, next to the project folder (never inside it):

- **Scenes**: the column tree, with each act's and short's own note under it.
- **Plot rows**: each plot row's cards, in column order.
- **Include note text**: off gives headings and titles only, an outline.
- **Include places**: under each short, where its cards happen, such as **Place:** 🏠 Home. Shown when the project has places; chapter 9 is about them.

Press **Export**. For a **PDF**, open the exported note and use Obsidian's **Export to PDF**.

**Format: Spreadsheet (Excel or CSV)** gives the card titles on the board's grid, without note text: a row per character, a column per short, and a header row for each column level.

- **Export Excel** writes an `.xlsx` file. Acts are merged over their shorts, and the headers stay in view as you scroll. It opens in Excel, Google Sheets and LibreOffice.
- **Export CSV** writes plain text for any program.
- **Copy as table** puts it on the clipboard, to paste straight into a spreadsheet.
- **Only what the board shows** (on by default) leaves out hidden rows and columns, and what the filters hide.
- **Include places** (off by default) puts the place after each title: *Library - Meet Korvaan (Library)*.

Obsidian's file explorer shows `.xlsx` and `.csv` files only when **Settings → Files and links → Detect all file extensions** is on. You can always find them in your computer's file manager.

## On a phone or tablet

Zyx Plot works on Obsidian for phones and tablets: plan at your desk, check your plot on the go. A few things work differently with touch:

- **Commands** (the phone's **Ctrl+P**): open any note and pull down on it to get the command palette. Or tap in the note's text, tap **⌘** in the bar above the keyboard, and search for `zyx`.
- **Open a project:** run the command **Zyx Plot: Open project**. In a vault with no project it opens a tab where you can create one or try the example.
- **No ribbon?** Obsidian's newer phone design has no ribbon icons. If your phone shows a **☰** button at the bottom right, it has the older design: tap it for **Zyx Plot: open project** and **Open command palette**.
- **One tap next time:** in Obsidian's **Settings → Interface → Navigation** you can add **Zyx Plot: Open project** to the buttons at the bottom of the screen.
- **Another new project:** long-press a folder in the file explorer and choose **New Zyx Plot project here…**.
- **Long-press** a card, a row's name, a column header or a board tab for the menu a right-click opens on a desktop.
- **Tap** an empty cell to make a card; tap a card to open its note.
- **Instead of dragging:** a card's menu has **Move card…**, a row's has **Move up** and **Move down**, and a board tab's has **Move left** and **Move right**. In the calendar view, use **Date…** instead of dragging a bar.
- **Family tree:** drag with one finger to move around, pinch to zoom.
- Notes open in a new tab.

### Syncing with Obsidian Sync

A project is notes **and** JSON files: `project.json`, each board's `board.json`, and the family trees. By default Obsidian Sync syncs only notes, pictures, audio, video and PDFs. For Zyx Plot, open **Settings → Sync** and turn on **Sync all other types**, on every device that syncs the vault.

Without it, the card notes reach your phone but the boards don't. A project made on another device can't be opened, and a board doesn't show cards moved or added elsewhere. Other ways of syncing that copy every file, such as git, need nothing extra.

## Let an AI assistant read your plot

A project is plain Markdown and JSON, so an AI assistant that can read your vault can read your plot too: who is in which short, what each card says, where each draft stands. Zyx Plot is new, so the assistant won't know its files yet. Point it to the guide written for it:

```text
https://raw.githubusercontent.com/kapilsharma/ZyxPlot/main/llms.txt
```

The guide explains the files, how to read the plot, and which small edits are safe. Before an assistant changes your files, make a copy of the project folder, or use a vault that is backed up.

## Files changed outside Obsidian

When an assistant, a script, a sync tool or another editor changes the project's files, the open board follows: Obsidian tells Zyx Plot what changed. When many files change at once, Obsidian sometimes misses a few. On a computer, Zyx Plot then checks every file of the project and reads the ones it missed too. If the board still shows something old, or on a phone or tablet, read the whole project again:

- Run **Zyx Plot: Reload project from disk**, or
- Open the project again: its link file, **Zyx Plot: Open project**, or right-click its folder → **Open as Zyx Plot project**.

[← Links and notes](07-links-and-notes.md) · [Tutorial home](HOME.md) · Next: [Places →](09-places.md)

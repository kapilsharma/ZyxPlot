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

Zyx Plot works on Obsidian for phones and tablets: plan at your desk, check your plot on the go. Obsidian's phone design has no ribbon icons, so a few things are in other places.

### Run a command

Every **Zyx Plot:** command in this tutorial is in the command palette (**Ctrl+P** on a computer). On a phone:

1. Open any note and scroll to its top.
2. Put a finger in the middle of the note and pull down.
3. Type part of the command's name, such as `open project`, and tap the command.

If pulling down does nothing, tap in the note's text, then tap **⌘** in the bar above the keyboard.

### Create a project

Run **Zyx Plot: Create project…**, or **Zyx Plot: Create example project…** for a finished one to explore. [Chapter 1](01-first-project.md#on-a-phone) shows each step. You can also long-press a folder in the file list and choose **New Zyx Plot project here…**.

### Open a project

1. Tap the sidebar button at the top left. Your vault's files open.
2. Tap the project's link file: it has the project's name, with **ZYXP** beside it.

Or run **Zyx Plot: Open project**, and choose the project if you have more than one.

### Add a button for it

To open your projects with one tap, add a button to the bar at the bottom of the screen:

1. Tap the sidebar button at the top left, then the gear at the bottom.
2. Tap **Interface**, then **Navigation**.
3. Tap **Add a command…**, type `open project`, and tap **Zyx Plot: Open project**.
4. Close the settings. The new button is a **?** in a circle.

> **A ☰ button at the bottom right?** Your phone has Obsidian's older design. Tap **☰** for **Zyx Plot: open project** and **Open command palette**.

### The board on a phone

To leave room for the cards, one row replaces the tabs and the toolbar:

- **The board's name:** tap it to switch boards or add one. Hold it for the board's own menu (**Edit board…**, **% complete…**).
- **🔍** shows the filters.
- **☰** holds the rest: the project's other tabs and **Settings**, the calendar view, zoom, **New column…**, **New row…**, presets, **Export…** and **Help…**.

The cards and names follow the phone's own text size (**Font size** in Android's display settings): with larger text, they grow and fewer fit on the screen.

A dot on **🔍** or **☰** says that a filter, or a hidden row or column, keeps something off the board.

### What touch does

- **Long-press** a card, a row's name, a column header or the board's name for the menu a right-click opens on a desktop.
- **Tap** an empty cell to make a card; tap a card to open its note.
- **Instead of dragging:** a finger doesn't drag cards, rows or board tabs. A card's menu has **Move card…**, and **Columns…** to make it span several columns; a row's has **Move up** and **Move down**, and the board's name has **Move left** and **Move right**. In the calendar view, use **Date…** instead of dragging a bar. To move a column into another group (a short into another act), tap it in the **Shorts** tab, pick the group under **Inside**, and press **Save**. It goes to the end of that group; **↑** moves it up.
- **Family tree:** drag with one finger to move around, pinch to zoom. To move several people, tap **Select** in the corner, tap them or draw a rectangle over them, then drag one of them.
- **Back to the board:** on a phone, a card's note opens in place of the board. The phone's **Back** returns to the board, scrolled and filtered as you left it. On a tablet, the note opens in a new tab.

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

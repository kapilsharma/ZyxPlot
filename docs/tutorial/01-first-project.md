# 1. Your first project

[← Tutorial home](HOME.md) · Next: [Characters and chapters →](02-characters-and-chapters.md)

## Install Zyx Plot

1. In Obsidian, open **Settings → Community plugins**. If community plugins are still off, press **Turn on community plugins**.
2. Press **Browse**, search for `Zyx Plot`, and open it.
3. Press **Install**, then **Enable**.

> Zyx Plot doesn't use the internet. Everything it makes stays in your vault.

## Create a project

A project is a folder for one story: its boards, its characters and all their notes.

On a phone? Follow [On a phone](#on-a-phone) below instead: the phone has no ribbon.

1. Click the Zyx Plot icon in the ribbon on the left (a **Z**, **Zyx Plot: open project**).

   In a vault with no Zyx Plot project yet, a **Zyx Plot** tab opens:

   ![The welcome tab](images/01-welcome.png)

   Its **tutorial** link opens this tutorial in your browser.

2. Press **Create project…**. If your vault has folders, a list of them opens: choose where the project goes. For this tutorial, choose `/`, the top of your vault.
3. Type the project's name, `Thettana`, and press **Enter**.

You should see:
- a new folder `Thettana` in the file explorer, and beside it a file `Thettana` marked `ZYXP`: the project's link file;
- the project open on its board, in a tab called **Thettana — board**.

> **Already have a project?** Then the ribbon icon opens it, or asks which one. To make another, run **Zyx Plot: Create project…** from the command palette (**Ctrl+P**, or **Cmd+P** on a Mac), or right-click a folder in the file explorer and choose **New Zyx Plot project here…**.

### On a phone

1. Open any note, such as **Welcome** in a new vault. If it is long, scroll to its top.
2. Put a finger in the middle of the note and pull down. A list of commands opens: the command palette.
3. Type `create project` and tap **Zyx Plot: Create project…**.
4. If your vault has folders, a list of them opens: choose where the project goes. For this tutorial, tap `/`, the top of your vault.
5. Type the project's name, `Thettana`, tap **Next** on the keyboard, then **Create**.

![On a phone: find the command, name the project, and its board opens](images/01-phone-create.png)

The project opens on its board. To look around a finished plot first, choose **Zyx Plot: Create example project…** in step 3. It takes a few seconds; a message says when it is ready.

> **Pulling down does nothing?** Tap in the note's text, then tap **⌘** in the bar above the keyboard (swipe the bar sideways if you don't see it).

Later chapters say *right-click*: on a phone, long-press instead. [Chapter 8](08-export-phone-ai.md#on-a-phone-or-tablet) says how to open the project again, and what else is different on a phone.

## Find your way around

At the top of every Zyx Plot tab is the project's name and six tabs:

| Tab | What it shows |
| --- | --- |
| **Boards** | The plot grid. This is where you spend most of your time |
| **Characters** | Everyone in the project, with their details and notes |
| **Family** | Family trees of the characters (chapter 5) |
| **Places** | Where the story happens, shared by every board (chapter 9) |
| **Chapters** | The columns as a tree: acts, chapters, scenes. It takes your own name for columns (chapter 2) |
| **Settings** | The project's settings. They are separate from Obsidian's settings, so each project can have its own. |

The padlock beside the project's name locks it against accidental changes, for when you only want to read your plan while you write: nothing in the project can be moved or edited until you click it again (or **Unlock** in the banner that says it is locked). You can still zoom and collapse groups to read a crowded board. Card notes open in Reading view. The lock is kept on this computer.

Under them are the **board tabs**. A new project has one board, **Main Board**. The **+** beside it adds another. When there are more tabs than fit, scroll them sideways with the mouse wheel, or choose in **Settings → Zyx Plot → Board tabs** to shrink them instead, cutting long names off with **…**. Rest the mouse on a tab to read its full name.

Under the board tabs is the **toolbar**: **Save preset**, **+ Column** and **+ Row** on the left, and on the right the buttons that change what the board shows, zoom, **📤** to export, and last, **?** for help: this tutorial, the README, and where to report a problem. [The tools](tools.md) lists them all; this tutorial shows them as they come up.

The board itself is empty for now: no rows, no columns.

## What's in the folder

Open the `Thettana` folder in the file explorer:

```text
Thettana/
  project.json        the project's settings (Zyx Plot manages it)
  characters/         one note per character
  views/              the family trees
  boards/
    main/
      board.json      where each card sits on this board
      notes/          one note per card
      timeline/       one note per column
      colgroups/      one note per column group (an act, a part)
Thettana.zyxp         the link file, beside the folder
```

Everything is plain text. You can open any of these notes in Obsidian and write in it; the board follows. Leave the `.json` files to Zyx Plot.

**The link file** opens the project: click it in the file explorer, or link to it from any note with `[[Thettana.zyxp]]`. Chapter 7 shows how to link straight to a board, a card or a character.

[← Tutorial home](HOME.md) · Next: [Characters and chapters →](02-characters-and-chapters.md)

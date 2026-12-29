# Zyx Plot tutorial

Welcome to Zyx Plot!

**What you will learn:** This tutorial takes you from installing Zyx Plot to a planned story: a board with characters, chapters and cards, a second board for your world's timeline, family trees, your story's own calendar, links from your notes, exports, the places where your story happens, and a story structure such as Save the Cat as a guide over your chapters. Follow the chapters in order, one step at a time. Each step says what to do and what you should see.

**What you need:** You need Obsidian 1.13 or later, on a desktop computer/laptop (Windows, macOS or Linux). Zyx Plot works on phones and tablets too, and chapter 8 says what is different there.

## What is Zyx Plot?

Zyx Plot story planning using famous Plot-Grid method, inspired by [J.K. Rowling's plot outlines](https://flashbak.com/jkrowling-sketches-harry-potter-plot-spreadsheet-400969/).

- **Rows are characters** (or plot threads), **columns are the timeline** (acts, chapters, scenes), and a **card** sits where a character meets a moment: what happens to them there.
- **Every card is a note.** Click a card and write in it, as Obsidian note, with all its power. Search, tags, backlinks and other plugins all work on it.
- **A project is a folder** of Markdown and JSON files in your vault. You can read and edit every file, and nothing leaves your vault.
  - One special file `<project_name>.zyxp` is a small JSON, used to link and open project from any other note like `[[my_project.zyxp#board1]]
- **More than a grid:** Zyx Plot is heavily inspired by J.K. Rowlings plot-grid method, but it have several boards in one project, family trees, your story's own calendars, a calendar view with time to scale, and exports to Markdown, PDF and Excel. Many more features are still under development.

> **No AI**: Zyx Plot have no AI integrates. Everything you write, stay safe and secure locally on your device (Laptop/Tablet/Mobile). Even for sync, we recommend (not require) using official obsidian sync
> 
> However, if author want to integrate some AI, Zyx Plot will not block you. There are documents for AI to understand how Zyx Plot is organized, and make changes work with it.

> **Using Obsidian Sync?** Turn on **Settings → Sync → Sync all other types** on every device. Zyx Plot keeps its boards in JSON files, which Obsidian Sync skips by default. See [chapter 8](08-export-phone-ai.md#syncing-with-obsidian-sync).

The tutorial follows a real story: **Thettana: The Great Exodus**, a series of short stories by Kapil Sharma, published on Wattpad. In chapters 1–3 you build its first act yourself. In chapter 4 you open the finished version, which comes with Zyx Plot as an example, and compare. The rest of the tutorial works in the example.

## Chapters

1. [Your first project](01-first-project.md): install, create a project, find your way around.
2. [Characters and chapters](02-characters-and-chapters.md): column levels, then the rows and columns, pasted in one go.
3. [Cards](03-cards.md): make cards, open and write their notes, move them, and mark how far along they are.
4. [Compare with the example](04-the-example-board.md): open the finished story, and shape what a board shows.
5. [People and family trees](05-people-and-family-trees.md): the Characters tab, families, and a family tree.
6. [Time](06-time.md): your story's own calendar, dates on cards and columns, the timeline band and the calendar view.
7. [Links and notes](07-links-and-notes.md): link to a board, a card or a character from any note.
8. [Export, phone and AI](08-export-phone-ai.md): Markdown, PDF and spreadsheets; working on a phone; letting an AI assistant read your plot.
9. [Places](09-places.md): where each card happens, and seeing only what happens in one place.
10. [Story structure](10-story-structure.md): Hero's Journey or Save the Cat drawn over your chapters, its beats moved to where they happen in your story.

Reference: [the tools](tools.md), every button, menu and command.

## Words used in this tutorial

| Word | Meaning |
| --- | --- |
| Project | A folder that holds a story's boards, characters and notes, with a `project.json` that Zyx Plot manages |
| Board | One grid of a project. A project can have several: one per book, or one for the story and one for the world's history |
| Row | A line of the board. Usually a **character**; it can also be a **plot row** (a thread such as "the mystery") or a **calendar row** (eras, books, wars) |
| Column | A moment of the timeline: a chapter, a scene, a short story |
| Column level | What the columns are called, outermost first. With two levels, **Act** and **Short**, the acts group the shorts |
| Card | What happens where a row meets a column. Each card is a note in the board's `notes/` folder |
| Place | Where a card happens: a house, a city, a ship. Every board of the project shares the same places, and each has a note in the `places/` folder |
| Manuscript row | A row along the top about the text: one card per chapter, for quick notes, a link to where it is written, and where it stands |
| Story structure | A known shape for a story, such as the Hero's Journey or Save the Cat, drawn above the Manuscript row as a guide. Each board chooses its own |
| Beat | One step of a story structure, such as the *Catalyst* or the *Midpoint*: a thin bar over the chapters where it happens. Beats are grouped into acts |
| Calendar | Your story's own way of counting years, such as the Visok Calendar (`VC`). Zyx Plot always saves dates as Gregorian years and works out the others |
| Link file | A small `.zyxp` file beside the project folder. Click it, or link to it from a note, to open the project |

## For whoever updates this tutorial

This tutorial must match the plugin. When a feature is added or changed, update the chapter it belongs to, and `tools.md` if a button, menu or command changes.

The example project (Zyx Stories) is bundled into the plugin from `examples/zyx-stories/`. When its names or content change, check the chapters that quote them.

The steps and screenshots are checked by `tests/e2e/tutorial/tutorial.e2e.ts`. Run `npm run tutorial:shots`: it builds the plugin, follows the tutorial in a throwaway Obsidian, checks what each step says you should see, and saves the screenshots to `images/`. When you change a step, change the spec with it.

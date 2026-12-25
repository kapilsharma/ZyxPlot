# Zyx Plot projects: guide for AI assistants

> **Who this is for:** any AI assistant given access to an Obsidian vault that
> uses **Zyx Plot**, an Obsidian plugin for plotting stories on a board.
> Zyx Plot is new and not in your training data. Read this page, then the
> file-format guide it points to.

## 1. The file format

A Zyx Plot project is a plain folder of JSON and Markdown (schema version 5 from
Zyx Plot 2.0; check `schemaVersion` in its `project.json`). Everything about the
files is described in two guides:

- **Reading a project and making small edits:**
  https://raw.githubusercontent.com/kapilsharma/ZyxPlot/main/docs/ai-reading-project-instructions.md
- **Creating a new project:**
  https://raw.githubusercontent.com/kapilsharma/ZyxPlot/main/docs/ai-creating-project-instructions.md

For a project still at `"schemaVersion": 4` (made with Zyx Plot 1.x and not yet
upgraded), use the schema 4 guides instead:
https://raw.githubusercontent.com/kapilsharma/ZyxPlot/main/docs/v4/ai-reading-project-instructions.md
and https://raw.githubusercontent.com/kapilsharma/ZyxPlot/main/docs/v4/ai-creating-project-instructions.md

Read the reading guide before answering questions about a project. Where it says
"the app", it means Zyx Plot. This page only adds what is specific to Obsidian.

## 2. Finding projects in a vault

- A project is **any folder that contains a `project.json`**. It can be anywhere in the vault, and the vault root itself can be one.
- A vault can hold several projects, and the rest of the vault (research, lore, drafts) is ordinary Obsidian notes.
- Treat the project as the plot (who does what, where, in which order) and the rest of the vault as everything else, as the reading guide describes.

## 3. What is different inside Obsidian

- **Notes are ordinary Obsidian notes.** Card notes (`notes/*.md`), characters, places, timeline units and column groups are Markdown files in the vault, so Obsidian search, backlinks, the graph and other plugins see them. `[[wiki-links]]` in their bodies are normal Obsidian links. To link to a place on the board rather than to a note file, use the project's link file with `#` parts: `[[Thettana.zyxp#<board>#card:<note title>#<heading>]]` (`chapter:<column or group label>`, `character:<name>`; ids work in place of names). Clicking it opens the board at that card. In Zyx Plot, right-click → **Copy path** writes these links.
- **Card hover text and tags** are edited in Obsidian's Properties panel: `hover:` and `tags:` in the note's frontmatter.
- **Edits on disk show up live.** Zyx Plot listens to vault changes and reloads the board, so your file edits appear while Obsidian is open. The author should not edit the same card in Obsidian at the same time. When you change many files at once, Obsidian can miss some of the changes. On desktop Zyx Plot looks for those itself once Obsidian reports any one of them; if the board still shows something old, tell the author to run **Zyx Plot: Reload project from disk**.
- **Plugin settings are not part of the project.** They live in `.obsidian/plugins/zyx-plot/data.json` (card size, image cards, progress colours, family-tree sizes). Don't edit them unless asked. Per-project settings are in `project.json`.
- **Read-only projects.** A project saved by a newer version (a higher `schemaVersion` than 5) opens read-only. Never change `schemaVersion`: an older project is upgraded only by Zyx Plot itself, which asks the author first.

## 4. Frontmatter Obsidian users add

Obsidian users often add their own properties (`aliases`, `cssclasses`, or made-up keys). Zyx Plot keeps them on every kind of file: notes, column groups, characters, places and timeline units. Leave them in place. They are kept, but it doesn't show them on the board, so put anything the author should see on the board in the known fields or the body.

## 5. Helping the author in Obsidian

- **New project:** right-click a folder in the file explorer → **New Zyx Plot project here…**, or the command **Zyx Plot: Create project…**.
- **Open an existing project folder:** right-click it → **Open as Zyx Plot project**, or **Zyx Plot: Open project**.
- If you create a project from files (with the creating guide), the author opens it the same way.
- Zyx Plot runs on desktop and, from 1.7.0, on mobile, and needs Obsidian 1.13 or later.

More about the plugin: https://github.com/kapilsharma/ZyxPlot

# Zyx Plot projects: guide for AI assistants

> **Who this is for:** any AI assistant given access to an Obsidian vault that
> uses **Zyx Plot**, an Obsidian plugin for plotting stories on a board.
> Zyx Plot is new and not in your training data. Read this page, then the
> StoryLine guide it points to.

## 1. A Zyx Plot project is a ZN Story Line project

Zyx Plot is the Obsidian version of **ZN Story Line**, a desktop app. Both apps
use the **same file format** (StoryLine schema v4), and the same folder opens in
both. Everything about the files is described in StoryLine's guides:

- **Reading a project and making small edits:**
  https://raw.githubusercontent.com/kapilsharma/StoryLine/main/docs/ai-reading-project-instructions.md
- **Creating a new project:**
  https://raw.githubusercontent.com/kapilsharma/StoryLine/main/docs/ai-creating-project-instructions.md

Read the reading guide before answering questions about a project. Where it says
"the app", it applies to Zyx Plot too. This page only adds what is different
inside Obsidian.

## 2. Finding projects in a vault

- A project is **any folder that contains a `project.json`**. It can be anywhere in the vault, and the vault root itself can be one.
- A vault can hold several projects, and the rest of the vault (research, lore, drafts) is ordinary Obsidian notes.
- Treat the project as the plot (who does what, where, in which order) and the rest of the vault as everything else, as the StoryLine guide describes.

## 3. What is different inside Obsidian

- **Notes are ordinary Obsidian notes.** Card notes (`notes/*.md`), characters, timeline units and column groups are Markdown files in the vault, so Obsidian search, backlinks, the graph and other plugins see them. `[[wiki-links]]` in their bodies are normal Obsidian links.
- **Card hover text and tags** are edited in Obsidian's Properties panel: `hover:` and `tags:` in the note's frontmatter. The format is the same as in StoryLine.
- **Edits on disk show up live.** Zyx Plot listens to vault changes and reloads the board, so your file edits appear while Obsidian is open. As with StoryLine, the author should not edit the same card in Obsidian at the same time.
- **Plugin settings are not part of the project.** They live in `.obsidian/plugins/zyx-plot/data.json` (card size, image cards, progress colours, family-tree sizes). Don't edit them unless asked. Per-project settings are in `project.json`, as in StoryLine.
- **Read-only projects.** A project saved by a newer StoryLine (a higher `schemaVersion` than 4) opens read-only. Never change `schemaVersion`.
- **Not in Zyx Plot:** StoryLine's static-site export and project groups. For those, the author opens the folder in StoryLine.

## 4. Frontmatter Obsidian users add

Obsidian users often add their own properties (`aliases`, `cssclasses`, or made-up keys). Both apps keep them on every kind of file: notes, column groups, characters and timeline units. Leave them in place. They are kept, but neither app shows them on the board, so put anything the author should see on the board in the known fields or the body.

StoryLine before 2.24.0 deleted unknown properties from notes and column groups when it saved them. If the author still uses an older StoryLine, warn them.

## 5. Helping the author in Obsidian

- **New project:** right-click a folder in the file explorer → **New Zyx Plot project here…**, or the command **Zyx Plot: Create project…**.
- **Open a project made in StoryLine:** right-click its folder → **Open as Zyx Plot project**, or **Zyx Plot: Open project**.
- If you create a project from files (with the creating guide), the author opens it the same way.
- Zyx Plot runs on desktop only and needs Obsidian 1.13 or later.

More about the plugin: https://github.com/kapilsharma/ZyxPlot

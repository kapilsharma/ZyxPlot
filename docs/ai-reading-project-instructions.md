# Reading a Zyx Plot project — instructions for AI

> **Who this is for:** any AI assistant (Claude, ChatGPT, Gemini, a local model…)
> that has been given access to a folder created by **Zyx Plot**, an Obsidian
> plugin for plotting stories on a board. Load this file into your context, then
> read the project folder. You need no other documentation: everything the app
> stores is plain JSON and Markdown, described below.
>
> **Companion file:** to *create* a new project from scratch, see
> [`ai-creating-project-instructions.md`](./ai-creating-project-instructions.md).

## How an author uses this

A typical setup: the author plots the novel in a Zyx Plot project, a folder
inside their Obsidian vault, and keeps research, worldbuilding and drafts in the
rest of the vault. Treat them like this:

- **The Zyx Plot project is the plot** — who does what, in which chapter or
  scene, in what order, and how far along each scene is.
- **The vault is everything else** — lore, research, prose drafts. When the two
  disagree about *structure or order of events*, the board is the author's
  current intent; ask before "fixing" either one.

Suggested line for the vault's AI instructions file (`CLAUDE.md`, `AGENTS.md`,
a custom prompt…):

```text
The plot of this novel lives in the Zyx Plot project at <path>.
Read <path-to>/ai-reading-project-instructions.md to learn its format,
then read the project before answering questions about the plot.
```

---

## 1. The mental model in 30 seconds

A project is a set of **boards**. Each board is a grid:

- **Columns** are the timeline — chapters, scenes, parts. They can be nested
  (Novel → Part → Chapter → Scene), but **cards only sit on the deepest columns**.
- **Rows** are characters (or, in a non-fiction project, topics/phases).
- **Cards** sit at a row × column cell and may span several consecutive columns.
  A card is *"what this character does in this chapter"*.
- Every card points at a **note**: a Markdown file whose title is the card text
  and whose body is the scene's detail.
- Characters, columns and column groups each also carry their **own note** as
  the Markdown body of their file.

Read a board **column by column** to get the story in order; read it **row by
row** to get each character's arc.

## 2. Folder layout

```
<project>/
  project.json                     ← project settings, list of boards, tree order
  characters/<characterId>.md      ← every row of every board (frontmatter + note body)
  places/<placeId>.md              ← where cards happen, shared by every board (optional)
  views/<viewId>.json              ← family-tree layouts (rarely plot-relevant)
  assets/                          ← images referenced from any Markdown file
  boards/
    <boardId>/
      board.json                   ← the grid: cards, which characters are rows, groups, view state
      timeline/<unitId>.md         ← one per column that cards sit on (leaf)
      colgroups/<groupId>.md       ← one per column group: Part, Act, Novel…
      notes/<noteId>.md            ← card content (frontmatter + body)
  .zn-story-line-backup-v*/        ← automatic backups — ignore, never edit
```

- The **filename stem is the id**: `characters/mina-harker.md` has id
  `mina-harker`. Ids are lowercase-kebab slugs.
- **Characters belong to the project**, not to a board: one file per person,
  shared by every board. A board picks the characters that are rows on it with
  `members` (§4). Columns, column groups and notes still belong to one board.
- Family trees (`views/`) and images (`assets/`) belong to the project too.
- Any folder may be missing (e.g. no `colgroups/` on a flat board) — treat a
  missing folder as empty.
- Markdown files are **YAML frontmatter between `---` lines, then a Markdown
  body**.

## 3. `project.json`

```json
{
  "schemaVersion": 5,
  "name": "Dracula — Bram Stoker (1897)",
  "timelineLabel": "Chapter",
  "timelineLevelLabels": ["Part", "Chapter"],
  "rowLabel": "Character",
  "kind": "story",
  "boards": ["dracula"],
  "created": "2026-08-16",
  "lastOpened": "2026-09-21",
  "families": { "Harker": "#3B6FD4" },
  "cardStatuses": [{ "id": "idea", "icon": "💡", "label": "High-level idea done" }]
}
```

| Field | Meaning |
|---|---|
| `schemaVersion` | Format version. **This document describes version 5** (Zyx Plot 2.x). If it is 4, read [`v4/ai-reading-project-instructions.md`](v4/ai-reading-project-instructions.md) instead; if it is lower, ask the author to open the project in Zyx Plot once — it offers to upgrade the files (with a backup). |
| `name` | Project title. |
| `timelineLevelLabels` | What each column depth is called, outermost first: `["Novel","Part","Chapter","Scene"]`. A column at depth `d` is a `timelineLevelLabels[d]`. Absent = one flat level named `timelineLabel`. |
| `timelineLabel` | Name of the deepest column level ("Chapter", "Scene"). Mirrors the last level label. |
| `rowLabel` | What a row is. Absent = `"Character"`. |
| `kind` | `"story"` (default when absent) or `"general"` — rows are topics, not people; family fields don't apply. |
| `boards` | Board ids in display (tab) order. A board folder on disk that is missing here still exists — it comes after the listed ones. |
| `families` | Family name → colour for the family tree. Not plot. |
| `cardStatuses` | The status list for cards (see §8). **Absent = the five built-in statuses.** `[]` = statuses turned off. |
| `views` | Family-tree tab order: the ids of the files in `views/`. A tree file not listed comes after. |
| `manuscriptLevel` | Turns on the **Manuscript row** (see §6, Card): the column depth its cells snap to — `0` = the top level (a Novel), `1` = the next (a Chapter)… A number, not a name, so renaming a level never changes it. **Absent = no Manuscript row.** |
| `defaultStructure` | The story structure new boards start with (Zyx Plot 2.7.0): `"heros-journey"` or `"save-the-cat"`. Only a default for new boards; each board's own is in its `board.json`. Absent = none. |

## 4. `board.json`

```json
{
  "id": "dracula",
  "name": "Dracula",
  "cards": [
    {
      "id": "card-8daafb04",
      "noteUid": "n_2874d8de",
      "rowId": "jonathan-harker",
      "colStart": "ch01-the-borgo-pass",
      "colEnd": "ch01-the-borgo-pass"
    }
  ],
  "members": ["jonathan-harker", "mina-harker"],
  "rowOrder": ["jonathan-harker", "mina-harker"],
  "rowGroupOrder": ["The Hunters", "Whitby"],
  "hiddenRows": [],
  "hiddenCols": [],
  "presets": [{ "name": "Castle only", "hiddenRows": [], "hiddenCols": [] }],
  "colOrder": [],
  "collapsedRowGroups": [],
  "collapsedColGroups": [],
  "rowGroups": { "jonathan-harker": "The Hunters", "mina-harker": "The Hunters" },
  "zoom": 1,
  "views": []
}
```

| Field | Meaning |
|---|---|
| `cards[]` | Every card on the board. See §6. |
| `members` | Character ids that are **rows** on this board. Most characters in `characters/` are rows on only some boards, and some on none (e.g. a relative kept only for the family tree). Always a list in version 5. |
| `rowGroups` | The group each row is drawn under **on this board**: character id → group label. A character can be in different groups on different boards. Absent, or an id missing = no group. |
| `rowOrder` | Row order. Members not listed come after, sorted by name. |
| `rowGroupOrder` | Order of row *blocks*: a group label (from `rowGroups`), or a character id for an ungrouped row. |
| `hiddenRows`, `hiddenCols`, `presets`, `collapsed*`, `zoom`, `rowHeaderWidth` | **View state only.** Hidden or collapsed things are still part of the story — never treat them as deleted. |
| `hidePlotRows`, `hideCharacterRows` | **View state only** (booleans; absent = `false`). Hide a whole kind of row (`plot` vs character) at once — never treat the hidden rows as deleted. |
| `hideManuscriptRow` | **View state only** (boolean; absent = `false`). Hides the Manuscript row on this board; its cards and prose are untouched. |
| `manuscriptLevel` | This board's own Manuscript row level (Zyx Plot 2.6.0), as in `project.json`: the column depth its cells snap to. Absent = the project's level. A board with one has a Manuscript row even when `project.json` has none. |
| `structure`, `structures` | The board's **story structure** (Zyx Plot 2.7.0), a guide drawn above the Manuscript row; see §4a. `structure` is the id of the one shown (absent = none); `structures` holds every structure used on the board. |
| `colOrder` | Legacy, ignore it. Column order comes from the column tree (§5). |
| `views` | Legacy (version 4 kept the tree order here), ignore it. The order is `project.json` → `views`. |

## 4a. Story structure (`board.json` → `structure`, `structures`)

A known story shape, such as the Hero's Journey or Save the Cat, laid over the board's columns as a
**guide** (Zyx Plot 2.7.0 or later). It says where the author means each beat of the story to fall.
It is **not** plot: no card belongs to a beat, nothing is checked against it, and a card outside
its "usual" beat is not a mistake.

```json
"structure": "save-the-cat",
"structures": [
  {
    "id": "save-the-cat",
    "name": "Save the Cat (15 beats)",
    "acts": [{ "id": "act-1", "label": "Act 1" }],
    "beats": [
      { "id": "catalyst", "label": "Catalyst", "act": "act-1",
        "hint": "The event that knocks the hero's life off course.",
        "colStart": "summon", "colEnd": "summon", "startAt": 40 }
    ]
  }
]
```

| Field | Meaning |
|---|---|
| `structure` | Id of the structure the board shows. Absent = none shown. |
| `structures[]` | Every structure used on this board, at most one per `id`, each with the author's own changes. Ones not shown are kept so the author can switch back. |
| `id`, `name` | Which structure it is (`heros-journey`, `save-the-cat`, or one written by hand) and its full name. |
| `acts[]` | The acts, in order (`id`, `label`). Empty for a one-level structure. An act is drawn from its first placed beat to its last; it has no position of its own. |
| `beats[]` | The beats in story order. `label` is the author's name for it; `act` the act it belongs to; `hint` what it is for. |
| `colStart`, `colEnd`, `startAt`, `endAt` | Where the beat sits, like a calendar-row bar (§6): from the start of `colStart` to the end of `colEnd`, optionally starting `startAt`% into the first column and ending `endAt`% into the last. **No `colStart`/`colEnd` = not on the board** (the author removed it, or there were no columns yet). |

To answer "where is the midpoint of this book?", find the beat in the shown structure and read the
columns it covers. Don't move beats to match cards, or cards to match beats, unless the author asks.

## 5. Columns: `timeline/` and `colgroups/`

### Timeline unit — a leaf column, the only thing cards sit on

```markdown
---
id: ch01-the-borgo-pass
label: 1 — The Borgo Pass
order: 1
summary: '3–5 May · Bistritz, and a coach that comes at midnight'
parent: part-one-castle-dracula
tags:
  - transylvania
---

Harker travels Munich → Vienna → Klausenburg → Bistritz, noting recipes
and train times like a man on an ordinary business trip.
```

- `label` — column title. `summary` — one-line subtitle (often in-world date/place).
- `parent` — id of the column group it sits under; **absent = top level**.
- `order` — position **among its siblings** (things with the same `parent`), not
  a global position.
- Body — the column's note (chapter synopsis, intent…). A body that is empty or
  holds only empty `## Notes` / `## Research` headings means **no note**.
- Any other frontmatter key is the author's own custom field — keep it.

### Column group — a Part, Act, Novel, or a Chapter that has scenes under it

```markdown
---
id: part-one-castle-dracula
type: colgroup
label: 'Part One: Castle Dracula'
parent: book-one
order: 1
---

Optional note about this part.
```

Same `parent` / `order` rules. Groups can nest to any depth. A group never holds
cards — it holds children and a note. Any other frontmatter key is the author's
own (for example `aliases` added in Obsidian) — keep it.

### Reconstructing the column sequence

Columns form a **tree**. To get the left-to-right order of the board:

1. Take the top-level items: every group and unit with no `parent`.
2. Sort siblings by `order`; on a tie, groups before units, then by `label`, then by `id`.
3. Walk depth-first: emit a unit when you meet it; for a group, recurse into its
   children (items whose `parent` is that group's id).

The resulting **sequence of units** is the board's timeline. A `parent` naming a
group that doesn't exist (or a loop of groups pointing at each other) is treated
by the app as top level.

Depth gives the level name: a top-level item is `timelineLevelLabels[0]`, its
children `[1]`, and so on. A leaf may sit at any depth (a chapter with no scenes
can sit beside a part that has them).

> Columns are usually **narrative order** (the order the reader meets things).
> The `summary` or note often carries in-world dates if the story isn't linear.

## 6. Cards and notes

### Card (in `board.json`)

| Field | Meaning |
|---|---|
| `id` | `card-` + 8 hex. Only identifies the card. |
| `noteUid` | Links to the note whose frontmatter **`uid`** equals this — **not** the filename. |
| `rowId` | Character id (the row) — or `@manuscript` for the Manuscript row. |
| `colStart`, `colEnd` | Timeline **unit** ids. The card covers every unit from `colStart` to `colEnd` in the column sequence (equal = one column). |
| `cell` | **Manuscript-row cards only**: `{ "kind": "node" | "unit", "id": … }` — the column group (`node`) or unit this card is the prose of. |

Several cards may share one cell.

**The Manuscript row.** When `project.json` has `manuscriptLevel`, or a board has its own, the board has a built-in
row on top called *Manuscript* — the novel's prose, not a character, so it has no character
file and is never in `members`. Its cards have `rowId: "@manuscript"` and a `cell`; each covers
the whole of its column (a Chapter's cell spans all that chapter's scenes), worked out from the
column tree — **ignore `colStart`/`colEnd` on these cards**, they only record where it sat when
created. The cells are the columns at the board's level (its own `manuscriptLevel`, else the project's), plus any shallower unit with nothing
under it. A card whose `cell` is not at the current level is kept but not shown. Its note is an
ordinary note, named `manuscript-<title>.md`; its body is the chapter's text.

### Note (`notes/<noteId>.md`)

```markdown
---
uid: n_fbd5ace2
title: Climbs down the castle wall
status: draft
hover: Harker escapes the castle — sets up the Varna chase.
tags:
  - jonathan-harker
boards:
  - dracula
related:
  - file: lucy-dies.md
    comment: mirrors this escape
created: '2026-08-16'
---

Having watched the Count crawl face-down over the stones like a lizard, he
takes the same route in the opposite direction.
```

| Field | Meaning |
|---|---|
| `uid` | Stable identity, `n_` + 8 hex. Cards point here. Never changes. |
| `title` | The text shown on the card — the one-line beat. |
| `status` | Id of a card status (§8). Absent = no status. |
| `hover` | Hover text: a short plain-text reminder shown when the mouse rests on the card (line breaks kept). Absent = none. A quick summary of the scene when present. |
| `image` | Makes the card an **image card**: `assets/<file>`, a picture in the board's `assets/` folder (png, jpg, gif, webp, svg or avif), drawn on the card. Absent = an ordinary text card. Anything that is not an `assets/<file>` path is ignored. |
| `places` | Where the card happens: a list of place ids (§7a), from Zyx Plot 2.5.0. Usually one; several when the scene moves between places (Zyx Plot 2.6.0 uses them all; 2.5 used only the first). Absent = no place. Not used on Manuscript-row cards. |
| `tags` | Free tags, as a list. A single string (`tags: draft`) is read as one tag. |
| `boards` | Board ids the note belongs to. |
| `related` | Links to other notes **by filename** (`x.md`), with an optional comment. |
| `created` | ISO date. |
| Body | The scene in detail: beats, intent, dialogue sketches, research. |

Any other frontmatter key (`aliases`, `cssclasses`, a property added in
Obsidian) is the author's own. The app doesn't use it but keeps it when it saves
the note, so keep it too.

A note with **no card pointing at it** is a loose note on that board — research
or a cut scene. Read it, but don't place it in the timeline.

### Links and images inside Markdown bodies

- `[[note-id]]` or `[[note-id|label]]` — wiki-link to another **note on the same
  board**, by filename stem.
- `![caption](assets/map.png)` — an image in the project's `assets/` folder.
- Otherwise ordinary Markdown (headings, lists, tables, footnotes).

## 7. Characters (rows)

```markdown
---
id: mina-harker
type: character
name: Mina Harker
colour: '#1F9D8F'
role: Assistant schoolmistress
age: 24
species: human
tags:
  - narrator
family: Harker
gender: female
birthday: '1870-03'
died: '1950'
maidenName: Murray
father: some-character-id
mother: some-character-id
spouse:
  - jonathan-harker
---

Character note: who she is, her arc, voice, secrets…
```

- Only `id`, `type`, `name`, `colour` are always there; everything else is optional.
- The file is the same on every board. Which boards show the character as a
  row is each board's `members`; the group they are drawn under is each
  board's `rowGroups` (§4) — there is no `group` key in the file.
- `rowKind` — `plot` marks a high-level **planning thread** (a transformation
  arc, the stakes, a beat) rather than a person. Plot rows always sit above the
  character rows and stay off the family tree. **Absent means a normal character
  row**, so most files never carry this key. A plot row usually has only
  `id`/`type`/`name`/`colour` (plus maybe `tags`) — no family fields.
- Family fields (`family`, `gender`, `birthday`, `died`, `maidenName`, `father`,
  `mother`, `spouse`) feed the family tree. `father`/`mother`/`spouse` hold
  **character ids** in the project's `characters/` folder. Dates are partial ISO strings:
  `"1870"`, `"1870-03"`, `"1870-03-12"`. No `died` = alive.
- Any other frontmatter key is the author's custom field.
- The body is the character's note. Empty, or only empty `## Notes` /
  `## Research` headings = no note.

## 7a. Places (`<project>/places/*.md`)

Where cards happen (Zyx Plot 2.5.0 or later). Places belong to the project and are
shared by every board. A project without places has no `places/` folder.

```markdown
---
id: castle-dracula
type: place
name: Castle Dracula
icon: 🏰
---

What the place is like: layout, mood, who may enter, what is hidden there.
```

- `name` is unique in the project (ignoring case and extra spaces). `icon` is an
  optional emoji; without one the app shows 📍. The body is the place's note.
- A card's note names its places by id: `places:` with a `- castle-dracula` line for each (usually one).
- An id with no matching file means the place is gone: read it as "no place", and
  leave the line as it is unless asked.
- To answer *"what happens in the castle?"*, collect the cards on every board whose
  note names it, in column order.

## 8. Card status — how far along each scene is

`project.json` → `cardStatuses` is an ordered list of `{ id, icon, label }`.
A note's `status:` holds one of those ids. If `cardStatuses` is absent, the
built-in set applies:

| id | icon | label |
|---|---|---|
| `idea` | 💡 | High-level idea done |
| `doc` | ⚡ | Doc created, not started |
| `draft` | 🌓 | Draft started |
| `stuck` | 🚩 | Stuck, or needs a rewrite |
| `done` | ✅ | Draft done |

A `status` id that is not in the list is kept but shows no icon — treat it as
"unknown status", not an error. Use statuses to answer *"what should I work on
next?"* or *"how much is drafted?"*.

## 9. Family-tree views (`<project>/views/*.json`)

The project's saved family-tree layouts (shared by every board): which characters are drawn, camera position, manual
node positions. **Not plot.** Read `name` and `members` if asked about family
trees; otherwise skip.

---

## 10. Recipe: understand the plot

1. Read `project.json`: title, level names, board order, status list.
2. Read **every** file in the project's `characters/` once.
3. For each board (in order), read `board.json`, then **every** file in its
   `timeline/`, `colgroups/` and `notes/`. Index notes by `uid`. Read `places/`
   too, if the project has it.
4. Build the column sequence (§5) and the row list: the board's `members`,
   ordered by `rowOrder`, then grouped by the board's `rowGroups` in
   `rowGroupOrder`.
5. For each card resolve: note (by `noteUid` → `uid`), character (by `rowId`),
   and the span of units from `colStart` to `colEnd`.
6. Produce the story **in column order**. For each column: its level path
   (e.g. *Part One › Chapter 3*), `label`, `summary`, column note, then each card
   in it, in row order: *character — card title (status)*, plus the note body.
   A spanning card belongs to every column it covers; mention it once, at its
   start, with "through <end column>".
7. Then, per character: their note, and their cards in column order on every
   board they are on — that's their arc, across books. **Gaps** (columns with no card for a character) are often
   deliberate; say so rather than "filling them in".
8. List loose notes (no card) separately.

A compact digest is a good thing to produce first and keep in your context, e.g.

```text
PART ONE: CASTLE DRACULA
  Ch 1 — The Borgo Pass  (3–5 May · Bistritz)
    Jonathan Harker: Travels to the castle [✅]
    Count Dracula: Drives the calèche himself [🌓]
```

When answering questions, cite things by their **label/name/title**, not ids.

## 11. Making small edits safely

You may make small edits when the author asks. The app re-reads files on disk
when they change, so edits show up even while it is open. Still, ask the author
to **not edit the same card in the app at the same time** — or close the app.

**Always:**

- Keep the file format: YAML frontmatter between `---` lines, then the body;
  JSON with 2-space indent and a trailing newline.
- **Quote** YAML strings that start with `#` (colours — otherwise YAML reads
  them as a comment), that look like dates or numbers (`'2026-08-16'`,
  `'1870'`), or that contain `: ` (`'Part One: Castle'`).
- Leave unknown frontmatter keys in place, on every kind of file.
- Keep ids, filenames and `uid`s as they are. Ids are what everything points at.
- Re-read a file right before you change it; change only what you were asked to.

**Never:**

- Change or duplicate a note's `uid`, or a card's `noteUid`, unless you are
  creating a new card.
- Rename a file. Cards are safe (they use `uid`), but `[[wiki-links]]`,
  `related:`, `rowId`, `parent`, `father`/`mother`/`spouse`, `places`, `members`,
  `rowOrder`, and presets all use ids or filenames and will break.
- Touch `.zn-story-line-backup-*` folders, or change `schemaVersion`.
- Put a card on a column group id — only timeline unit ids are valid columns.

### Common edits

| Task | What to change |
|---|---|
| Rewrite a scene / card text | Note's body, and/or `title` (keep it one short line — it is the card). |
| Set a scene's progress | Note's `status:` to an id from §8. Remove the line for "no status". |
| Set where a card happens | Note's `places:`, a list of ids from `places/` (usually one). Remove the key for no place. |
| Add a place | New `<project>/places/<slug-of-name>.md` with `id` (= filename stem), `type: place`, `name`, optional `icon`. The name must not be in use already. |
| Add a quick reminder to a card | Note's `hover:` — a sentence or two of plain text. Remove the line for none. |
| Turn a card into an image card | Put the picture in the project's `assets/` folder and set the note's `image: assets/<file>`. Remove the line to make it a text card again. |
| Move a card | In `board.json`, change its `rowId` and/or `colStart`/`colEnd`. `colStart` must not come after `colEnd` in the column sequence; `rowId` must be in `members`. |
| Delete a card | Remove it from `cards[]`. Leave the note file unless asked to delete it too. |
| **Add a card** | (1) Create `notes/<slug-of-title>.md` (if the name is taken, add `-2`, `-3`…) with a **new** `uid` `n_` + 8 random lowercase hex digits, unique on the board, `title`, `boards: [<boardId>]`, `created: '<today>'`. (2) Append `{ "id": "card-<8 random hex>", "noteUid": "<that uid>", "rowId": …, "colStart": …, "colEnd": … }` to `cards[]`. |
| Edit a chapter/scene note | Body of `timeline/<id>.md` or `colgroups/<id>.md`. |
| Rename a chapter | Its `label` (keep the `id` and filename). |
| Add a column | New `timeline/<slug>.md` with `id` (= filename stem), `label`, `order`, optional `parent`. To insert between siblings, renumber the siblings' `order` (1, 2, 3…). |
| Move a story-structure beat | In `board.json` → `structures`, the beat's `colStart`/`colEnd` (timeline unit ids; `colStart` not after `colEnd`), and `startAt`/`endAt` (0–100) only for a start or end part-way into a column. Rename it with `label`. |
| Delete a column on a board with a structure | As Zyx Plot does, never delete a beat: in **every** entry of `structures`, a beat whose `colStart` or `colEnd` is that column moves that end to the next column of its span (dropping that end's `startAt`/`endAt`); a beat on that column only moves to the next column (the one before, at the end of the book). |
| Add a character | New `<project>/characters/<slug>.md` (unique across the whole project) with `id`, `type: character`, `name`, `colour: '#RRGGBB'`; then add the id to `members` and `rowOrder` in the `board.json` of each board it should be a row on. |
| Put an existing character on another board | Add its id to that board's `members` and `rowOrder`. Don't copy the file. |
| Set a row's group | That board's `rowGroups`: `"<characterId>": "<label>"`; add the label to `rowGroupOrder` if it is new. |

After any edit, re-check: every card's `noteUid` matches exactly one note `uid`;
every `rowId` is a character in that board's `members`; every
`colStart`/`colEnd` is a timeline unit id on the same board.

# 10. Story structure

[← Places](09-places.md) · [Tutorial home](HOME.md)

Many stories follow a known shape. In the **Hero's Journey** the hero leaves the ordinary world, is tested, and comes back changed. **Save the Cat** splits a story into 15 beats, from the *Opening Image* to the *Final Image*. Zyx Plot can draw one of these shapes over your board, so you can see where each beat falls among your own chapters.

A structure is only a **guide**. Your cards don't have to fit it, and nothing checks them against it. You move the beats to where they happen in your story.

This chapter works in the example, **Zyx Stories**, on the board **Thettana**.

## Choose a structure

1. Right-click the board tab **Thettana** → **Edit board…**. (On a board with no structure, **👀 → Story structure…** opens it too.)
2. Under **Story structure**, pick **Save the Cat (15 beats)**.
3. Press **Save**.

![Save the Cat on the board](images/10-structure.png)

Two thin rows appear above the Manuscript row:

- **The Beats row:** the 15 beats, each placed where it usually falls in a book. The *Catalyst* comes about a tenth of the way in, the *Midpoint* halfway. With 15 shorts, the *Catalyst* lands on **Status Report**.
- **The Acts row** above it, named after the structure: *Act 1*, *Act 2A*, *Act 2B* and *Act 3*. Each act runs from its first beat to its last, so it follows its beats when they move.
- **Rest the mouse on a beat** to read what it is for. On an act, you see its beats.
- Each act has its own colour, and its beats are a lighter shade of it.

## Move a beat

Aeri's world is knocked off course in *Summon*, when Senkor calls her in, not in *Status Report*. Move the beat there:

1. Drag **Catalyst** one column to the right, onto **Summon**.

The beat moves and keeps its length. A few things to know:

- **Drag a beat's left or right end** to make it longer or shorter. Beats snap to tenths of a column, so a beat can start part-way into a chapter.
- **Right-click a beat → Position…** to type exactly where in its column it starts and ends.
- Beats can overlap, like *B Story* inside *Fun and Games*. Overlapping beats sit one above the other.

**Right-click a beat** for its menu:

| Item | Does |
| --- | --- |
| Rename… | Call the beat what your story calls it, such as *Inciting incident* |
| Edit hint… | Change what you read when the mouse rests on the beat |
| Position… | Where in its first and last column the beat starts and ends |
| Remove from row | Take the beat off the board. **Place beat…** brings it back |

**Right-click the row's name, an act or an empty cell** for the row's menu:

| Item | Does |
| --- | --- |
| Place beat… | Put back a beat that isn't on the board, where it usually falls |
| Spread beats | Put every beat back where it usually falls. Names and hints are kept. It asks first if you moved any |
| Change structure… | Open **Edit board…** |
| Hide | Hide the rows on this board, as **👀 → Story structure** does |

## Try another structure

1. Right-click the board tab → **Edit board…** → **Hero's Journey (12 stages)** → **Save**.

The Hero's Journey's 12 stages take the place of Save the Cat's beats, in three acts: *Departure*, *Initiation* and *Return*.

2. Open **Edit board…** again. Save the Cat now reads **Save the Cat (15 beats) · your changes kept**. Pick it.

![Edit board, with the structure you changed](images/10b-edit-board.png)

3. Press **Save**. The *Catalyst* is back on **Summon**, where you put it.

Each structure you use on a board is kept with your changes, so you can try one and come back to the other.

- **Reset…**, next to the dropdown, forgets your changes to the chosen structure on this board, after asking. Its beats are spread afresh when you press **Save**.
- **None** hides the rows. The structures you used are kept for when you choose one again.
- **👀 → Story structure** hides the rows on this board, and shows them again.

## When the chapters change

- **A chapter added inside a beat** makes the beat longer. Beats never move by themselves: after adding many chapters, **Spread beats** spreads them again.
- **Deleting a chapter** never deletes a beat. A beat whose first or last chapter goes moves to the next chapter of its span. A beat on that chapter only moves to the next one.

## For a new story

- **A new project:** the **New Zyx Plot project** window has a **Story structure** choice. The first board shows it, and new boards start with it.
- **A new board:** the **New board** window offers the same choice, set to the project's default.
- **Settings → Default story structure** sets the project's default. When you change it, Zyx Plot offers to show it on the boards that have none yet; boards that already chose a structure, or went back to None, keep theirs.
- A new board has no columns yet, so its beats wait. Add your chapters, then right-click the Beats row → **Spread beats**.

## Where it is kept

In the board's `board.json`: `structures` holds every structure used on the board, with your changes, and `structure` says which one is shown. The project's default is `defaultStructure` in `project.json`.

## What next

- Start your own story: **Zyx Plot: Create project…**, or right-click a folder → **New Zyx Plot project here…**.
- Keep [the tools](tools.md) at hand: every button, menu and command.
- Found a problem or have an idea? Open an [issue on GitHub](https://github.com/kapilsharma/ZyxPlot/issues).

[← Places](09-places.md) · [Tutorial home](HOME.md)

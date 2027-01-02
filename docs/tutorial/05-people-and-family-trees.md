# 5. People and family trees

[← Compare with the example](04-the-example-board.md) · [Tutorial home](HOME.md) · Next: [Time →](06-time.md)

This chapter works in the example, **Zyx Stories**.

## The Characters tab

Press the **Characters** tab. It has three columns:

- **On the left, the cast:** everyone in the project. The **Show filters** button beside the heading opens a search box, filters and sorting, and hides them again; Zyx Plot remembers which. While a filter is on, the button stays coloured. The filters are **Whole project**, **On this board** (the board you came from), **On a tree**, and **Reference** (on neither: someone you keep notes on).
  **Sort by** and **then by** order the list: by name (the default), or by group, role, family, species, gender, age, born, died, row type or any custom field, with a heading for each group or family. Zyx Plot remembers the choice for the project.
- **In the middle, the form** of the person you click: name, colour, row type, role, age, species, group, tags, and the family fields below.
- **On the right, their note.** **Write a note** (or **Edit note**) opens the character's file as an ordinary Obsidian note.

Click **Kenera**. His **Species** is `Dragon`. Anything the form has no field for goes under **Custom fields**: press **+ Field** and type a key and a value, such as `home` and `Thettana`.

**+ Add** makes one new character, and **+ Add multiple** pastes many, as in chapter 2. A character belongs to the project, not to one board: every board can show them.

## Row types

The form's **Row type** says what a row is:

- **Character**: a person. Only people go on family trees.
- **Plot (planning thread)**: a thread of the story, such as the mystery or the stakes. Plot rows sit above the characters.
- **Calendar (periods)**: eras, books or wars, drawn as thin bars at the top of the board (chapter 6).

In the example, **Plot**, **Visok Calendar** and **Earth Calendar** are the rows of the World board.

## Families

A person's **Family** is its own field. Zyx Plot never guesses it from the name: **Olwen Drask** is one dragon's name, not "Olwen of the Drask family". A woman who took her husband's name can stay in the family she was born in.

In a person's form, **Family** lists the project's families. Choose one, or **Add new…** and type its name. Each family gets its own colour on the family tree.

## Parents and partners

The family tree is drawn from each person's **Father**, **Mother**, **Spouse** and **Children**, in their form.

In the stories, Kenera is Aeri's hatch brother: they hatched together, children of **Ootana** and **Reni**. The example has the whole family filled in:

1. Click **Aeri** and look under **Family tree**: **Family** is **Seer**, **Father** is **Ootana** and **Mother** is **Reni**.
2. Click **Kenera**. He has the same father and mother, so Zyx Plot knows they are brother and sister. **Tini**, their older sister, has the same parents too.
3. Click **Ootana**. His **Spouse** is **Reni**, and his own parents are **Marvaana** and **Sumi**.

To add a family of your own, press **+ Add**, type a name, and pick the **Father**, **Mother** or **Spouse** in the form. This puts the person in the project only, not on a board: Ootana, Reni, Marvaana, Sumi and Tini have no rows on the example's boards.

**Born** and **Died** take a date (`1984-06-12`), a year (`85000 BC`), or a year in the project's own calendar (`8327 VC`, chapter 6). The form shows what you typed in every calendar.

## A family tree

Press the **Family** tab. The example has two trees, each on its own tab: **Everyone** and **FreeFlowing**. Press **FreeFlowing**:

![Aeri's family tree: Marvaana and Sumi at the top, then Ootana and Reni, then Tini, Aeri and Kenera](images/05-family-tree.png)

Marvaana and Sumi are joined as a couple, with a line down to their son Ootana. He and Reni have a line down to Tini, Aeri and Kenera. Someone with a **Family** shows it after their name here: **Aeri Seer**.

To make a tree of your own:

1. Press **+** next to the trees' tabs. In a project with no tree yet, press **Create the first tree** instead.
2. In **New family tree**, type a name, such as `My tree`. Leave **Layout** on **Free-flowing**, and press **Create**.

The new tree shows everyone in the project.

On the tree:

- **Drag** a person to move them, and **click a line** to bend it.
- **Move several people together:** hold **Shift** and drag a rectangle over them, or **Shift** + click each one. Then drag any one of them, and they all move.
- **Select a family:** right-click a person → **Select…** → **Spouse**, **Children**, **All descendants** (with their spouses), **Whole family** (the same **Family**) or **Everyone to the right**. The person you clicked is always included. On someone already selected, it adds to the selection.
- **Make room for a new person:** right-click the first person who should move → **Select…** → **Everyone to the right**, then drag them to the right.
- **Hand** and **Select**, in the corner of the tree, do the same without the keyboard, on a phone too: in **Select**, drag a rectangle or tap people; **Hand** moves around again. **Esc**, or a click on an empty spot, clears the selection.
- **Undo move** appears there after a move, and puts it back. It undoes the last move only, and goes away once you change something else on the tree.
- **Click a person** to trace their parents.
- **Ctrl** + scroll (**Cmd** on a Mac) zooms; **double-click** an empty spot fits the tree to the window.
- **+ Add person** puts someone on the tree. Click a person, then **Remove from this tree** takes them off this tree only.
- **Tree settings**: who the tree is **Centred on**, and how many generations up and down it follows. A tree of one side of a family, say.
- Trees belong to the project, so every board shows the same ones.

Under each name, the tree shows the birth year in the project's own calendar when it is a whole year there: Aeri, born `8325 VC`, shows **b. 8325 VC**. Any other year shows in Gregorian (`85,000 BC`, `1984`).

### A timeline tree

Press the **Everyone** tab. This tree is a **timeline**: birth years run down the side. To see everyone at once, set **Years per row** to **100**, then double-click an empty spot. Zoom in to read the names:

![The Everyone tree on a timeline, with a ruler of years on each side](images/05b-timeline-tree.png)

To make one, choose **Timeline** as the **Layout** of a new tree, or press **Convert to timeline** on a free-flowing one. Converting can't be undone, so try it on a copy: right-click the tree's tab → **Duplicate…**. On a timeline:

- Everyone is placed by their birth year, BC and calendar years included. There is a ruler of years on each side.
- **Each ruler counts in its own calendar.** The list at the top of a ruler picks it: **AD/BC**, or one of the project's calendars by its short name, such as **VC**. At first the left ruler shows the project's first calendar, and the right one its second, or AD/BC if it has only one. Zyx Plot remembers the choice for each tree on this device.
- **The dates under the names** follow the left ruler. A date from before that calendar's year 1 shows in AD/BC.
- A long empty stretch of years, such as thousands of years between two branches of a family, folds into a hatched band marked **≈**, so the whole tree fits on one screen.
- Someone without a birth year has a dashed border: they are placed by generation, not on the year axis.
- Dragging moves people only sideways, as their birth year sets their height. Someone without a birth year moves freely.

[← Compare with the example](04-the-example-board.md) · [Tutorial home](HOME.md) · Next: [Time →](06-time.md)

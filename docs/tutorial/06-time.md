# 6. Time

[← People and family trees](05-people-and-family-trees.md) · [Tutorial home](HOME.md) · Next: [Links and notes →](07-links-and-notes.md)

Columns put the story in order. Dates say when things happen: in years, in your world's own calendar, with gaps of a few days or of a hundred thousand years. This chapter works in the example, **Zyx Stories**.

## Your story's own calendar

The dragons of Thettana count years from the day they arrived: year 1 of the **Visok Calendar** (`VC`) began in 376640 BC. And a Visok year lasts twenty Earth years.

Press **Settings** and scroll to **Calendars**. The example has one:

| Name | Short | Year 1 starts | Earth years per year |
| --- | --- | --- | --- |
| Visok Calendar | VC | 376640 BC | 20 |

**+ Calendar** adds another. Every calendar starts at its year 1 (there is no year 0), and only Gregorian goes back past its start, as BC. A Visok year of twenty Earth years counts in steps of 0.05: `8327.5 VC` is halfway through year 8327.

Zyx Plot always saves dates as Gregorian years, and works out every other calendar from them. Try it: run **Zyx Plot: Convert a date…** and type `8327.5 VC`. It shows the same year in every calendar: `210110 BC`.

## The World board and its timeline band

Press the board tab **World**:

![The World board](images/06-world-board.png)

- **Earth Calendar** and **Visok Calendar** are **calendar rows**. They sit at the top of the board as thin bars, one per period: the **timeline band**. Each bar shows its date, and resting the mouse on it shows it in every calendar.
- **Plot** is a plot row: what happens in the world, from *Dragons reached Thettana* to *Book 1*.
- **📍 Places**, at the very top, is empty here: no card on this board has a place yet. Chapter 9 is about places.
- The columns are the world's history: the arrival, then **Thettana** (the short stories), then **Zoey Nyxx** (the novels).

To make a calendar row in your own project: in a row's form, set **Row type** to **Calendar (periods)**.

## Date a card

Back on the **Thettana** board:

1. Right-click Aeri's card **She first find the issue, stars will collide** → **Set date…**.
2. In **Date**, type `8327.5 VC`. As you type, the window shows the date in every calendar.
3. Press **Save date**.

Rest the mouse on the card: the tip gives the date in Gregorian and in VC, and Aeri's age then, because her form says when she was born. For a stretch of time, fill in **End** too. A `~` in front means "about": `~8327 VC`.

To see dates under the card titles: right-click the board tab → **Dates on cards…** and tick **Visok Calendar**.

**Warnings, never blocks.** If a date falls before a character was born, after they died, or out of order with the columns, a notice says so, and the date is saved anyway: a memory or a prophecy can be meant.

## Date a column

On the **World** board, right-click the column header **Act 1 Short Stories** → **Set date…**, type `8327.5 VC`, and press **Save date**.

A **Dates row** appears at the very top of the board, with each dated column's date. A column's date is a check, not a rule: a card dated outside its column gets a notice, and cards never take their column's date.

## Plot on earlier events

A bar on a calendar row can depend on another: the short stories only happen because the dragons arrived.

1. On the **World** board, right-click the **8327.5** bar in **Visok Calendar** → **Depends on…**.
2. Tick **1 VC**, and press **Save**.

An arrow runs from the end of **1 VC** to the start of **8327.5**. If a bar starts before what it depends on has ended, the arrow is red and dashed. It never stops you: it shows what to check.

A bar can also start and end part-way into a column: drag either end, or right-click it → **Position…**.

**👀** in the toolbar hides the Dates row, the calendar rows or the depends-on lines on a board.

## The calendar view

On the **World** board, press **🗓**. The board is drawn with time to scale, like a Gantt chart:

![The calendar view](images/06b-calendar-view.png)

- Each dated card is a bar from its date to its end, or a point for a single year. Cards without a date wait under **Not dated**.
- Long empty stretches fold into a hatched mark that says how many years it hides. **⚙** chooses which calendars get a ruler, and how stretches fold.
- **Drag** a card to move it in time, or drag either end of a bar to change its date. Click an empty spot in a row to add a card dated there.
- **−**, **Fit** and **+** zoom. A character with **Born** and **Died** gets a faint bar for their life.

Press **🗓** again to go back to the grid.

[← People and family trees](05-people-and-family-trees.md) · [Tutorial home](HOME.md) · Next: [Links and notes →](07-links-and-notes.md)

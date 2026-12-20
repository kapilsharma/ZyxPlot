# 2. Characters and chapters

[← Your first project](01-first-project.md) · [Tutorial home](HOME.md) · Next: [Cards →](03-cards.md)

A board needs rows and columns before it can hold cards. You could add them one at a time with **+ Row** and **+ Column**, but for a whole cast or a whole outline it's quicker to paste a list.

## Name the column levels

Thettana: The Great Exodus is a series of short stories, grouped in acts. So the columns have two levels: **Act**, and inside it **Short**.

1. Press the **Settings** tab at the top. The **Project settings** window opens.
2. Under **Column levels** there is one level, **Level 1**, shown as `Chapter`. Press **+ Level above**.
3. Type `Act` in **Level 1** and `Short` in **Level 2**.
4. Press **Save project settings** at the bottom.

You should see the tab **Chapters** renamed **Shorts**. The cards will sit on the last level, the shorts; the acts group them.

> A plain list of chapters needs only one level. A long novel might use three: `Part`, `Chapter`, `Scene`. Zyx Plot allow infinite levels in columns, but don't recommend a lot. You will need more space for actual cards, not column headings.

## Paste the outline

1. Open the command palette (**Ctrl+P**, or **Cmd+P** on a Mac) and run **Zyx Plot: Add multiple columns (paste an outline)…**. You can also press **+ Add multiple** in the **Shorts** tab.

   The window **Add multiple acts** opens.

2. Paste this outline. Each short is indented by four spaces (or a tab) under its act:

   ```text
   The Great Exodus
       The Last Calculation
       Status Report
       Summon
       Promotion
   ```

   Under the box it says **Will add 1 Act, 4 Shorts.** If a line can't be read, it says which one and why.

3. Press **Add**.

You should see the act **The Great Exodus** across the top of the board, with its four shorts under it. The ▾ in front of the act folds it.

## Paste the characters

1. Run **Zyx Plot: Add multiple rows (paste)…**, or press **+ Add multiple** in the **Characters** tab.
2. Paste these lines:

   ```text
   Name, Species
   Aeri, Dragon
   Kenera, Dragon
   Senkor, Dragon
   ```

   The first line names the columns. Under the box, each column shows what it fills: `Name → name`, `Species → species`. Then: **3 characters will be added.**

   You can paste straight from a spreadsheet too. A column Zyx Plot doesn't know (say `Hometown`) becomes a custom field.

3. Press **Add**.

You should see three rows, each with its own colour:

![The board with its rows and columns](images/02-rows-and-columns.png)

## Change a character

Aeri's details aren't all in the paste. Add when she was born:

1. Press the **Characters** tab. On the left is everyone in the project; click **Aeri**.
2. Her form opens in the middle. In **Born**, type `210160 BC`.
3. Press **Save**.

The form also sets her **Colour**, her **Group** on this board (chapter 4), her **Family** (chapter 5) and any custom field. Press **Boards** to go back to the board.

## Arrange the rows and columns

Try these on the board:

- **Reorder a row:** drag its name up or down.
- **Widen the names:** drag the right edge of the name column.
- **Hide a row:** right-click its name → **Hide row**. It's listed under **Hidden:** in the toolbar; cross it there to bring it back.
- **Hide a column:** right-click its header → **Hide** and its name.
- **Fold the act:** press ▾ in front of **The Great Exodus**, then ▸ to open it again.
- **Reorder columns** in the **Shorts** tab: drag a short, or use ↑ and ↓.

Hiding only changes what the board shows. Nothing is deleted.

[← Your first project](01-first-project.md) · [Tutorial home](HOME.md) · Next: [Cards →](03-cards.md)

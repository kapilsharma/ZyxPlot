# 9. Places

[← Export, phone and AI](08-export-phone-ai.md) · [Tutorial home](HOME.md)

A board says **who** (rows) and **when** (columns). Places add **where**: Aeri's home, the library, Senkor's office. Once cards have a place, you can ask the board what happens there.

This chapter works in the example, **Zyx Stories**. If you made your copy before Zyx Plot 2.5.0, it has no places: run **Zyx Plot: Create example project…** again for a new copy.

## See the places

1. Open the **Places** tab.
2. Click **Senkor's office** in the list.

![The Places tab](images/09-places.png)

- **On the left, the list:** each place with its icon, and the number of cards that happen there, on all the project's boards.
- **In the middle, the form:** the place's **Name** and **Icon**. The icon is an emoji of your choice; a place without one shows 📍.
- **On the right, its note:** what the place looks like, who may enter, what is hidden there. **Write a note** opens it as an ordinary Obsidian note.

Places belong to the project, so all its boards share them. **+ Place** adds one. Two places can't have the same name.

Now go back to the **Boards** tab, to the board **Thettana**. The card *Summoned by Senkor* shows 📲, the icon of Senkor's office. Rest the mouse on the card to read the place's name.

## Give a card a place

Senkor is in the same scene, but his card has no place yet.

1. Right-click Senkor's card **Asked to review data of last 7 years** → **Place…**.
2. Pick **📲 Senkor's office**.

The card shows 📲 too.

## The Place row

Look at the top of the board, under the column names: the **Places** row. Each cell names the places of the cards in that column, so you can read where the story goes without opening a card. In the column of *Summoned by Senkor* it now reads **📲 Senkor's office**.

![The Place row](images/09c-place-row.png)

- **Rest the mouse on a cell** to see which card is where, such as *Summoned by Senkor (Aeri)*.
- When the cards of one column happen in different places, the cell lists them all: *🏠 Home, 📚 Library*.
- A cell is empty when no card in its column has a place.
- **You can't edit the row.** It is worked out from the cards: to change it, change a card's place.
- It counts only the cards you see, so hiding a row or filtering changes it too.
- The row is there only on a board where some card has a place. **👀 → Place row** hides it on that board, and shows it again.

If the place doesn't exist yet, make it from the same menu. Scroll right to the last act:

1. Right-click Aeri's card **Presentation in council meeting** → **Place…** → **New place…**.
2. Name it `Council hall`, give it the icon 🏛️, and press **Create**.

The place is created and added to the card in one go. You will find it in the **Places** tab, with 1 card.

A few things to know:

- A card can happen in several places: a chase through the library and out to the office. In **Place…** the card's places are ticked; pick another to add it, or a ticked one to take it off. **No place** takes them all off.
- With several places a card shows one **🗺️** instead of their icons, as there is little room; rest the mouse on it to read them all. The filter keeps such a card while any of its places is ticked.
- With notes opened as a **Popup**, the popup has a place button too, with the same list.
- Manuscript cards have no place: they are about the text, not about what happens in the story.

## What happens there?

1. Press **🔍** in the toolbar, then **Place** in the filter bar.
2. Press **Clear** in the list, then tick **📲 Senkor's office**.

![Only the cards in Senkor's office](images/09b-place-filter.png)

Only the cards in Senkor's office are left, plus the Manuscript row, which this filter leaves alone. Read them from left to right: that is the story of one room.

Tick only **No place** instead to find the cards you haven't placed yet. **Clear filters ✕** brings everything back.

The filter works in the calendar view too, and a spreadsheet export follows it when **Only what the board shows** is on. To read the places in an exported file, turn on **Include places** in the export window.

## Rename or delete a place

- **Rename** it in the Places tab: change the name and press **Save**. Its cards follow.
- **Delete** it with the button in its form, or right-click it → **Delete…**. Zyx Plot first tells you how many cards happen there. The cards stay on the board, without that place, and the place's note goes to the trash.

## Where it is kept

Each place is a note in the project's `places/` folder, such as `places/senkor-s-office.md`. A card names its place in its own note's Properties, as `places`.

## What next

- Start your own story: **Zyx Plot: Create project…**, or right-click a folder → **New Zyx Plot project here…**.
- Keep [the tools](tools.md) at hand: every button, menu and command.
- Found a problem or have an idea? Open an [issue on GitHub](https://github.com/kapilsharma/ZyxPlot/issues).

[← Export, phone and AI](08-export-phone-ai.md) · [Tutorial home](HOME.md)

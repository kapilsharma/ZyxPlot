# 7. Links and notes

[← Time](06-time.md) · [Tutorial home](HOME.md) · Next: [Export, phone and AI →](08-export-phone-ai.md)

Your plot doesn't live apart from the rest of your vault. Link to it from your writing notes, your world notes, your to-do list.

## Link to the project

Every project has a link file beside its folder: `Zyx Stories.zyxp` for `Zyx Stories`. In any note, type:

```text
[[Zyx Stories.zyxp]]
```

Click the link and the project opens on its board. **Ctrl**+click (**Cmd** on a Mac) opens it in a new tab.

## Link to a board, a card or a character

Add `#` parts after the link file's name: `[[Zyx Stories.zyxp#Board#Item#Heading]]`. Each part is optional from the right.

| Link | Opens |
| --- | --- |
| `[[Zyx Stories.zyxp#World]]` | the board **World** |
| `[[Zyx Stories.zyxp#Thettana#card:Gets Promoted]]` | the Thettana board, scrolled to the card **Gets Promoted**, which is selected: outlined, its row name and column header marked |
| `[[Zyx Stories.zyxp#Thettana#chapter:The Leak]]` | the Thettana board, scrolled to the short **The Leak** |
| `[[Zyx Stories.zyxp#Thettana#character:Vaeli]]` | Vaeli, in the Characters tab |
| `[[Zyx Stories.zyxp#Thettana#card:Gets Promoted#Aftermath]]` | the card, and its note at the heading **Aftermath** |

Names are matched ignoring case and extra spaces. If part of a link isn't found, Zyx Plot opens as much as it can and says what's missing.

## Writing beside the board

A common way to work: the board in one tab, the note you are writing in another beside it. When the project's board is already open, a link clicked in your note uses that board instead of opening a second one:

- **The board** scrolls to the card and selects it.
- **Your note's tab** opens the card's note (at the heading, if the link names one), so you read it where you clicked. A link to a chapter or a character opens its note there too.
- A link to just the project or a board switches the open board, and your tab stays on your note.

The card whose note you are editing stays **selected** on the board: outlined, with its row name and column header marked, as a spreadsheet marks the headings of the selected cell. It follows whichever card note you are in, and clears when you edit a note that isn't on the board.

## Let Zyx Plot write the link

You don't have to type them. Right-click a card, a row's name, a column header, a board tab, a character in the Characters tab, or a person on a family tree:

- **Copy path** copies a link such as `[[Zyx Stories.zyxp#Thettana#card:Gets Promoted|Gets Promoted]]`. Paste it into any note.
- **Copy path to heading…** asks which heading of the item's note, and links to it.
- **Copy web link** copies an `obsidian://zyxplot?…` link, which opens the project from a browser, a bookmark or another app.

Obsidian doesn't update these links when you rename a board or a card. Copy the link again after a rename.

## Card notes are ordinary notes

Everything you know about Obsidian notes works on cards:

- **Search** finds text in card notes. **Tags** and **backlinks** work. The graph view shows them.
- **Edit them anywhere**: in the note's own tab, in Properties, even from another app. The board follows.
- **Rename the file** if you like: each card note keeps a `uid` in its Properties, so the board still finds it. When you copy a card note's file by hand, delete the `uid` line in the copy.

## Pictures in notes

Paste or drag a picture (or a PDF) into a card note, and Zyx Plot saves it in the board's `assets/` folder and links it as `![](assets/picture.png)`. A pasted screenshot is named after the date and time. Notes outside a project follow your Obsidian attachment settings as usual.

[← Time](06-time.md) · [Tutorial home](HOME.md) · Next: [Export, phone and AI →](08-export-phone-ai.md)

# Zyx Plot

Visual story planning inside: a **characters × timeline** plot grid, with family trees and notes.

Zyx Plot is the Obsidian version of [ZN Story Line](https://github.com/kapilsharma/StoryLine). A project is a plain folder of Markdown and JSON, and **the same folder opens in both apps**.

> Zyx (pronounced *Ziks*) is one of the nicknames of [Zoey Nyxx](https://zoeynyxx.com), the lead character of Kapil Sharma's novels.

## Status

Early development. See the docs vault (`../ZyxPlotDocs`, `Status.md`) for progress.

## Development

```bash
npm install
npm run dev        # watch build; copies into the vault named in .obsidian-plugin-dir
npm run build      # type-check + production build
npm test           # unit tests (Vitest)
npm run lint
```

`.obsidian-plugin-dir` (git-ignored) holds the plugin folder of the test vault, e.g.
`../ZyxPlotDocs/.obsidian/plugins/zyx-plot`.

Code layout:

- `src/storyline/`: code copied from StoryLine, in StoryLine's layout. See [SYNC.md](SYNC.md).
- `src/core/`: Zyx Plot logic with no Obsidian dependency (unit-tested).
- `src/plugin/`: the Obsidian plugin (views, commands, settings).

## License

MIT © Kapil Sharma

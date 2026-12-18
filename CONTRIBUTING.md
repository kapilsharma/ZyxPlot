# Contributing to Zyx Plot

Thanks for your interest in Zyx Plot. Bug reports, ideas and pull requests are all welcome.

## Reporting a bug or asking for a feature

Open an [issue](https://github.com/kapilsharma/ZyxPlot/issues). For a bug, please include:

- your Zyx Plot and Obsidian versions, and your platform (Windows, macOS, Linux, Android, iOS);
- the steps that cause it, what you expected and what happened;
- a screenshot, or errors from the developer console (Ctrl+Shift+I / Cmd+Option+I), if there are any.

If you can, share a small example project folder that shows the problem. Leave out anything private.

## Before you write code

Every change starts from an issue. For anything bigger than a small fix, comment on the issue first so we can agree on the approach before you spend time on it.

## Setting up

You need Node.js 22 (the version CI uses) and a **test vault**. Never develop in a vault that holds real writing.

```bash
git clone https://github.com/kapilsharma/ZyxPlot.git
cd ZyxPlot
npm install
```

Put the path of the test vault's plugin folder on the first line of `.obsidian-plugin-dir` (git-ignored), for example `../MyTestVault/.obsidian/plugins/zyx-plot`. Then:

```bash
npm run dev        # watch build, copied into the test vault on every change
```

Turn on **Zyx Plot** in the test vault and reload Obsidian after each build. The README's [Development](README.md#development) section lists every command.

## Checks before a pull request

```bash
npm run lint
npm run test:unit  # on Windows, run from PowerShell or cmd, not Git Bash
npm run build
```

CI runs these three on every pull request. If your change touches the UI, please also run `npm run test:e2e`, which drives the plugin in a real Obsidian (see the README).

Add or update tests for the behaviour you change: unit tests in `tests/zyx/` for Zyx Plot code, `tests/storyline/` for the data layer.

## The file format

Zyx Plot writes the same project files as the ZN Story Line desktop app, which still reads them to publish novels as websites. Changing how projects are stored (files, folders, frontmatter keys, JSON shape, `schemaVersion`) needs a matching StoryLine change, so please say so in the issue first. [ORIGIN.md](ORIGIN.md) explains the rule and where the code under `src/storyline/` came from.

> **Important rule: schema changes**
>
> Zyx Plot follows semantic versioning, and each major version has one `schemaVersion`:
>
> | Zyx Plot | StoryLine | schemaVersion |
> |---|---|---|
> | 1.x | 2.x | 4 |
> | 2.x | 3.x | 5 |
>
> - Within a major version, only add optional keys or files that older versions of the same major can ignore.
> - A new `schemaVersion` is rare and always means a new major version of both Zyx Plot and StoryLine.
> - Every schema change comes with an automatic migration, a prompt before it runs, and a backup (`.zn-story-line-backup-v<old>/`). An older Zyx Plot opens a newer project read-only.

## Code style

- Plain TypeScript and the Obsidian API. No UI framework.
- Logic that doesn't need Obsidian goes in `src/core/` so it can be unit-tested. Plugin code (views, commands, settings) goes in `src/plugin/`.
- Follow Obsidian's [plugin guidelines](https://docs.obsidian.md/Plugins/Releasing/Plugin+guidelines). `npm run lint` checks many of them.
- User-facing text uses sentence case and plain words.

## Pull requests

- One issue per pull request. Use a branch, not `main`.
- Start the commit message with the type and issue number, for example
  `fix(#51): card title clipped on mobile` or `feat(#25): …`.
- Don't change version numbers. They are set when a release is made.
- Describe what changed and how you tested it. Add screenshots for UI changes.

## License

By contributing, you agree that your contributions are released under the project's
[MIT license](LICENSE).

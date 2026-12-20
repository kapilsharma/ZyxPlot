# Zyx Plot e2e test vault

The end-to-end tests (`npm run test:e2e`) open a fresh copy of this vault in a
sandboxed Obsidian. Your own vaults and Obsidian settings are never touched.

`Dracula/` is a copy of StoryLine's `examples/dracula` project. Update it from
StoryLine when the schema changes, then put back the two Zyx Plot additions
that make it a current Zyx Plot project:

- `"familiesFromNames": true` in `Dracula/project.json`, so opening it doesn't
  run the one-time family upgrade (#108);
- `Dracula.zyxp`, the project's link file (#28), beside the folder.

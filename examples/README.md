# Examples

## `basic`: interactive demo

[Open it in StackBlitz](https://stackblitz.com/github/Arsalan-Khan17/vue-autosave/tree/main/examples/basic), or run it on your computer:

```sh
npx degit Arsalan-Khan17/vue-autosave/examples/basic vue-autosave-demo
cd vue-autosave-demo
npm install
npm run dev
```

It uses the published `vue-autosave` package and a simulated API, so no server is needed.

## `recipes`: copy-and-paste code

| File | Shows |
|---|---|
| [`DraftEditor.vue`](recipes/DraftEditor.vue) | A complete form with status, error message and retry |
| [`LoadThenEdit.vue`](recipes/LoadThenEdit.vue) | Loading data before auto-save starts |
| [`useLeaveGuard.ts`](recipes/useLeaveGuard.ts) | Saving before navigation and warning about unsaved changes |
| [`PausableSettings.vue`](recipes/PausableSettings.vue) | Letting people turn auto-save off and on |
| [`versionedSave.ts`](recipes/versionedSave.ts) | Detecting changes made in another tab or by another user |

The same code appears in the main [README](../README.md). A test keeps them identical.

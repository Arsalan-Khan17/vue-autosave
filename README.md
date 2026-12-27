# Vue AutoSave

[![CI](https://github.com/Arsalan-Khan17/vue-autosave/actions/workflows/ci.yml/badge.svg)](https://github.com/Arsalan-Khan17/vue-autosave/actions/workflows/ci.yml)

Reliable, race-safe auto-save for Vue 3 forms. `useAutoSave` deep-watches a reactive object or ref, snapshots JSON-compatible data, debounces changes, and guarantees that only one save request runs at a time.

## Install

```sh
npm install vue-autosave
```

Requires Vue `^3.4.0`. The package is ESM-only, has no runtime dependency besides its Vue peer, and is safe to import during SSR.

The current build is 11.9 kB raw / 3.0 kB gzip (measured from `dist/index.js`; source maps and Vue excluded).

## Quick start

```ts
import { reactive } from 'vue';
import { useAutoSave } from 'vue-autosave';

const form = reactive({ title: '', description: '' });

const autosave = useAutoSave(form, {
  delay: 800,
  saveFn: async (snapshot, { signal }) => {
    const response = await fetch('/api/drafts/123', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(snapshot),
      signal,
    });
    if (!response.ok) throw new Error(`Save failed: ${response.status}`);
  },
});
```

`status`, `isDirty`, `error`, and `lastSavedAt` are readonly Vue refs. Use them directly in script (`status.value`) and normally in templates (`status`, where Vue unwraps refs).

## API

### `useAutoSave(source, options)`

`source` may be a `Ref<T>` or a reactive object whose identity remains stable. Ref value replacement, nested object edits, and nested array edits are observed.

```ts
interface AutoSaveOptions<T> {
  saveFn: (snapshot: T, context: { signal: AbortSignal }) => Promise<void>;
  delay?: number;                    // ms, 0 to 2147483647; default: 800
  immediate?: boolean;               // default: false
  enabled?: Ref<boolean> | boolean;  // default: true
  onSuccess?: (snapshot: T) => void;
  onError?: (error: unknown, snapshot: T) => void;
}
```

The return value exposes:

- `status`: `'idle' | 'scheduled' | 'saving' | 'saved' | 'error' | 'paused'`
- `isDirty`: true when current data is not known to be persisted
- `error`: the original save or snapshot error, otherwise `null`
- `lastSavedAt`: completion time of the latest successful request
- `flush()`: bypasses debounce and resolves once the data as it stands at call time, including edits made in the same tick, is saved (or a newer coalesced revision is); rejects if that data cannot be snapshotted
- `retry()`: explicitly attempts the latest unsaved snapshot
- `pause()` / `resume()`: reversible scheduling control; edits remain queued
- `stop()`: terminal cleanup; timers are cleared and the active signal is aborted

`flush()` and `retry()` reject with `AutoSavePausedError` while paused and `AutoSaveStoppedError` after disposal. Any pending flush rejects with the original save error, or with `AutoSaveStoppedError` if stopped/unmounted.

### Status behavior

The normal path is `idle → scheduled → saving → saved`. A failed save produces `error` and leaves the form dirty; there is no automatic retry. This includes edits made while the failed request was running: they are kept but not sent until the next edit, `flush()`, or `retry()`. A later edit schedules the newest data, while `retry()` makes the recovery explicit without an edit. Pausing does not cancel an in-flight save, but it prevents the next queued save from starting.

## Semantics and limitations

- The initial value is treated as the baseline and is not saved unless `immediate: true`.
- Rapid changes reset the debounce timer. While a request is running, only the newest waiting snapshot is retained.
- A snapshot is a deep plain-data clone; `saveFn` never receives the live reactive object.
- Supported values are JSON-compatible plain data: objects, arrays, strings, finite numbers, booleans, and `null`. Cycles, `undefined`, sparse arrays, functions, `Date`, `Map`, `Set`, `File`, and class instances are rejected.
- Object equality is key-order independent. Reverting to the last saved value clears pending work when safe.
- Stopping or unmounting during the debounce delay discards the pending edit. Await `flush()` before leaving if that edit matters.
- `AbortController` is best effort. Aborting does not prove that a server did not commit the request.
- Sequential browser requests prevent client-side reordering, not conflicts from other tabs or users. Use an ETag, version field, or another server-side optimistic-concurrency mechanism.
- Errors thrown by `onSuccess` or `onError` are isolated so they cannot corrupt scheduler state.

## Recipes

### Tune debounce

Use a shorter delay for small settings and a longer delay for text-heavy drafts:

```ts
useAutoSave(settings, { delay: 250, saveFn });
useAutoSave(article, { delay: 1_500, saveFn });
```

### Flush before Vue navigation

```ts
onBeforeRouteLeave(async () => {
  await autosave.flush();
});
```

This waits for known client work, but a browser process can still be terminated and a server can still reject or race the request. For critical data, pair auto-save with explicit user confirmation or server-side draft recovery.

### Custom badge

```vue
<span role="status" aria-live="polite">
  {{ autosave.status.value === 'saving' ? 'Saving…' : autosave.status.value }}
</span>
```

## Development

```sh
npm ci
npm run lint
npm run typecheck
npm run demo:typecheck
npm test
npm run coverage
npm run build
npm run demo:build
npm pack --dry-run
```

The interactive demo lives in `examples/basic`; run it with `npx vite --config examples/basic/vite.config.ts`.

## Browser and SSR support

The runtime requires Vue 3.4+, `Promise`, and `AbortController`. No `window` or `document` access occurs at module evaluation. The demo uses browser APIs, but demo code is not shipped in the npm package.

## License

MIT © Vue AutoSave contributors.

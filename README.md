# Vue AutoSave

[![npm version](https://img.shields.io/npm/v/vue-autosave.svg)](https://www.npmjs.com/package/vue-autosave)
[![CI](https://github.com/Arsalan-Khan17/vue-autosave/actions/workflows/ci.yml/badge.svg)](https://github.com/Arsalan-Khan17/vue-autosave/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/npm/l/vue-autosave.svg)](https://github.com/Arsalan-Khan17/vue-autosave/blob/main/LICENSE)

Reliable auto-save for Vue 3 forms. `useAutoSave` watches your form, waits for a pause in typing, and saves the latest data with your own save function.

- **One request at a time.** Saves never overlap, so an older request cannot overwrite a newer one from the same page.
- **Accurate status.** Readonly refs tell you whether data is scheduled, saving, saved, failed or paused.
- **Failures keep the data.** Unsaved edits stay marked as dirty and can be retried.
- **Tiny and typed.** Under 1.7 kB minified and gzipped, written in TypeScript, with Vue as the only peer dependency.

**[Try the demo in StackBlitz](https://stackblitz.com/github/Arsalan-Khan17/vue-autosave/tree/main/examples/basic)** or browse the [examples](https://github.com/Arsalan-Khan17/vue-autosave/tree/main/examples).

## Install

```sh
npm install vue-autosave
```

Requires Vue 3.4 or later. The package is ESM-only and safe to import during server-side rendering.

## Quick start

A complete form with a status message and a Retry button:

<!-- example: examples/recipes/DraftEditor.vue -->
```vue
<script setup lang="ts">
import { computed, reactive } from 'vue';
import { useAutoSave } from 'vue-autosave';

const props = defineProps<{ id: number; title: string; body: string }>();

const form = reactive({ title: props.title, body: props.body });

const { status, error, retry } = useAutoSave(form, {
  saveFn: async (snapshot, { signal }) => {
    const response = await fetch(`/api/drafts/${props.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(snapshot),
      signal,
    });
    if (!response.ok) throw new Error(`Save failed: ${response.status}`);
  },
});

const labels = {
  idle: 'No changes yet',
  scheduled: 'Unsaved changes',
  saving: 'Saving…',
  saved: 'All changes saved',
  error: 'Could not save',
  paused: 'Auto-save paused',
};
const message = computed(() => (error.value instanceof Error ? error.value.message : ''));

function retryNow() {
  // A repeated failure is shown through `status` and `error`.
  retry().catch(() => {});
}
</script>

<template>
  <form @submit.prevent>
    <label>Title <input v-model="form.title" name="title" /></label>
    <label>Body <textarea v-model="form.body" name="body" /></label>

    <p role="status">{{ labels[status] }}</p>
    <p v-if="status === 'error'" role="alert">
      {{ message }} <button type="button" @click="retryNow">Retry</button>
    </p>
  </form>
</template>
```

Your `saveFn` must throw or reject when a save fails. `fetch` does not reject for HTTP errors such as 500, so check `response.ok`.

The data the form starts with counts as already saved, so nothing is sent until something changes.

In a `<script setup>` template, destructured refs such as `status` unwrap automatically. In script, or if you keep the result in one object, use `.value` (`autosave.status.value`).

## Recipes

### Load data before editing

Create the form only after its data has arrived. Otherwise the loaded data looks like an edit and is saved straight back.

<!-- example: examples/recipes/LoadThenEdit.vue -->
```vue
<script setup lang="ts">
import { onMounted, ref } from 'vue';
import DraftEditor from './DraftEditor.vue';

const props = defineProps<{ id: number }>();
const draft = ref<{ title: string; body: string } | null>(null);
const failed = ref(false);

onMounted(async () => {
  try {
    const response = await fetch(`/api/drafts/${props.id}`);
    if (!response.ok) throw new Error(`Load failed: ${response.status}`);
    draft.value = await response.json();
  } catch {
    failed.value = true;
  }
});
</script>

<template>
  <DraftEditor v-if="draft" :id="id" :title="draft.title" :body="draft.body" />
  <p v-else-if="failed" role="alert">Could not load this draft.</p>
  <p v-else>Loading…</p>
</template>
```

If the draft can change while this component stays mounted, load it again and add a `:key` to `DraftEditor` so that each draft gets its own form.

### Save before leaving the page

This uses Vue Router. `flush()` saves immediately, and rejects if the save fails or auto-save is paused, so the guard asks before discarding anything.

<!-- example: examples/recipes/useLeaveGuard.ts -->
```ts
import { onBeforeUnmount, onMounted } from 'vue';
import { onBeforeRouteLeave } from 'vue-router';
import type { AutoSaveReturn } from 'vue-autosave';

export function useLeaveGuard({ flush, isDirty }: Pick<AutoSaveReturn, 'flush' | 'isDirty'>) {
  // In-app navigation: save first, and ask only if saving is not possible.
  onBeforeRouteLeave(async () => {
    try {
      await flush();
      return true;
    } catch {
      return !isDirty.value || window.confirm('Your changes are not saved. Leave anyway?');
    }
  });

  // Closing or reloading the tab: the browser shows its own warning.
  const warn = (event: BeforeUnloadEvent) => {
    if (isDirty.value) event.preventDefault();
  };
  onMounted(() => window.addEventListener('beforeunload', warn));
  onBeforeUnmount(() => window.removeEventListener('beforeunload', warn));
}
```

Call it in a route component, next to `useAutoSave`:

```ts
const autosave = useAutoSave(form, { saveFn });
useLeaveGuard(autosave);
```

A browser or device can still close without warning. For critical data, add an explicit Save button or a recovery copy on the server.

### Let people turn auto-save off

Edits made while `enabled` is false are kept, and the latest version is saved when it becomes true again. For control from code, use `pause()` and `resume()`.

<!-- example: examples/recipes/PausableSettings.vue -->
```vue
<script setup lang="ts">
import { reactive, ref } from 'vue';
import { useAutoSave } from 'vue-autosave';

const { save } = defineProps<{ save: (settings: { theme: string }) => Promise<void> }>();

const settings = reactive({ theme: 'light' });
const enabled = ref(true);

const { status, isDirty } = useAutoSave(settings, {
  delay: 250,
  enabled,
  saveFn: (snapshot) => save(snapshot),
});
</script>

<template>
  <label>Theme <input v-model="settings.theme" name="theme" /></label>
  <label><input v-model="enabled" type="checkbox" /> Save automatically</label>
  <p role="status">{{ status }}{{ isDirty ? ' (unsaved changes)' : '' }}</p>
</template>
```

### Detect changes made somewhere else

Auto-save keeps requests from one page in order. It cannot see edits from another tab or person, so let the server check a version. This example uses ETags and needs a server that supports `If-Match`:

<!-- example: examples/recipes/versionedSave.ts -->
```ts
import type { AutoSaveOptions } from 'vue-autosave';

export class ConflictError extends Error {
  constructor() {
    super('This draft was changed somewhere else. Reload it before saving.');
    this.name = 'ConflictError';
  }
}

/** `etag` is the ETag response header received when the draft was loaded. */
export function versionedSave<T>(url: string, etag: string): AutoSaveOptions<T>['saveFn'] {
  let current = etag;

  return async (snapshot, { signal }) => {
    const response = await fetch(url, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'If-Match': current },
      body: JSON.stringify(snapshot),
      signal,
    });
    if (response.status === 412) throw new ConflictError();
    if (!response.ok) throw new Error(`Save failed: ${response.status}`);
    current = response.headers.get('ETag') ?? current;
  };
}
```

After a `ConflictError`, reload the draft instead of calling `retry()`, which would send the same outdated version.

### Choose a delay

The default is 800 ms. Use a shorter delay for small settings and a longer one for long text:

```ts
useAutoSave(settings, { delay: 250, saveFn });
useAutoSave(article, { delay: 1_500, saveFn });
```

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

## Browser and SSR support

The runtime requires Vue 3.4+, `Promise`, and `AbortController`. No `window` or `document` access occurs when the package is imported.

## Contributing

See [CONTRIBUTING.md](https://github.com/Arsalan-Khan17/vue-autosave/blob/main/CONTRIBUTING.md) for setup and checks, and [CHANGELOG.md](https://github.com/Arsalan-Khan17/vue-autosave/blob/main/CHANGELOG.md) for release notes. To run the demo against the source, use `npm run demo`.

## License

[MIT](https://github.com/Arsalan-Khan17/vue-autosave/blob/main/LICENSE) © Vue AutoSave contributors.

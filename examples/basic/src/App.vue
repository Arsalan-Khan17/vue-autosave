<script setup lang="ts">
import { computed, reactive, ref } from 'vue';

import { useAutoSave } from '../../../src';

interface Draft {
  title: string;
  description: string;
  metadata: {
    category: string;
  };
}

interface RequestLog {
  id: number;
  title: string;
  outcome: 'pending' | 'saved' | 'failed';
  startedAt: string;
}

const initialDraft = (): Draft => ({
  title: 'A race-safe draft',
  description: 'Edit these fields to watch the debounced save queue in action.',
  metadata: { category: 'Documentation' },
});

const form = reactive(initialDraft());
const failNextRequest = ref(false);
const savedPayload = ref<Draft | null>(null);
const requestLog = ref<RequestLog[]>([]);
const activeRequests = ref(0);
const maxActiveRequests = ref(0);
let requestId = 0;

const autosave = useAutoSave(form, {
  delay: 800,
  saveFn: async (snapshot, { signal }) => {
    const id = ++requestId;
    const entry: RequestLog = {
      id,
      title: snapshot.title || '(untitled)',
      outcome: 'pending',
      startedAt: new Date().toLocaleTimeString(),
    };
    requestLog.value.unshift(entry);
    activeRequests.value += 1;
    maxActiveRequests.value = Math.max(maxActiveRequests.value, activeRequests.value);

    try {
      await new Promise<void>((resolve, reject) => {
        const timeout = window.setTimeout(resolve, 650);
        signal.addEventListener(
          'abort',
          () => {
            window.clearTimeout(timeout);
            reject(new DOMException('Request aborted', 'AbortError'));
          },
          { once: true },
        );
      });

      if (failNextRequest.value) {
        failNextRequest.value = false;
        entry.outcome = 'failed';
        throw new Error('Simulated API failure');
      }

      savedPayload.value = snapshot;
      entry.outcome = 'saved';
    } finally {
      activeRequests.value -= 1;
    }
  },
});

const isPaused = computed(() => autosave.status.value === 'paused');
const statusLabel = computed(() => autosave.status.value.replace(/^./, (letter) => letter.toUpperCase()));

function togglePause(): void {
  if (isPaused.value) autosave.resume();
  else autosave.pause();
}

async function flushNow(): Promise<void> {
  try {
    await autosave.flush();
  } catch {
    // The error is rendered from autosave.error or represented by paused status.
  }
}

async function retry(): Promise<void> {
  try {
    await autosave.retry();
  } catch {
    // The composable keeps the original error available for the status panel.
  }
}

function resetDemo(): void {
  Object.assign(form, initialDraft());
  failNextRequest.value = false;
  requestLog.value = [];
  savedPayload.value = null;
  activeRequests.value = 0;
  maxActiveRequests.value = 0;
}
</script>

<template>
  <main class="shell">
    <header class="hero">
      <p class="eyebrow">Vue 3 composable demo</p>
      <h1>Auto-save that keeps its promises.</h1>
      <p class="lede">
        Type quickly, pause midway, or force a failure. The queue remains sequential and only the newest
        waiting snapshot survives.
      </p>
    </header>

    <section class="status-strip" aria-live="polite" aria-atomic="true">
      <span class="status-dot" :data-status="autosave.status.value" aria-hidden="true" />
      <strong>{{ statusLabel }}</strong>
      <span>{{ autosave.isDirty.value ? 'Unsaved changes' : 'Everything saved' }}</span>
      <span class="status-time">
        {{ autosave.lastSavedAt.value?.toLocaleTimeString() ?? 'Not saved yet' }}
      </span>
    </section>

    <div class="workspace">
      <section class="card editor" aria-labelledby="editor-heading">
        <div class="card-heading">
          <div>
            <p class="section-kicker">Editable draft</p>
            <h2 id="editor-heading">Compose</h2>
          </div>
          <span class="dirty-pill" :class="{ clean: !autosave.isDirty.value }">
            {{ autosave.isDirty.value ? 'Dirty' : 'Clean' }}
          </span>
        </div>

        <label>
          Title
          <input v-model="form.title" name="title" autocomplete="off" />
        </label>
        <label>
          Description
          <textarea v-model="form.description" name="description" rows="6" />
        </label>
        <label>
          Nested category
          <input v-model="form.metadata.category" name="category" autocomplete="off" />
        </label>

        <div class="controls" aria-label="Auto-save controls">
          <button type="button" class="primary" @click="flushNow">Flush now</button>
          <button type="button" @click="togglePause">{{ isPaused ? 'Resume' : 'Pause' }}</button>
          <button type="button" :disabled="autosave.status.value !== 'error'" @click="retry">Retry</button>
          <button type="button" @click="failNextRequest = true">Fail next save</button>
          <button type="button" class="quiet" @click="resetDemo">Reset demo</button>
        </div>

        <p v-if="autosave.error.value" class="error" role="alert">
          {{ autosave.error.value instanceof Error ? autosave.error.value.message : String(autosave.error.value) }}
        </p>
      </section>

      <aside class="side-stack" aria-label="Save diagnostics">
        <section class="card metric-card">
          <p class="section-kicker">Concurrency proof</p>
          <div class="metrics">
            <div><strong>{{ activeRequests }}</strong><span>active now</span></div>
            <div><strong>{{ maxActiveRequests }}</strong><span>maximum seen</span></div>
          </div>
          <p class="hint">The maximum remains 1, even when edits arrive during a request.</p>
        </section>

        <section class="card">
          <p class="section-kicker">Persisted snapshot</p>
          <pre>{{ savedPayload ? JSON.stringify(savedPayload, null, 2) : 'No payload saved yet.' }}</pre>
        </section>

        <section class="card log-card">
          <p class="section-kicker">Request log</p>
          <ol v-if="requestLog.length" class="request-log">
            <li v-for="entry in requestLog" :key="entry.id">
              <span>#{{ entry.id }} · {{ entry.title }}</span>
              <small :data-outcome="entry.outcome">{{ entry.outcome }} · {{ entry.startedAt }}</small>
            </li>
          </ol>
          <p v-else class="hint">Requests will appear here.</p>
        </section>
      </aside>
    </div>
  </main>
</template>

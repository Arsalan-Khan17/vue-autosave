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

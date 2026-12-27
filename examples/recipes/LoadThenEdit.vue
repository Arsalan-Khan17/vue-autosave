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

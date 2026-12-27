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

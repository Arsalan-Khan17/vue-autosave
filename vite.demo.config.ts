import vue from '@vitejs/plugin-vue';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

// Runs the demo against the source in this repository instead of the npm package.
export default defineConfig({
  root: fileURLToPath(new URL('./examples/basic', import.meta.url)),
  plugins: [vue()],
  resolve: {
    alias: { 'vue-autosave': fileURLToPath(new URL('./src/index.ts', import.meta.url)) },
  },
});

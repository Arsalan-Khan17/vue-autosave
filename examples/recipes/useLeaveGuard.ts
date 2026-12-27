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

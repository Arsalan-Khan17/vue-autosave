import type { Ref, ShallowRef } from 'vue';

export type SaveStatus = 'idle' | 'scheduled' | 'saving' | 'saved' | 'error' | 'paused';

export interface SaveContext {
  signal: AbortSignal;
}

export interface AutoSaveOptions<T> {
  saveFn: (snapshot: T, context: SaveContext) => Promise<void>;
  delay?: number;
  immediate?: boolean;
  enabled?: Ref<boolean> | boolean;
  onSuccess?: (snapshot: T) => void;
  onError?: (error: unknown, snapshot: T) => void;
}

export interface AutoSaveReturn {
  status: Readonly<Ref<SaveStatus>>;
  isDirty: Readonly<Ref<boolean>>;
  error: Readonly<ShallowRef<unknown | null>>;
  lastSavedAt: Readonly<Ref<Date | null>>;
  flush(): Promise<void>;
  retry(): Promise<void>;
  pause(): void;
  resume(): void;
  stop(): void;
}

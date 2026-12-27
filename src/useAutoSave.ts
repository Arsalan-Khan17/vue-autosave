import {
  getCurrentScope,
  isRef,
  onScopeDispose,
  readonly,
  ref,
  shallowReadonly,
  shallowRef,
  unref,
  watch,
  type MaybeRef,
} from 'vue';

import { cloneSnapshot, snapshotsEqual } from './internal/snapshot';
import type { AutoSaveOptions, AutoSaveReturn, SaveStatus } from './types';

export class AutoSavePausedError extends Error {
  constructor() {
    super('Cannot flush or retry auto-save while it is paused');
    this.name = 'AutoSavePausedError';
  }
}

export class AutoSaveStoppedError extends Error {
  constructor() {
    super('Auto-save has been stopped');
    this.name = 'AutoSaveStoppedError';
  }
}

interface SaveItem<T> {
  revision: number;
  snapshot: T;
}

interface InFlightSave<T> {
  item: SaveItem<T>;
  controller: AbortController;
  token: number;
}

interface FlushWaiter {
  targetRevision: number;
  resolve(): void;
  reject(reason: unknown): void;
}

const DEFAULT_DELAY = 800;
// Longer timeouts overflow a signed 32-bit integer and fire almost immediately.
const MAX_DELAY = 2_147_483_647;

export function useAutoSave<T extends object>(
  source: MaybeRef<T>,
  options: AutoSaveOptions<T>,
): AutoSaveReturn {
  const delay = options.delay ?? DEFAULT_DELAY;
  if (!Number.isFinite(delay) || delay < 0 || delay > MAX_DELAY) {
    throw new RangeError(`Auto-save delay must be between 0 and ${String(MAX_DELAY)} ms`);
  }

  const initialSnapshot = cloneSnapshot(unref(source));
  const statusState = ref<SaveStatus>('idle');
  const dirtyState = ref(false);
  const errorState = shallowRef<unknown | null>(null);
  const lastSavedAtState = ref<Date | null>(null);

  let latestSnapshot = initialSnapshot;
  let lastSavedSnapshot = initialSnapshot;
  let latestRevision = 0;
  let persistedThroughRevision = 0;
  let hasPersistedSnapshot = !options.immediate;
  let hasUncertainFailure = false;
  // Set while the source cannot be snapshotted; latestSnapshot is then the last valid one.
  let sourceError: { reason: unknown } | null = null;
  let pending: SaveItem<T> | null = null;
  let inFlight: InFlightSave<T> | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let manualPaused = false;
  let stopped = false;
  let token = 0;
  const waiters: FlushWaiter[] = [];

  const isEnabled = (): boolean => {
    const enabled = options.enabled;
    return enabled === undefined ? true : isRef(enabled) ? enabled.value : enabled;
  };
  // Function calls keep TypeScript from narrowing state that callbacks can change.
  const isStopped = (): boolean => stopped;
  const hasInFlight = (): boolean => inFlight !== null;
  const isPaused = (): boolean => manualPaused || !isEnabled();

  const clearTimer = (): void => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  const updateDirty = (): void => {
    if (stopped) return;
    dirtyState.value =
      sourceError !== null ||
      hasUncertainFailure ||
      !hasPersistedSnapshot ||
      !snapshotsEqual(latestSnapshot, lastSavedSnapshot);
  };

  const settleSatisfiedWaiters = (): void => {
    for (let index = waiters.length - 1; index >= 0; index -= 1) {
      const waiter = waiters[index];
      if (waiter && waiter.targetRevision <= persistedThroughRevision && !hasUncertainFailure) {
        waiters.splice(index, 1);
        waiter.resolve();
      }
    }
  };

  const rejectWaiters = (reason: unknown): void => {
    const pendingWaiters = waiters.splice(0);
    for (const waiter of pendingWaiters) waiter.reject(reason);
  };

  const reconcilePending = (): void => {
    if (inFlight !== null) {
      pending = snapshotsEqual(latestSnapshot, inFlight.item.snapshot)
        ? null
        : { revision: latestRevision, snapshot: latestSnapshot };
    } else if (
      !hasUncertainFailure &&
      hasPersistedSnapshot &&
      snapshotsEqual(latestSnapshot, lastSavedSnapshot)
    ) {
      pending = null;
      persistedThroughRevision = Math.max(persistedThroughRevision, latestRevision);
      settleSatisfiedWaiters();
    } else {
      pending = { revision: latestRevision, snapshot: latestSnapshot };
    }
    updateDirty();
  };

  const schedule = (): void => {
    clearTimer();
    if (stopped || pending === null) return;
    if (isPaused()) {
      statusState.value = 'paused';
      return;
    }
    if (inFlight !== null) {
      statusState.value = 'saving';
      return;
    }

    statusState.value = 'scheduled';
    timer = setTimeout(() => {
      timer = null;
      startSave();
    }, delay);
  };

  const handleSuccess = (completed: InFlightSave<T>): void => {
    if (stopped || inFlight?.token !== completed.token) return;
    inFlight = null;
    hasPersistedSnapshot = true;
    hasUncertainFailure = false;
    lastSavedSnapshot = completed.item.snapshot;
    persistedThroughRevision = Math.max(persistedThroughRevision, completed.item.revision);
    if (snapshotsEqual(latestSnapshot, completed.item.snapshot)) {
      persistedThroughRevision = Math.max(persistedThroughRevision, latestRevision);
    }
    errorState.value = sourceError?.reason ?? null;
    lastSavedAtState.value = new Date();
    reconcilePending();
    settleSatisfiedWaiters();

    try {
      options.onSuccess?.(cloneSnapshot(completed.item.snapshot));
    } catch {
      // Consumer callbacks are observational and cannot corrupt scheduler state.
    }

    // The callback may have stopped auto-save or started another save.
    if (isStopped() || hasInFlight()) return;

    if (isPaused()) {
      statusState.value = 'paused';
    } else if (pending !== null) {
      const flushNeedsPending = waiters.some(
        (waiter) => waiter.targetRevision > persistedThroughRevision,
      );
      if (flushNeedsPending) startSave();
      else if (sourceError !== null) statusState.value = 'error';
      else schedule();
    } else if (sourceError !== null) {
      statusState.value = 'error';
    } else {
      statusState.value = 'saved';
    }
  };

  const handleFailure = (completed: InFlightSave<T>, reason: unknown): void => {
    if (stopped || inFlight?.token !== completed.token) return;
    inFlight = null;
    hasUncertainFailure = true;
    errorState.value = reason;
    pending = { revision: latestRevision, snapshot: latestSnapshot };
    updateDirty();
    rejectWaiters(reason);
    // Settle the status first so a retry() or stop() inside onError is not overwritten.
    statusState.value = isPaused() ? 'paused' : 'error';

    try {
      options.onError?.(reason, cloneSnapshot(completed.item.snapshot));
    } catch {
      // Consumer callbacks are observational and cannot corrupt scheduler state.
    }
  };

  function startSave(): void {
    clearTimer();
    if (stopped || inFlight !== null || pending === null) return;
    if (isPaused()) {
      statusState.value = 'paused';
      return;
    }

    const item = pending;
    pending = null;
    const current: InFlightSave<T> = {
      item,
      controller: new AbortController(),
      token: ++token,
    };
    inFlight = current;
    errorState.value = null;
    statusState.value = 'saving';

    void Promise.resolve()
      .then(() => {
        if (current.controller.signal.aborted) return;
        // Hand out a copy so saveFn cannot alter the saved baseline.
        return options.saveFn(cloneSnapshot(item.snapshot), { signal: current.controller.signal });
      })
      .then(
        () => handleSuccess(current),
        (reason: unknown) => handleFailure(current, reason),
      );
  }

  const captureSource = (): void => {
    let snapshot: T;
    try {
      snapshot = cloneSnapshot(unref(source));
    } catch (reason) {
      clearTimer();
      sourceError = { reason };
      dirtyState.value = true;
      errorState.value = reason;
      statusState.value = isPaused() ? 'paused' : 'error';
      return;
    }
    if (sourceError !== null) {
      sourceError = null;
      errorState.value = null;
    } else if (snapshotsEqual(snapshot, latestSnapshot)) {
      return;
    }
    latestSnapshot = snapshot;
    latestRevision += 1;
  };

  const handleSourceChange = (): void => {
    if (stopped) return;
    clearTimer();
    captureSource();
    if (sourceError !== null) return;
    reconcilePending();

    if (isPaused()) statusState.value = 'paused';
    else if (inFlight !== null) statusState.value = 'saving';
    else if (pending !== null) schedule();
    else statusState.value = lastSavedAtState.value === null ? 'idle' : 'saved';
  };

  const continueAfterPause = (): void => {
    if (sourceError !== null) {
      statusState.value = 'error';
      rejectWaiters(sourceError.reason);
      return;
    }
    reconcilePending();
    if (pending !== null) schedule();
    else if (inFlight !== null) statusState.value = 'saving';
    else statusState.value = lastSavedAtState.value === null ? 'idle' : 'saved';
  };

  const stopSourceWatch = watch(() => unref(source), handleSourceChange, { deep: true });
  const stopEnabledWatch = isRef(options.enabled)
    ? watch(options.enabled, (enabled) => {
        if (stopped) return;
        if (!enabled) {
          clearTimer();
          statusState.value = 'paused';
        } else if (!manualPaused) {
          continueAfterPause();
        }
      })
    : undefined;

  const flush = (): Promise<void> => {
    if (stopped) return Promise.reject(new AutoSaveStoppedError());
    if (isPaused()) return Promise.reject(new AutoSavePausedError());
    // Vue watchers run asynchronously, so pick up edits made earlier in this tick.
    captureSource();
    if (sourceError !== null) return Promise.reject(sourceError.reason as Error);
    reconcilePending();
    if (persistedThroughRevision >= latestRevision && !hasUncertainFailure) {
      return Promise.resolve();
    }

    const result = new Promise<void>((resolve, reject) => {
      waiters.push({ targetRevision: latestRevision, resolve, reject });
    });
    if (inFlight === null) startSave();
    return result;
  };

  const retry = (): Promise<void> => flush();

  const pause = (): void => {
    if (stopped) return;
    manualPaused = true;
    clearTimer();
    statusState.value = 'paused';
  };

  const resume = (): void => {
    if (stopped) return;
    manualPaused = false;
    if (!isEnabled()) {
      statusState.value = 'paused';
      return;
    }
    continueAfterPause();
  };

  const stop = (): void => {
    if (stopped) return;
    stopped = true;
    clearTimer();
    token += 1;
    inFlight?.controller.abort();
    inFlight = null;
    pending = null;
    stopSourceWatch();
    stopEnabledWatch?.();
    rejectWaiters(new AutoSaveStoppedError());
  };

  if (options.immediate) {
    latestRevision = 1;
    pending = { revision: latestRevision, snapshot: latestSnapshot };
    updateDirty();
    schedule();
  } else if (isPaused()) {
    statusState.value = 'paused';
  }

  if (getCurrentScope() !== undefined) onScopeDispose(stop);

  return {
    status: readonly(statusState),
    isDirty: readonly(dirtyState),
    error: shallowReadonly(errorState),
    lastSavedAt: readonly(lastSavedAtState),
    flush,
    retry,
    pause,
    resume,
    stop,
  };
}

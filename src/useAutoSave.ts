import {
  getCurrentScope,
  onScopeDispose,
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

interface InFlightSave<T> {
  revision: number;
  snapshot: T;
  controller: AbortController;
}

interface FlushWaiter {
  revision: number;
  resolve: () => void;
  reject: (reason: unknown) => void;
}

const DEFAULT_DELAY = 800;
// Longer timeouts overflow a signed 32-bit integer and fire almost immediately.
const MAX_DELAY = 2_147_483_647;

export function useAutoSave<T extends object>(
  source: MaybeRef<T>,
  options: AutoSaveOptions<T>,
): AutoSaveReturn {
  const delay = options.delay ?? DEFAULT_DELAY;
  if (!(delay >= 0 && delay <= MAX_DELAY)) {
    throw new RangeError(`Auto-save delay must be between 0 and ${String(MAX_DELAY)} ms`);
  }

  const status = shallowRef<SaveStatus>('idle');
  const isDirty = shallowRef(false);
  const error = shallowRef<unknown | null>(null);
  const lastSavedAt = shallowRef<Date | null>(null);

  // Snapshots are never mutated, so they can be shared freely between these variables.
  let latest = cloneSnapshot(unref(source));
  let saved = latest;
  let revision = 0;
  // True when the server state is unknown: before an immediate save, and after a failure.
  let uncertain = options.immediate ?? false;
  // Set while the source cannot be snapshotted; `latest` is then the last valid snapshot.
  let sourceError: { reason: unknown } | null = null;
  let inFlight: InFlightSave<T> | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let manualPaused = false;
  let stopped = false;
  let waiters: FlushWaiter[] = [];

  const isPaused = (): boolean => manualPaused || !(unref(options.enabled) ?? true);
  // A function call keeps TypeScript from narrowing state that callbacks can change.
  const isBusyOrStopped = (): boolean => stopped || inFlight !== null;

  const resolveWaiters = (through: number): void => {
    waiters = waiters.filter((waiter) => {
      if (waiter.revision > through) return true;
      waiter.resolve();
      return false;
    });
  };

  const rejectWaiters = (reason: unknown): void => {
    for (const waiter of waiters.splice(0)) waiter.reject(reason);
  };

  /** Updates `isDirty` and returns whether there is nothing left to save. */
  const settle = (): boolean => {
    const matches = !uncertain && snapshotsEqual(latest, saved);
    isDirty.value = !matches || sourceError !== null;
    // A running request may still overwrite a value that was changed back.
    if (!matches || inFlight !== null) return false;
    resolveWaiters(revision);
    return true;
  };

  /** Derives the status from the current state and schedules a save if one is needed. */
  const refresh = (): void => {
    if (stopped) return;
    clearTimeout(timer);
    const settled = settle();
    if (isPaused()) {
      status.value = 'paused';
    } else if (sourceError !== null) {
      status.value = 'error';
    } else if (settled) {
      status.value = lastSavedAt.value === null ? 'idle' : 'saved';
    } else if (inFlight !== null) {
      status.value = 'saving';
    } else {
      status.value = 'scheduled';
      timer = setTimeout(startSave, delay);
    }
  };

  /** Runs when auto-save may have been resumed. */
  const resumeOrPause = (): void => {
    // Without a running save, nothing else would settle these waiters while the data is invalid.
    if (sourceError !== null && inFlight === null && !isPaused()) rejectWaiters(sourceError.reason);
    refresh();
  };

  const notify = (callback: () => void): void => {
    try {
      callback();
    } catch {
      // Consumer callbacks are observational and cannot corrupt scheduler state.
    }
  };

  function startSave(): void {
    clearTimeout(timer);
    if (isPaused()) {
      refresh();
      return;
    }

    const snapshot = latest;
    const current = { revision, snapshot, controller: new AbortController() };
    const { signal } = current.controller;
    inFlight = current;
    error.value = null;
    status.value = 'saving';

    void Promise.resolve()
      // Consumers get a copy so they cannot alter the saved baseline.
      .then(() => (signal.aborted ? undefined : options.saveFn(cloneSnapshot(snapshot), { signal })))
      .then(
        () => {
          if (inFlight !== current) return;
          inFlight = null;
          uncertain = false;
          saved = snapshot;
          error.value = sourceError?.reason ?? null;
          lastSavedAt.value = new Date();
          resolveWaiters(current.revision);
          settle();
          notify(() => options.onSuccess?.(cloneSnapshot(snapshot)));

          // The callback may have stopped auto-save or started another save.
          if (isBusyOrStopped()) return;
          if (waiters.length > 0) startSave();
          else refresh();
        },
        (reason: unknown) => {
          if (inFlight !== current) return;
          inFlight = null;
          uncertain = true;
          error.value = reason;
          settle();
          rejectWaiters(reason);
          // Set the status first so a retry() or stop() inside onError is not overwritten.
          status.value = isPaused() ? 'paused' : 'error';
          notify(() => options.onError?.(reason, cloneSnapshot(snapshot)));
        },
      );
  }

  const captureSource = (): void => {
    try {
      const snapshot = cloneSnapshot(unref(source));
      if (sourceError !== null) {
        sourceError = null;
        error.value = null;
      } else if (snapshotsEqual(snapshot, latest)) {
        return;
      }
      latest = snapshot;
      revision += 1;
    } catch (reason) {
      sourceError = { reason };
      error.value = reason;
    }
  };

  const stopSourceWatch = watch(
    () => unref(source),
    () => {
      captureSource();
      refresh();
    },
    { deep: true },
  );
  const stopEnabledWatch = watch(() => unref(options.enabled), resumeOrPause);

  const flush = async (): Promise<void> => {
    if (stopped) throw new AutoSaveStoppedError();
    if (isPaused()) throw new AutoSavePausedError();
    // Vue watchers run asynchronously, so pick up edits made earlier in this tick.
    captureSource();
    if (sourceError !== null) {
      refresh();
      throw sourceError.reason;
    }
    if (settle()) {
      clearTimeout(timer);
      return;
    }

    await new Promise<void>((resolve, reject) => {
      waiters.push({ revision, resolve, reject });
      if (inFlight === null) startSave();
    });
  };

  const setPaused = (value: boolean): void => {
    manualPaused = value;
    resumeOrPause();
  };

  const stop = (): void => {
    stopped = true;
    clearTimeout(timer);
    inFlight?.controller.abort();
    inFlight = null;
    stopSourceWatch();
    stopEnabledWatch();
    rejectWaiters(new AutoSaveStoppedError());
  };

  refresh();
  if (getCurrentScope() !== undefined) onScopeDispose(stop);

  return {
    status: shallowReadonly(status),
    isDirty: shallowReadonly(isDirty),
    error: shallowReadonly(error),
    lastSavedAt: shallowReadonly(lastSavedAt),
    flush,
    retry: flush,
    pause: () => setPaused(true),
    resume: () => setPaused(false),
    stop,
  };
}

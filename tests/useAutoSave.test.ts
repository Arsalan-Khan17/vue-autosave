import { effectScope, nextTick, reactive, ref } from 'vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  AutoSavePausedError,
  AutoSaveStoppedError,
  useAutoSave,
  type AutoSaveOptions,
} from '../src';

interface Deferred<T> {
  promise: Promise<T>;
  resolve(value: T | PromiseLike<T>): void;
  reject(reason?: unknown): void;
}

function deferred<T = void>(): Deferred<T> {
  let resolve!: Deferred<T>['resolve'];
  let reject!: Deferred<T>['reject'];
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function setup<T extends object>(source: T, options: AutoSaveOptions<T>) {
  const scope = effectScope();
  const autosave = scope.run(() => useAutoSave(source, options));
  if (!autosave) throw new Error('Failed to create autosave scope');
  return { autosave, dispose: () => scope.stop() };
}

async function flushVue(): Promise<void> {
  await nextTick();
  await Promise.resolve();
}

describe('useAutoSave', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('does not save initial state by default and coalesces rapid edits', async () => {
    const form = reactive({ title: '' });
    const saveFn = vi.fn((_snapshot: { title: string }) => Promise.resolve());
    const { autosave, dispose } = setup(form, { delay: 800, saveFn });

    await vi.advanceTimersByTimeAsync(1_000);
    expect(saveFn).not.toHaveBeenCalled();
    expect(autosave.status.value).toBe('idle');

    form.title = 'a';
    await flushVue();
    await vi.advanceTimersByTimeAsync(700);
    form.title = 'ab';
    await flushVue();
    await vi.advanceTimersByTimeAsync(700);
    form.title = 'abc';
    await flushVue();

    expect(autosave.status.value).toBe('scheduled');
    expect(autosave.isDirty.value).toBe(true);
    await vi.advanceTimersByTimeAsync(800);

    expect(saveFn).toHaveBeenCalledTimes(1);
    expect(saveFn.mock.calls[0]?.[0]).toEqual({ title: 'abc' });
    expect(autosave.status.value).toBe('saved');
    expect(autosave.isDirty.value).toBe(false);
    dispose();
  });

  it('supports immediate saves and delay zero', async () => {
    const form = reactive({ title: 'initial' });
    const saveFn = vi.fn((_snapshot: { title: string }) => Promise.resolve());
    const { autosave, dispose } = setup(form, { immediate: true, delay: 0, saveFn });

    expect(autosave.status.value).toBe('scheduled');
    await vi.runAllTimersAsync();
    expect(saveFn).toHaveBeenCalledWith({ title: 'initial' }, expect.any(Object));
    expect(autosave.status.value).toBe('saved');
    dispose();
  });

  it('passes an immutable snapshot instead of a live reactive object', async () => {
    const form = reactive({ profile: { name: 'Ada' } });
    const gate = deferred();
    const seen: Array<{ profile: { name: string } }> = [];
    const { dispose } = setup(form, {
      delay: 0,
      saveFn: async (snapshot) => {
        seen.push(snapshot);
        await gate.promise;
      },
    });

    form.profile.name = 'Grace';
    await flushVue();
    await vi.runOnlyPendingTimersAsync();
    expect(seen[0]).toEqual({ profile: { name: 'Grace' } });

    form.profile.name = 'Lin';
    await flushVue();
    expect(seen[0]).toEqual({ profile: { name: 'Grace' } });
    gate.resolve();
    await flushVue();
    dispose();
  });

  it('never overlaps saves and retains only the newest queued snapshot', async () => {
    const form = reactive({ count: 0 });
    const firstGate = deferred();
    const secondGate = deferred();
    const payloads: number[] = [];
    let active = 0;
    let maxActive = 0;
    const { autosave, dispose } = setup(form, {
      delay: 10,
      saveFn: async (snapshot) => {
        payloads.push(snapshot.count);
        active += 1;
        maxActive = Math.max(maxActive, active);
        const gate = payloads.length === 1 ? firstGate : secondGate;
        await gate.promise;
        active -= 1;
      },
    });

    form.count = 1;
    await flushVue();
    await vi.advanceTimersByTimeAsync(10);
    expect(payloads).toEqual([1]);

    form.count = 2;
    await flushVue();
    form.count = 3;
    await flushVue();
    await vi.advanceTimersByTimeAsync(100);
    expect(payloads).toEqual([1]);

    firstGate.resolve();
    await flushVue();
    await vi.advanceTimersByTimeAsync(10);
    expect(payloads).toEqual([1, 3]);
    expect(maxActive).toBe(1);

    secondGate.resolve();
    await flushVue();
    expect(autosave.isDirty.value).toBe(false);
    dispose();
  });

  it('flush bypasses debounce and waits for its target revision', async () => {
    const form = reactive({ title: '' });
    const gate = deferred();
    const saveFn = vi.fn(() => gate.promise);
    const { autosave, dispose } = setup(form, { delay: 10_000, saveFn });

    form.title = 'flush me';
    await flushVue();
    let settled = false;
    const flushing = autosave.flush().then(() => {
      settled = true;
    });
    await flushVue();

    expect(saveFn).toHaveBeenCalledTimes(1);
    expect(settled).toBe(false);
    gate.resolve();
    await flushing;
    expect(settled).toBe(true);
    expect(autosave.lastSavedAt.value).toBeInstanceOf(Date);
    dispose();
  });

  it('exposes failures, rejects flush, and recovers with retry', async () => {
    const form = reactive({ title: '' });
    const failure = new Error('network down');
    const saveFn = vi.fn()
      .mockRejectedValueOnce(failure)
      .mockResolvedValueOnce(undefined);
    const onError = vi.fn(() => {
      throw new Error('consumer callback failed');
    });
    const { autosave, dispose } = setup(form, { delay: 0, saveFn, onError });

    form.title = 'draft';
    await flushVue();
    await expect(autosave.flush()).rejects.toBe(failure);
    expect(autosave.status.value).toBe('error');
    expect(autosave.error.value).toBe(failure);
    expect(autosave.isDirty.value).toBe(true);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(saveFn).toHaveBeenCalledTimes(1);

    await autosave.retry();
    expect(saveFn).toHaveBeenCalledTimes(2);
    expect(autosave.status.value).toBe('saved');
    expect(autosave.error.value).toBeNull();
    expect(autosave.isDirty.value).toBe(false);
    dispose();
  });

  it('retains edits while paused and saves them after resume', async () => {
    const form = reactive({ title: '' });
    const saveFn = vi.fn((_snapshot: { title: string }) => Promise.resolve());
    const { autosave, dispose } = setup(form, { delay: 50, saveFn });

    autosave.pause();
    form.title = 'paused edit';
    await flushVue();
    await vi.advanceTimersByTimeAsync(500);

    expect(autosave.status.value).toBe('paused');
    expect(autosave.isDirty.value).toBe(true);
    expect(saveFn).not.toHaveBeenCalled();
    await expect(autosave.flush()).rejects.toBeInstanceOf(AutoSavePausedError);
    await expect(autosave.retry()).rejects.toBeInstanceOf(AutoSavePausedError);

    autosave.resume();
    await vi.advanceTimersByTimeAsync(50);
    expect(saveFn).toHaveBeenCalledTimes(1);
    expect(autosave.status.value).toBe('saved');
    dispose();
  });

  it('reacts to a boolean enabled ref', async () => {
    const form = reactive({ title: '' });
    const enabled = ref(false);
    const saveFn = vi.fn((_snapshot: { title: string }) => Promise.resolve());
    const { autosave, dispose } = setup(form, { delay: 0, enabled, saveFn });

    form.title = 'waiting';
    await flushVue();
    await vi.runAllTimersAsync();
    expect(saveFn).not.toHaveBeenCalled();
    expect(autosave.status.value).toBe('paused');

    enabled.value = true;
    await flushVue();
    await vi.runAllTimersAsync();
    expect(saveFn).toHaveBeenCalledTimes(1);
    dispose();
  });

  it('aborts in-flight work and rejects pending flushes when disposed', async () => {
    const form = reactive({ title: '' });
    const gate = deferred();
    let signal: AbortSignal | undefined;
    const onSuccess = vi.fn();
    const { autosave, dispose } = setup(form, {
      delay: 0,
      saveFn: async (_snapshot, context) => {
        signal = context.signal;
        await gate.promise;
      },
      onSuccess,
    });

    form.title = 'pending';
    await flushVue();
    const flushing = autosave.flush();
    await flushVue();
    dispose();

    expect(signal?.aborted).toBe(true);
    await expect(flushing).rejects.toBeInstanceOf(AutoSaveStoppedError);
    gate.resolve();
    await flushVue();
    expect(onSuccess).not.toHaveBeenCalled();
  });

  it('clears pending work when the source reverts to the saved value', async () => {
    const form = reactive({ title: 'saved' });
    const saveFn = vi.fn((_snapshot: { title: string }) => Promise.resolve());
    const { autosave, dispose } = setup(form, { delay: 100, saveFn });

    form.title = 'changed';
    await flushVue();
    form.title = 'saved';
    await flushVue();
    await vi.advanceTimersByTimeAsync(200);

    expect(saveFn).not.toHaveBeenCalled();
    expect(autosave.isDirty.value).toBe(false);
    await expect(autosave.flush()).resolves.toBeUndefined();
    dispose();
  });

  it('validates delay values', () => {
    const form = reactive({ title: '' });
    const saveFn = () => Promise.resolve();
    expect(() => useAutoSave(form, { delay: -1, saveFn })).toThrow(RangeError);
    expect(() => useAutoSave(form, { delay: Number.NaN, saveFn })).toThrow(RangeError);
    expect(() => useAutoSave(form, { delay: 2_147_483_648, saveFn })).toThrow(RangeError);
    const autosave = useAutoSave(form, { delay: 2_147_483_647, saveFn });
    autosave.stop();
  });

  it('watches ref replacement as well as nested edits', async () => {
    const form = ref({ title: 'one', nested: { value: 1 } });
    const payloads: Array<{ title: string; nested: { value: number } }> = [];
    const scope = effectScope();
    const autosave = scope.run(() =>
      useAutoSave(form, {
        delay: 0,
        saveFn: (snapshot) => {
          payloads.push(snapshot);
          return Promise.resolve();
        },
      }),
    );
    if (!autosave) throw new Error('Failed to create autosave scope');

    form.value.nested.value = 2;
    await flushVue();
    await vi.runAllTimersAsync();
    form.value = { title: 'replacement', nested: { value: 3 } };
    await flushVue();
    await vi.runAllTimersAsync();

    expect(payloads).toEqual([
      { title: 'one', nested: { value: 2 } },
      { title: 'replacement', nested: { value: 3 } },
    ]);
    scope.stop();
  });

  it('flushes a newer edit immediately after an active save and settles multiple callers', async () => {
    const form = reactive({ count: 0 });
    const firstGate = deferred();
    const secondGate = deferred();
    const payloads: number[] = [];
    const { autosave, dispose } = setup(form, {
      delay: 10_000,
      saveFn: async (snapshot) => {
        payloads.push(snapshot.count);
        await (payloads.length === 1 ? firstGate.promise : secondGate.promise);
      },
    });

    form.count = 1;
    await flushVue();
    const firstFlush = autosave.flush();
    await flushVue();
    form.count = 2;
    await flushVue();
    const secondFlushA = autosave.flush();
    const secondFlushB = autosave.flush();

    firstGate.resolve();
    await firstFlush;
    await flushVue();
    expect(payloads).toEqual([1, 2]);

    secondGate.resolve();
    await expect(Promise.all([secondFlushA, secondFlushB])).resolves.toEqual([undefined, undefined]);
    expect(autosave.isDirty.value).toBe(false);
    dispose();
  });

  it('saves the current value after an in-flight request would overwrite a revert', async () => {
    const form = reactive({ title: 'baseline' });
    const firstGate = deferred();
    const payloads: string[] = [];
    const { dispose } = setup(form, {
      delay: 0,
      saveFn: async (snapshot) => {
        payloads.push(snapshot.title);
        if (payloads.length === 1) await firstGate.promise;
      },
    });

    form.title = 'temporary';
    await flushVue();
    await vi.runOnlyPendingTimersAsync();
    form.title = 'baseline';
    await flushVue();
    firstGate.resolve();
    await flushVue();
    await vi.runAllTimersAsync();

    expect(payloads).toEqual(['temporary', 'baseline']);
    dispose();
  });

  it('automatically attempts the latest data after a new edit following failure', async () => {
    const form = reactive({ title: '' });
    const failure = new Error('failed');
    const saveFn = vi.fn()
      .mockRejectedValueOnce(failure)
      .mockResolvedValueOnce(undefined);
    const { autosave, dispose } = setup(form, { delay: 0, saveFn });

    form.title = 'first';
    await flushVue();
    await vi.runAllTimersAsync();
    expect(autosave.status.value).toBe('error');

    form.title = 'newest';
    await flushVue();
    await vi.runAllTimersAsync();
    expect(saveFn).toHaveBeenCalledTimes(2);
    expect(saveFn.mock.calls[1]?.[0]).toEqual({ title: 'newest' });
    expect(autosave.status.value).toBe('saved');
    dispose();
  });

  it('keeps pause authoritative while an active request finishes', async () => {
    const form = reactive({ title: '' });
    const gate = deferred();
    const saveFn = vi.fn(() => gate.promise);
    const { autosave, dispose } = setup(form, { delay: 0, saveFn });

    form.title = 'saving';
    await flushVue();
    await vi.runOnlyPendingTimersAsync();
    autosave.pause();
    gate.resolve();
    await flushVue();
    expect(autosave.status.value).toBe('paused');

    autosave.resume();
    expect(autosave.status.value).toBe('saved');
    dispose();
  });

  it('separates manual pause from the enabled option', async () => {
    const form = reactive({ title: '' });
    const enabled = ref(false);
    const saveFn = vi.fn((_snapshot: { title: string }) => Promise.resolve());
    const { autosave, dispose } = setup(form, { delay: 0, enabled, saveFn });

    autosave.pause();
    form.title = 'queued';
    await flushVue();
    enabled.value = true;
    await flushVue();
    await vi.runAllTimersAsync();
    expect(saveFn).not.toHaveBeenCalled();

    autosave.resume();
    await vi.runAllTimersAsync();
    expect(saveFn).toHaveBeenCalledTimes(1);

    enabled.value = false;
    await flushVue();
    autosave.resume();
    expect(autosave.status.value).toBe('paused');
    dispose();
  });

  it('handles enabled toggles both with and without pending work', async () => {
    const idleForm = reactive({ title: '' });
    const idleEnabled = ref(false);
    const idleSetup = setup(idleForm, {
      enabled: idleEnabled,
      saveFn: () => Promise.resolve(),
    });
    idleEnabled.value = true;
    await flushVue();
    expect(idleSetup.autosave.status.value).toBe('idle');
    idleSetup.autosave.pause();
    idleSetup.autosave.resume();
    expect(idleSetup.autosave.status.value).toBe('idle');
    idleForm.title = 'saved';
    await flushVue();
    await vi.runAllTimersAsync();
    idleEnabled.value = false;
    await flushVue();
    idleEnabled.value = true;
    await flushVue();
    expect(idleSetup.autosave.status.value).toBe('saved');
    idleSetup.dispose();

    const form = reactive({ count: 0 });
    const enabled = ref(true);
    const gate = deferred();
    const activeSetup = setup(form, {
      delay: 0,
      enabled,
      saveFn: () => gate.promise,
    });
    form.count = 1;
    await flushVue();
    await vi.runOnlyPendingTimersAsync();
    form.count = 2;
    await flushVue();
    enabled.value = false;
    await flushVue();
    enabled.value = true;
    await flushVue();
    expect(activeSetup.autosave.status.value).toBe('saving');
    gate.resolve();
    await flushVue();
    activeSetup.dispose();
  });

  it('does not start scheduled or immediate work after becoming disabled', async () => {
    const immediateEnabled = ref(false);
    const immediateSave = vi.fn((_snapshot: { title: string }) => Promise.resolve());
    const immediateSetup = setup(reactive({ title: 'initial' }), {
      immediate: true,
      enabled: immediateEnabled,
      saveFn: immediateSave,
    });
    expect(immediateSetup.autosave.status.value).toBe('paused');
    expect(immediateSave).not.toHaveBeenCalled();
    immediateSetup.dispose();

    const enabled = ref(true);
    const delayedSave = vi.fn((_snapshot: { title: string }) => Promise.resolve());
    const form = reactive({ title: '' });
    const delayedSetup = setup(form, { delay: 0, enabled, saveFn: delayedSave });
    form.title = 'queued';
    await flushVue();
    enabled.value = false;
    vi.advanceTimersByTime(0);
    await flushVue();
    expect(delayedSave).not.toHaveBeenCalled();
    expect(delayedSetup.autosave.status.value).toBe('paused');
    delayedSetup.dispose();
  });

  it('isolates success callback exceptions from scheduler state', async () => {
    const form = reactive({ title: '' });
    const onSuccess = vi.fn(() => {
      throw new Error('consumer callback failed');
    });
    const { autosave, dispose } = setup(form, {
      delay: 0,
      saveFn: () => Promise.resolve(),
      onSuccess,
    });

    form.title = 'saved';
    await flushVue();
    await vi.runAllTimersAsync();
    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(autosave.status.value).toBe('saved');
    dispose();
  });

  it('reports invalid data and recovers when the source becomes valid again', async () => {
    const form = reactive<{ value: unknown }>({ value: 'valid' });
    const saveFn = vi.fn((_snapshot: { value: unknown }) => Promise.resolve());
    const { autosave, dispose } = setup(form, { delay: 0, saveFn });

    form.value = undefined;
    await flushVue();
    expect(autosave.status.value).toBe('error');
    expect(autosave.error.value).toBeInstanceOf(TypeError);

    form.value = 'valid again';
    await flushVue();
    await vi.runAllTimersAsync();
    expect(saveFn).toHaveBeenCalledWith({ value: 'valid again' }, expect.any(Object));
    dispose();
  });

  it('makes stop terminal and idempotent outside a Vue effect scope', async () => {
    const form = reactive({ title: '' });
    const autosave = useAutoSave(form, {
      delay: 0,
      saveFn: () => Promise.resolve(),
    });

    autosave.stop();
    autosave.stop();
    autosave.pause();
    autosave.resume();
    form.title = 'ignored';
    await flushVue();
    await vi.runAllTimersAsync();

    await expect(autosave.flush()).rejects.toBeInstanceOf(AutoSaveStoppedError);
    await expect(autosave.retry()).rejects.toBeInstanceOf(AutoSaveStoppedError);
  });

  it('flushes an edit made in the same tick, before the watcher runs', async () => {
    const form = reactive({ title: '' });
    const payloads: string[] = [];
    const { autosave, dispose } = setup(form, {
      saveFn: async (snapshot) => { payloads.push(snapshot.title); },
    });

    form.title = 'same tick';
    await autosave.flush();
    expect(payloads).toEqual(['same tick']);
    dispose();
    await vi.runAllTimersAsync();
    expect(payloads).toEqual(['same tick']);
  });

  it('rejects flush and stays dirty while the source is invalid', async () => {
    const form = reactive<{ value: unknown }>({ value: 'valid' });
    const saveFn = vi.fn(() => Promise.resolve());
    const { autosave, dispose } = setup(form, { delay: 0, saveFn });

    form.value = undefined;
    await expect(autosave.flush()).rejects.toBeInstanceOf(TypeError);
    await expect(autosave.retry()).rejects.toBeInstanceOf(TypeError);
    expect(autosave.isDirty.value).toBe(true);
    expect(autosave.status.value).toBe('error');

    autosave.pause();
    expect(autosave.status.value).toBe('paused');
    autosave.resume();
    expect(autosave.status.value).toBe('error');

    form.value = 'valid';
    await flushVue();
    expect(autosave.error.value).toBeNull();
    expect(autosave.isDirty.value).toBe(false);
    expect(autosave.status.value).toBe('idle');
    expect(saveFn).not.toHaveBeenCalled();
    dispose();
  });

  it('keeps reporting invalid data after an earlier save completes', async () => {
    const form = reactive<{ value: unknown }>({ value: 'a' });
    const gate = deferred();
    const { autosave, dispose } = setup(form, { delay: 0, saveFn: () => gate.promise });

    form.value = 'b';
    const flushing = autosave.flush();
    await flushVue();
    form.value = undefined;
    await flushVue();
    gate.resolve();
    await flushing;
    await flushVue();
    expect(autosave.status.value).toBe('error');
    expect(autosave.error.value).toBeInstanceOf(TypeError);
    expect(autosave.isDirty.value).toBe(true);
    dispose();
  });

  it('isolates the saved baseline from snapshots mutated by consumers', async () => {
    const form = reactive({ title: '' });
    const payloads: string[] = [];
    const succeeded: string[] = [];
    const { autosave, dispose } = setup(form, {
      delay: 0,
      saveFn: async (snapshot) => {
        payloads.push(snapshot.title);
        snapshot.title = snapshot.title.trim();
      },
      onSuccess: (snapshot) => {
        succeeded.push(snapshot.title);
        snapshot.title = 'mutated';
      },
    });

    form.title = 'x ';
    await autosave.flush();
    form.title = 'x';
    await autosave.flush();
    expect(payloads).toEqual(['x ', 'x']);
    expect(succeeded).toEqual(['x ', 'x']);
    dispose();
  });

  it('reports saving when onError retries', async () => {
    const form = reactive({ title: '' });
    const gate = deferred();
    const saveFn = vi.fn().mockRejectedValueOnce(new Error('failed')).mockReturnValueOnce(gate.promise);
    const { autosave, dispose } = setup(form, {
      delay: 0,
      saveFn,
      onError: () => { void autosave.retry(); },
    });

    form.title = 'draft';
    await flushVue();
    await vi.runAllTimersAsync();
    expect(saveFn).toHaveBeenCalledTimes(2);
    expect(autosave.status.value).toBe('saving');
    gate.resolve();
    await vi.runAllTimersAsync();
    expect(autosave.status.value).toBe('saved');
    dispose();
  });

  it('writes no status after stop is called from onSuccess', async () => {
    const form = reactive({ title: '' });
    const { autosave } = setup(form, {
      delay: 0,
      saveFn: () => Promise.resolve(),
      onSuccess: () => { autosave.stop(); },
    });

    form.title = 'draft';
    await flushVue();
    await vi.runAllTimersAsync();
    expect(autosave.status.value).toBe('saving');
  });

  it('does not call saveFn when stopped before the request starts', async () => {
    const form = reactive({ title: '' });
    const saveFn = vi.fn(() => Promise.resolve());
    const { autosave } = setup(form, { saveFn });

    form.title = 'draft';
    const flushing = autosave.flush();
    autosave.stop();
    await expect(flushing).rejects.toBeInstanceOf(AutoSaveStoppedError);
    expect(saveFn).not.toHaveBeenCalled();
  });

  it('exposes the original rejection value, including plain objects', async () => {
    const form = reactive({ title: '' });
    const failure = { code: 500 };
    const { autosave, dispose } = setup(form, {
      saveFn: vi.fn().mockRejectedValue(failure),
    });

    form.title = 'draft';
    await expect(autosave.flush()).rejects.toBe(failure);
    expect(autosave.error.value).toBe(failure);
    dispose();
  });

  it('keeps a flush waiting for its running save when resumed with invalid data', async () => {
    const form = reactive<{ value: unknown }>({ value: 'a' });
    const gate = deferred();
    const { autosave, dispose } = setup(form, { saveFn: () => gate.promise });

    form.value = 'b';
    const flushing = autosave.flush();
    form.value = undefined;
    await flushVue();
    autosave.pause();
    autosave.resume();
    gate.resolve();
    await expect(flushing).resolves.toBeUndefined();
    expect(autosave.status.value).toBe('error');
    dispose();
  });

  it('still saves valid data for a waiting flush when onSuccess retries with invalid data', async () => {
    const form = reactive<{ value: unknown }>({ value: 'a' });
    const gate = deferred();
    const payloads: unknown[] = [];
    const retries: unknown[] = [];
    const { autosave, dispose } = setup(form, {
      saveFn: async (snapshot) => {
        payloads.push(snapshot.value);
        if (payloads.length === 1) await gate.promise;
      },
      onSuccess: () => {
        autosave.retry().catch((reason: unknown) => retries.push(reason));
      },
    });

    form.value = 'b';
    const first = autosave.flush();
    form.value = 'c';
    const second = autosave.flush();
    await flushVue();
    form.value = undefined;
    await flushVue();
    gate.resolve();

    await expect(Promise.all([first, second])).resolves.toEqual([undefined, undefined]);
    await flushVue();
    expect(payloads).toEqual(['b', 'c']);
    expect(retries[0]).toBeInstanceOf(TypeError);
    expect(autosave.status.value).toBe('error');
    dispose();
  });
});

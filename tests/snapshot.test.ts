import { reactive } from 'vue';
import { describe, expect, it } from 'vitest';

import {
  AutoSaveSnapshotError,
  cloneSnapshot,
  snapshotsEqual,
} from '../src/internal/snapshot';

describe('snapshot helpers', () => {
  it('deeply clones reactive JSON data', () => {
    const source = reactive({
      text: 'hello',
      active: true,
      count: 2,
      empty: null,
      list: [{ value: 1 }, false],
    });

    const cloned = cloneSnapshot(source);
    expect(cloned).toEqual(source);
    expect(cloned).not.toBe(source);
    expect(cloned.list).not.toBe(source.list);
    expect(cloned.list[0]).not.toBe(source.list[0]);
  });

  it.each([
    [Number.NaN, 'non-finite number'],
    [Number.POSITIVE_INFINITY, 'non-finite number'],
    [undefined, 'non-JSON-compatible value'],
    [() => undefined, 'non-JSON-compatible value'],
    [new Date(), 'non-plain object'],
  ])('rejects unsupported values %#', (value, message) => {
    expect(() => cloneSnapshot({ value })).toThrow(message);
  });

  it('rejects sparse arrays instead of ignoring the hole', () => {
    const sparse = [1, 2];
    Reflect.deleteProperty(sparse, 0);
    expect(() => cloneSnapshot({ list: sparse })).toThrow('$.list[0]');
  });

  it('keeps a __proto__ key as plain data', () => {
    const source = JSON.parse('{"__proto__":{"admin":true},"a":1}') as Record<string, unknown>;
    const cloned = cloneSnapshot(cloneSnapshot(source));
    expect(JSON.stringify(cloned)).toBe(JSON.stringify(source));
    expect(Object.getPrototypeOf(cloned)).toBe(Object.prototype);
    expect(cloned.admin).toBeUndefined();
  });

  it('rejects circular references with a typed error', () => {
    const circular: { self?: unknown } = {};
    circular.self = circular;
    expect(() => cloneSnapshot(circular)).toThrow(AutoSaveSnapshotError);
  });

  it('compares object keys without depending on insertion order', () => {
    expect(snapshotsEqual({ first: 1, second: [true] }, { second: [true], first: 1 })).toBe(true);
    expect(snapshotsEqual({ first: 1 }, { first: 1, second: 2 })).toBe(false);
    expect(snapshotsEqual({ first: 1 }, { second: 1 })).toBe(false);
    expect(snapshotsEqual({ first: 1 }, { first: 2 })).toBe(false);
  });

  it('handles primitive and array mismatches', () => {
    expect(snapshotsEqual(null, null)).toBe(true);
    expect(snapshotsEqual(null, {})).toBe(false);
    expect(snapshotsEqual('a', 'b')).toBe(false);
    expect(snapshotsEqual([], {})).toBe(false);
    expect(snapshotsEqual([1], [1, 2])).toBe(false);
    expect(snapshotsEqual([1], [2])).toBe(false);
    expect(snapshotsEqual([1, { nested: true }], [1, { nested: true }])).toBe(true);
  });
});

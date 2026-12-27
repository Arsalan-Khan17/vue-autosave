import { toRaw } from 'vue';

export class AutoSaveSnapshotError extends TypeError {
  constructor(message: string) {
    super(message);
    this.name = 'AutoSaveSnapshotError';
  }
}

function reject(path: string, problem: string): never {
  throw new AutoSaveSnapshotError(`${path} contains a ${problem}`);
}

export function cloneSnapshot<T>(value: T): T {
  return cloneValue(value, new WeakSet(), '$') as T;
}

function cloneValue(value: unknown, ancestors: WeakSet<object>, path: string): unknown {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') {
    return value;
  }

  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      reject(path, 'non-finite number');
    }
    return value;
  }

  if (typeof value !== 'object') {
    reject(path, 'non-JSON-compatible value');
  }

  const raw = toRaw(value);
  if (ancestors.has(raw)) {
    reject(path, 'circular reference');
  }

  let result: unknown;
  ancestors.add(raw);
  if (Array.isArray(raw)) {
    // Array.from visits holes, so sparse arrays are rejected like any other undefined value.
    result = Array.from(raw as unknown[], (item, index) =>
      cloneValue(item, ancestors, `${path}[${String(index)}]`),
    );
  } else {
    const prototype = Object.getPrototypeOf(raw) as object | null;
    if (prototype !== Object.prototype && prototype !== null) {
      reject(path, 'non-plain object');
    }
    // fromEntries defines own properties, so a "__proto__" key stays plain data.
    result = Object.fromEntries(
      Object.entries(raw).map(([key, item]) => [key, cloneValue(item, ancestors, `${path}.${key}`)]),
    );
  }
  // Only ancestors count as cycles; the same object may appear in several places.
  ancestors.delete(raw);
  return result;
}

export function snapshotsEqual(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  if (left === null || right === null || typeof left !== 'object' || typeof right !== 'object') {
    return false;
  }

  // Snapshots contain only dense arrays and plain objects, so comparing keys covers both.
  const leftRecord = left as Record<string, unknown>;
  const rightRecord = right as Record<string, unknown>;
  const keys = Object.keys(leftRecord);
  return (
    Array.isArray(left) === Array.isArray(right) &&
    keys.length === Object.keys(rightRecord).length &&
    keys.every(
      (key) => Object.hasOwn(rightRecord, key) && snapshotsEqual(leftRecord[key], rightRecord[key]),
    )
  );
}

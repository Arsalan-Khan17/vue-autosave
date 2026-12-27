import { toRaw } from 'vue';

export class AutoSaveSnapshotError extends TypeError {
  constructor(message: string) {
    super(message);
    this.name = 'AutoSaveSnapshotError';
  }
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
      throw new AutoSaveSnapshotError(`${path} contains a non-finite number`);
    }
    return value;
  }

  if (typeof value !== 'object') {
    throw new AutoSaveSnapshotError(`${path} contains a non-JSON-compatible value`);
  }

  const raw = toRaw(value);
  if (ancestors.has(raw)) {
    throw new AutoSaveSnapshotError(`${path} contains a circular reference`);
  }

  ancestors.add(raw);
  try {
    if (Array.isArray(raw)) {
      // Array.from visits holes, so sparse arrays are rejected like any other undefined value.
      return Array.from(raw as unknown[], (item, index) =>
        cloneValue(item, ancestors, `${path}[${String(index)}]`),
      );
    }

    const prototype = Object.getPrototypeOf(raw) as object | null;
    if (prototype !== Object.prototype && prototype !== null) {
      throw new AutoSaveSnapshotError(`${path} contains a non-plain object`);
    }

    const result: Record<string, unknown> = {};
    for (const key of Object.keys(raw)) {
      // Plain assignment would treat a "__proto__" key as the prototype instead of as data.
      Object.defineProperty(result, key, {
        value: cloneValue((raw as Record<string, unknown>)[key], ancestors, `${path}.${key}`),
        configurable: true,
        enumerable: true,
        writable: true,
      });
    }
    return result;
  } finally {
    ancestors.delete(raw);
  }
}

export function snapshotsEqual(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  if (left === null || right === null || typeof left !== 'object' || typeof right !== 'object') {
    return false;
  }

  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false;
    return left.every((item, index) => snapshotsEqual(item, right[index]));
  }

  const leftRecord = left as Record<string, unknown>;
  const rightRecord = right as Record<string, unknown>;
  const leftKeys = Object.keys(leftRecord);
  const rightKeys = Object.keys(rightRecord);
  if (leftKeys.length !== rightKeys.length) return false;

  return leftKeys.every(
    (key) => Object.hasOwn(rightRecord, key) && snapshotsEqual(leftRecord[key], rightRecord[key]),
  );
}

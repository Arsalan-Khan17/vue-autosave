import type { AutoSaveOptions } from 'vue-autosave';

export class ConflictError extends Error {
  constructor() {
    super('This draft was changed somewhere else. Reload it before saving.');
    this.name = 'ConflictError';
  }
}

/** `etag` is the ETag response header received when the draft was loaded. */
export function versionedSave<T>(url: string, etag: string): AutoSaveOptions<T>['saveFn'] {
  let current = etag;

  return async (snapshot, { signal }) => {
    const response = await fetch(url, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'If-Match': current },
      body: JSON.stringify(snapshot),
      signal,
    });
    if (response.status === 412) throw new ConflictError();
    if (!response.ok) throw new Error(`Save failed: ${response.status}`);
    current = response.headers.get('ETag') ?? current;
  };
}

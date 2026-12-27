import { reactive, ref } from 'vue';
import { describe, expectTypeOf, it } from 'vitest';

import {
  useAutoSave,
  type AutoSaveOptions,
  type AutoSaveReturn,
  type SaveStatus,
} from '../src';

describe('public types', () => {
  it('infers snapshots from reactive objects and refs', () => {
    const objectResult = useAutoSave(reactive({ count: 0 }), {
      saveFn: (snapshot) => {
        expectTypeOf(snapshot.count).toEqualTypeOf<number>();
        return Promise.resolve();
      },
    });
    const refResult = useAutoSave(ref({ title: '' }), {
      saveFn: (snapshot) => {
        expectTypeOf(snapshot.title).toEqualTypeOf<string>();
        return Promise.resolve();
      },
    });

    expectTypeOf(objectResult).toEqualTypeOf<AutoSaveReturn>();
    expectTypeOf(refResult.status.value).toEqualTypeOf<SaveStatus>();
  });

  it('rejects invalid option types at compile time', () => {
    const invalidOptions: AutoSaveOptions<{ count: number }> = {
      // @ts-expect-error saveFn must return a promise
      saveFn: () => undefined,
      // @ts-expect-error delay must be a number
      delay: 'slow',
    };

    expectTypeOf(invalidOptions).toEqualTypeOf<AutoSaveOptions<{ count: number }>>();
  });
});

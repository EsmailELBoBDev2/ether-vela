import { describe, expect, test } from 'bun:test';
import { groupIntoMap, groupIntoObject, installGroupBy, withResolvers } from '../../../apps/vela/src/media/group-by';

describe('groupBy for older web views (foliate-js EPUB parsing)', () => {
  test('groups into a null-prototype object in encounter order, passing the index', () => {
    const seen: number[] = [];
    const groups = groupIntoObject(['a1', 'b1', 'a2'], (item, index) => { seen.push(index); return item[0]!; });
    expect(Object.getPrototypeOf(groups)).toBeNull();
    expect({ ...groups }).toEqual({ a: ['a1', 'a2'], b: ['b1'] });
    expect(seen).toEqual([0, 1, 2]);
  });
  test('groups into a Map keyed by any value', () => {
    const one = { id: 1 };
    const groups = groupIntoMap([one, { id: 2 }, one], item => item);
    expect(groups.get(one)).toEqual([one, one]);
    expect(groups.size).toBe(2);
  });
  test('installs only where missing and never replaces a native implementation', () => {
    const fakeObject: Record<string, unknown> = {};
    const native = () => 'native';
    const fakeMap: Record<string, unknown> = { groupBy: native };
    installGroupBy(fakeObject, fakeMap as object);
    expect(fakeObject.groupBy).toBe(groupIntoObject);
    expect(fakeMap.groupBy).toBe(native);
    expect(Object.keys(fakeObject)).toEqual([]);
  });
  test('the reader groups items when the runtime has no Object.groupBy or Map.groupBy', () => {
    const objectGroup = Object.getOwnPropertyDescriptor(Object, 'groupBy');
    const mapGroup = Object.getOwnPropertyDescriptor(Map, 'groupBy');
    Reflect.deleteProperty(Object, 'groupBy');
    Reflect.deleteProperty(Map, 'groupBy');
    // Use a private Promise constructor object so the test changes only the grouping globals.
    try {
      installGroupBy(Object, Map, {});
      const objects = Object as typeof Object & { groupBy: typeof groupIntoObject };
      const maps = Map as typeof Map & { groupBy: typeof groupIntoMap };
      expect(objects.groupBy(['a', 'b', 'ab'], value => value[0]!)).toEqual(
        Object.assign(Object.create(null), { a: ['a', 'ab'], b: ['b'] }),
      );
      expect(maps.groupBy([1, 2, 3], value => value % 2).get(1)).toEqual([1, 3]);
    } finally {
      if (objectGroup) Object.defineProperty(Object, 'groupBy', objectGroup);
      else Reflect.deleteProperty(Object, 'groupBy');
      if (mapGroup) Object.defineProperty(Map, 'groupBy', mapGroup);
      else Reflect.deleteProperty(Map, 'groupBy');
    }
  });
  test('Promise.withResolvers settles the promise it returns, and is installed only where missing', async () => {
    const { promise, resolve } = withResolvers<number>();
    resolve(7);
    expect(await promise).toBe(7);
    const failed = withResolvers<number>();
    failed.reject(new Error('no'));
    await expect(failed.promise).rejects.toThrow('no');
    const fakePromise: Record<string, unknown> = {};
    installGroupBy({}, {}, fakePromise);
    expect(fakePromise.withResolvers).toBe(withResolvers);
  });
});

import { describe, test, expect, beforeEach, jest } from "@jest/globals";
const _CacheAdapter = require('../src/cacheAdapter');
const CacheAdapter = _CacheAdapter.default || _CacheAdapter;
const _ObjectStore = require('../src/adapter/memory');
const ObjectStore = _ObjectStore.default || _ObjectStore;

// Edge cases from issue #34: TTL expiration, falsy values, remember(),
// rememberForever(), forget() and key prefixing.
describe('Cache edge cases', () => {
    let cache;

    beforeEach(() => {
        cache = new CacheAdapter(new ObjectStore({ prefix: 'edge' }), true);
    });

    test('expired entries are gone: get falls back, has is false', async () => {
        await cache.put('short', 'lived', 1);
        expect(await cache.get('short')).toBe('lived');
        jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 2000);
        try {
            expect(await cache.get('short', 'fallback')).toBe('fallback');
            expect(await cache.has('short')).toBe(false);
        } finally {
            jest.restoreAllMocks();
        }
    });

    test('an entry put with no TTL does not live forever by accident', async () => {
        await cache.put('instant', 'gone', 0);
        expect(await cache.get('instant', 'fallback')).toBe('fallback');
    });

    test.each([[0], [false], ['']])('falsy value %p round-trips through get', async (value) => {
        await cache.put('falsy', value, 60);
        expect(await cache.get('falsy', 'fallback')).toBe(value);
    });

    test('forget() removes one key and leaves the others', async () => {
        await cache.put('a', 1, 60);
        await cache.put('b', 2, 60);
        expect(await cache.forget('a')).toBe(true);
        expect(await cache.get('a', 'fallback')).toBe('fallback');
        expect(await cache.get('b')).toBe(2);
        // Forgetting a missing key is not an error.
        expect(await cache.forget('never-there')).toBe(true);
    });

    test('remember() recomputes after the entry expires', async () => {
        let calls = 0;
        const compute = () => `value-${++calls}`;
        expect(await cache.remember('k', 1, compute)).toBe('value-1');
        expect(await cache.remember('k', 1, compute)).toBe('value-1');
        jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 2000);
        try {
            expect(await cache.remember('k', 60, compute)).toBe('value-2');
        } finally {
            jest.restoreAllMocks();
        }
        expect(calls).toBe(2);
    });

    test('rememberForever() survives a long jump in time', async () => {
        expect(await cache.rememberForever('forever', () => 'kept')).toBe('kept');
        jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 10 * 365 * 24 * 3600 * 1000);
        try {
            expect(await cache.get('forever')).toBe('kept');
            let ran = false;
            expect(await cache.rememberForever('forever', () => { ran = true; return 'new'; })).toBe('kept');
            expect(ran).toBe(false);
        } finally {
            jest.restoreAllMocks();
        }
    });

    test('different prefixes do not see each other\'s keys', async () => {
        const other = new CacheAdapter(new ObjectStore({ prefix: 'other' }), true);
        await cache.put('shared-name', 'mine', 60);
        expect(await other.get('shared-name', 'fallback')).toBe('fallback');
        await other.put('shared-name', 'theirs', 60);
        expect(await cache.get('shared-name')).toBe('mine');
        expect(await other.get('shared-name')).toBe('theirs');
    });
});

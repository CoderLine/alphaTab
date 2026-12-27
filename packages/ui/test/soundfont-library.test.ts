import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SoundFontEntry } from '../src/state/playback/soundfont-entry';
import { SoundFontLibrary } from '../src/state/playback/soundfont-library';

const FONT = { id: 'default', url: '/font.sf3', sizeBytes: 3 } as SoundFontEntry;

describe('SoundFontLibrary', () => {
    let stored: Map<string, Response>;
    let put: (key: string, response: Response) => Promise<void>;
    let answer: () => Promise<Response>;
    const request = vi.fn();
    const read = vi.fn();

    const soundFont = () => new Response(new Uint8Array([1, 2, 3]));
    /** The library of a new visit: only what is stored is left. */
    const visit = () => new SoundFontLibrary({ entries: [FONT] });
    const settle = () => vi.advanceTimersByTimeAsync(2000);

    beforeEach(() => {
        vi.useFakeTimers();
        stored = new Map();
        put = async (key, response) => void stored.set(key, response);
        answer = async () => soundFont();
        read.mockReset();
        request.mockReset().mockImplementation(() => answer());
        vi.stubGlobal('fetch', request);
        vi.stubGlobal('caches', {
            open: async () => ({
                match: async (key: string) => {
                    read();
                    return stored.get(key)?.clone();
                },
                keys: async (key?: string) => [...stored.keys()].filter(k => !key || k === key).map(url => ({ url })),
                put: (key: string, response: Response) => put(key, response)
            })
        });
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.useRealTimers();
    });

    it('prefetches once per device, after the page is idle, and keeps nothing in memory', async () => {
        const library = visit();
        library.prefetch();
        library.prefetch();
        expect(request).not.toHaveBeenCalled();
        await settle();
        expect(request).toHaveBeenCalledTimes(1);
        expect(library.isInMemory('default')).toBe(false);
        expect(await library.load('default')).toEqual(new Uint8Array([1, 2, 3]));

        read.mockClear();
        visit().prefetch();
        await settle();
        expect(request).toHaveBeenCalledTimes(1);
        expect(read).not.toHaveBeenCalled();
    });

    it('joins a running prefetch', async () => {
        let deliver!: () => void;
        answer = () => new Promise(resolve => (deliver = () => resolve(soundFont())));
        const library = visit();
        library.prefetch();
        await settle();
        const loading = library.load('default');
        deliver();
        expect((await loading).length).toBe(3);
        expect(request).toHaveBeenCalledTimes(1);
    });

    it('keeps prefetched bytes it cannot store for the first use', async () => {
        put = async () => {
            throw new Error('quota');
        };
        const library = visit();
        library.prefetch();
        await settle();
        expect(library.isInMemory('default')).toBe(true);
    });

    it('does not prefetch without storage, with data saving or on a slow connection', async () => {
        for (const connection of [{ saveData: true }, { effectiveType: '3g' }]) {
            vi.stubGlobal('navigator', { connection });
            visit().prefetch();
            await settle();
        }
        vi.stubGlobal('navigator', {});
        vi.stubGlobal('caches', undefined);
        visit().prefetch();
        await settle();
        expect(request).not.toHaveBeenCalled();
    });

    it('does not store the HTML page a server answers for a missing file', async () => {
        answer = async () => new Response('<html>', { headers: { 'content-type': 'text/html; charset=utf-8' } });
        const library = visit();
        library.prefetch();
        await settle();
        await expect(library.load('default')).rejects.toThrow('not found');
        expect(stored.size).toBe(0);
        answer = async () => soundFont();
        expect((await library.load('default')).length).toBe(3);
    });
});

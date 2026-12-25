/**
 * Pins that maps and byte arrays created in another window are accepted. Like a window, a `node:vm` context has its
 * own constructors.
 *
 * @target web
 */
import vm from 'node:vm';
import { FontFileFormat } from '@coderline/alphatab/CoreSettings';
import type { SettingsJson } from '@coderline/alphatab/generated/SettingsJson';
import { JsonConverter } from '@coderline/alphatab/model/JsonConverter';
import { NotationElement } from '@coderline/alphatab/NotationSettings';
import { BrowserPlatformFacade } from '@coderline/alphatab/platform/javascript/BrowserPlatformFacade';
import { Settings } from '@coderline/alphatab/Settings';
import { TestPlatform } from 'test/TestPlatform';
import { describe, expect, it } from 'vitest';

describe('OtherWindowObjectsTests', () => {
    const other = vm.runInNewContext('({ Map, Uint8Array })') as {
        Map: MapConstructor;
        Uint8Array: Uint8ArrayConstructor;
    };

    /** The bytes in the middle of a larger buffer. */
    function otherBytes(data: Uint8Array): Uint8Array {
        const buffer = new other.Uint8Array(data.length + 8);
        buffer.set(data, 4);
        return buffer.subarray(4, 4 + data.length);
    }

    function createFacade(api: unknown): BrowserPlatformFacade {
        // the constructor requires a browser
        const facade = Object.create(BrowserPlatformFacade.prototype) as BrowserPlatformFacade;
        (facade as unknown as Record<string, unknown>)._api = api;
        return facade;
    }

    it('settings-maps', () => {
        const settings = JsonConverter.jsObjectToSettings({
            core: { smuflFontSources: new other.Map([[FontFileFormat.Woff2, '/font.woff2']]) },
            notation: { elements: new other.Map([[NotationElement.ScoreTitle, false]]) }
        } as SettingsJson);
        expect(Array.from(settings.core.smuflFontSources!)).toEqual([[FontFileFormat.Woff2, '/font.woff2']]);
        expect(Array.from(settings.notation.elements)).toEqual([[NotationElement.ScoreTitle, false]]);
    });

    it('score-bytes', async () => {
        const data = await TestPlatform.loadFile('test-data/guitarpro8/bank.gp');
        const facade = createFacade({ settings: new Settings() });
        const bytes = otherBytes(data);
        expect(bytes).not.toBeInstanceOf(Uint8Array);
        for (const source of [bytes, new other.Uint8Array(data).buffer]) {
            let tracks = 0;
            const accepted = facade.load(
                source,
                score => {
                    tracks = score.tracks.length;
                },
                () => {}
            );
            expect(accepted).toBe(true);
            expect(tracks).toBeGreaterThan(0);
        }
    });

    it('soundfont-bytes', () => {
        const loaded: number[][] = [];
        const player = { loadSoundFont: (data: Uint8Array) => loaded.push(Array.from(data)) };
        const facade = createFacade({ player });
        const bytes = otherBytes(new Uint8Array([1, 2, 3]));
        expect(facade.loadSoundFont(bytes, false)).toBe(true);
        expect(facade.loadSoundFont(new other.Uint8Array([4, 5]).buffer, false)).toBe(true);
        expect(loaded).toEqual([
            [1, 2, 3],
            [4, 5]
        ]);
    });
});

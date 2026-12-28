/**
 * Web frameworks like Vue wrap the score and everything read from it in proxies. A beat and its proxy are the same
 * beat for the tick lookup, no matter which of them the MIDI was generated from.
 *
 * @target web
 */
import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { AlphaSynthMidiFileHandler } from '@coderline/alphatab/midi/AlphaSynthMidiFileHandler';
import { MidiFile } from '@coderline/alphatab/midi/MidiFile';
import { MidiFileGenerator } from '@coderline/alphatab/midi/MidiFileGenerator';
import type { Score } from '@coderline/alphatab/model/Score';
import { Settings } from '@coderline/alphatab/Settings';
import { describe, expect, it } from 'vitest';

describe('ReactiveTickLookupTests', () => {
    function reactive<T extends object>(raw: T, proxies: Map<object, object>): T {
        let proxy = proxies.get(raw);
        if (!proxy) {
            proxy = new Proxy(raw, {
                get(target, key, receiver) {
                    if (key === '__v_raw') {
                        return target;
                    }
                    const value = Reflect.get(target, key, receiver);
                    return typeof value === 'object' && value !== null && !(value instanceof Map)
                        ? reactive(value, proxies)
                        : value;
                }
            });
            proxies.set(raw, proxy);
        }
        return proxy as T;
    }

    it('beats-and-their-proxies-are-found', () => {
        const score = ScoreLoader.loadAlphaTex('C4.4 D4 E4 F4 | \\simile simple r.1 | \\simile none G4.2 A4');
        const reactiveScore = reactive(score, new Map());
        const beatsOf = (s: Score) => s.tracks[0].staves[0].bars.flatMap(b => b.voices[0].beats);
        for (const generated of [score, reactiveScore]) {
            const generator = new MidiFileGenerator(
                generated,
                new Settings(),
                new AlphaSynthMidiFileHandler(new MidiFile())
            );
            generator.generate();
            const lookup = generator.tickLookup;
            for (const queried of [score, reactiveScore]) {
                const beats = beatsOf(queried);
                expect(beats.map(b => lookup.getBeatStart(b))).toEqual([0, 960, 1920, 2880, 3840, 7680, 9600]);
                expect(beats.map(b => lookup.getRelativeBeatPlaybackRange(b)!.startTick)).toEqual([
                    0, 960, 1920, 2880, 0, 0, 1920
                ]);
            }
        }
    });
});

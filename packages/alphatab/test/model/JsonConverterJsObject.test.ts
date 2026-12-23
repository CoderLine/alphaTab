/** @target web */
import fs from 'node:fs';
import path from 'node:path';
import { ScoreSerializer } from '@coderline/alphatab/generated/model/ScoreSerializer';
import { SettingsSerializer } from '@coderline/alphatab/generated/SettingsSerializer';
import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { PlainObjectWriter } from '@coderline/alphatab/io/PlainObjectWriter';
import { Color } from '@coderline/alphatab/model/Color';
import { Font, FontStyle } from '@coderline/alphatab/model/Font';
import { JsonConverter } from '@coderline/alphatab/model/JsonConverter';
import type { Score } from '@coderline/alphatab/model/Score';
import { NotationElement } from '@coderline/alphatab/NotationSettings';
import { WorkerScoreEncoding } from '@coderline/alphatab/platform/worker/WorkerScoreEncoding';
import { Settings } from '@coderline/alphatab/Settings';
import { describe, expect, it } from 'vitest';
import { ScoreCorpus } from '../ScoreCorpus';
import { ComparisonHelpers } from './ComparisonHelpers';

/**
 * The web-only plain-object writer and binary worker formats against the Map serializers (`toJson`): the worker
 * hand-offs must decode to the same model and the public JSON strings must stay byte-identical.
 */
describe('JsonConverterJsObjectTest', () => {
    const scoreExtensions = /\.(gp|gp[3-5]|gpx|xml|musicxml|mxml|mxl|cap|capx|tef|json)$/i;

    function mapReplacer(_: string, v: unknown) {
        return v instanceof Map ? Object.fromEntries(v) : v;
    }

    function mapPathJson(jsObject: unknown) {
        return JSON.stringify(jsObject, mapReplacer);
    }

    function listScores(dir: string): string[] {
        const files: string[] = [];
        for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
            const p = path.join(dir, e.name);
            if (e.isDirectory()) {
                files.push(...listScores(p));
            } else if (scoreExtensions.test(e.name)) {
                files.push(p);
            }
        }
        return files.sort();
    }

    function tryLoad(file: string): Score | null {
        try {
            if (file.endsWith('.json')) {
                return JsonConverter.jsonToScore(fs.readFileSync(file, 'utf8'));
            }
            return ScoreLoader.loadScoreFromBytes(new Uint8Array(fs.readFileSync(file)));
        } catch {
            return null;
        }
    }

    function plain(write: (w: PlainObjectWriter) => void): Record<string, unknown> {
        const w = new PlainObjectWriter();
        write(w);
        return w.result as Record<string, unknown>;
    }

    function expectSameAsMapPath(score: Score, name: string) {
        const mapObject = JsonConverter.scoreToJsObject(score);
        const plainObject = plain(w => ScoreSerializer.write(score, w));

        expect(JsonConverter.scoreToJson(score), name).toBe(mapPathJson(mapObject));

        const settings = new Settings();
        const fromMap = JsonConverter.jsObjectToScore(structuredClone(mapObject), settings);
        const fromPlain = JsonConverter.jsObjectToScore(structuredClone(plainObject), settings);
        ComparisonHelpers.expectJsonEqual(
            JsonConverter.scoreToJsObject(fromMap),
            JsonConverter.scoreToJsObject(fromPlain),
            `<${name}>`,
            null
        );
        // unlike expectJsonEqual, sensitive to key and Map entry order and to ids
        const expected = mapPathJson(JsonConverter.scoreToJsObject(fromMap));
        expect(mapPathJson(JsonConverter.scoreToJsObject(fromPlain)), name).toBe(expected);

        // the binary worker hand-off
        const decoded = WorkerScoreEncoding.decode(WorkerScoreEncoding.encode(score, 1024), settings);
        expect(mapPathJson(JsonConverter.scoreToJsObject(decoded)), `${name} MessagePack`).toBe(expected);
    }

    const root = 'test-data';

    // Together these files reach every model property path and every value class the encoders branch on
    // (integer widths, negative, float, NaN, string lengths, non-ASCII text, byte arrays, container sizes)
    // that the whole test data reaches; each one adds paths or classes the others miss. With
    // ALPHATAB_FULL_CORPUS=1 all files are compared and `representative-scores-cover-corpus` lists what this
    // selection misses.
    const representativeScores = [
        // sync points and most of the model
        'test-data/audio/syncpoints-testfile.gp',
        // fermatas, ties, sustain pedals
        'test-data/musicxml-samples/Dichterliebe01.mxl',
        // sections, slides, hammer-ons, whammy bars, tremolo picking, small negative numbers
        'test-data/guitarpro5/effects.gp5',
        // directions, timers
        'test-data/guitarpro8/timer.gp',
        // chord barres
        'test-data/guitarpro5/chords.gp5',
        // per-track multi-bar rests
        'test-data/guitarpro7/beaming-mode.gp',
        // strings with 16 bit lengths, non-ASCII and ASCII
        'test-data/musicxml-samples/Echigo.mxl',
        'test-data/musicxml-testsuite/22a-Noteheads.xml',
        // percussion articulations
        'test-data/guitarpro7/drum-tabs.gp',
        // beaming rules
        'test-data/audio/audio-generation.gp',
        // 16 bit negative numbers
        'test-data/guitarpro4/colors.gp4'
    ];

    for (const file of representativeScores) {
        it(file, () => {
            const score = tryLoad(file);
            expect(score, file).not.toBeNull();
            expectSameAsMapPath(score!, file);
        });
    }

    function folders(): string[] {
        return fs
            .readdirSync(root, { withFileTypes: true })
            .filter(e => e.isDirectory())
            .map(e => e.name);
    }

    function valueClass(v: unknown): string {
        if (typeof v === 'number') {
            if (!Number.isFinite(v)) {
                return Number.isNaN(v) ? 'NaN' : 'Infinity';
            }
            if (!Number.isInteger(v)) {
                return 'float';
            }
            const a = Math.abs(v);
            const bits = a < 32 ? 5 : a < 128 ? 7 : a < 256 ? 8 : a < 65536 ? 16 : a < 2 ** 32 ? 32 : 64;
            return `${v < 0 ? 'negative' : 'integer'}${bits}`;
        }
        if (typeof v === 'string') {
            const n = new TextEncoder().encode(v).length;
            const bits = n === 0 ? 0 : n < 32 ? 5 : n < 256 ? 8 : n < 65536 ? 16 : 32;
            return `string${bits}${n > v.length ? '-non-ascii' : ''}`;
        }
        return v === null ? 'null' : typeof v;
    }

    function containerClass(name: string, n: number): string {
        return `${name}${n === 0 ? 0 : n < 16 ? 4 : n < 65536 ? 16 : 32}`;
    }

    // the property paths with content and the value classes in the JSON object of a score
    function features(value: unknown, at: string, out: Set<string>) {
        if (value instanceof Map) {
            out.add(containerClass('map', value.size));
            for (const [k, v] of value) {
                const isProperty = typeof k === 'string' && /^[a-z][a-z0-9]*$/.test(k);
                if (!isProperty) {
                    out.add(`key ${typeof k}`);
                }
                features(v, `${at}.${isProperty ? k : '*'}`, out);
            }
        } else if (value instanceof Uint8Array) {
            out.add(`path ${at}`);
            out.add(containerClass('bytes', value.length));
        } else if (Array.isArray(value)) {
            out.add(containerClass('array', value.length));
            if (value.length > 0) {
                out.add(`path ${at}[]`);
            }
            for (const v of value) {
                features(v, `${at}[]`, out);
            }
        } else {
            const isNull = value === null || (typeof value === 'number' && Number.isNaN(value));
            out.add(`path ${at}${isNull ? ' (null)' : ''}`);
            out.add(valueClass(value));
        }
    }

    describe.runIf(ScoreCorpus.full)('full-corpus', () => {
        for (const folder of folders()) {
            it(`test-data/${folder}`, () => {
                let loaded = 0;
                for (const file of listScores(path.join(root, folder))) {
                    const score = tryLoad(file);
                    if (score) {
                        expectSameAsMapPath(score, file);
                        loaded++;
                    }
                }
                expect(loaded > 0 || folder === 'corrupt' || folder === 'xml').toBe(true);
            }, 300_000);
        }

        it('representative-scores-cover-corpus', () => {
            const covered = new Set<string>();
            for (const file of representativeScores) {
                features(JsonConverter.scoreToJsObject(tryLoad(file)!), '', covered);
            }
            const missing = new Map<string, string>();
            for (const folder of folders()) {
                for (const file of listScores(path.join(root, folder))) {
                    const score = tryLoad(file);
                    if (!score) {
                        continue;
                    }
                    const reached = new Set<string>();
                    features(JsonConverter.scoreToJsObject(score), '', reached);
                    for (const f of reached) {
                        if (!covered.has(f) && !missing.has(f)) {
                            missing.set(f, file);
                        }
                    }
                }
            }
            expect(Array.from(missing, ([f, file]) => `${f} (e.g. ${file})`)).toEqual([]);
        }, 300_000);
    });

    function customizedSettings() {
        const settings = new Settings();
        settings.core.scriptFile = 'script';
        settings.core.tracks = [1, 2, 3];
        settings.display.scale = 10;
        settings.display.resources.elementFonts.set(
            NotationElement.ScoreCopyright,
            new Font('copy', 15, FontStyle.Plain)
        );
        settings.display.resources.staffLineColor = new Color(255, 0, 0, 100);
        settings.display.padding = [1, 2, 3, 4];
        settings.notation.elements.set(NotationElement.EffectCapo, false);
        settings.player.scrollElement = 'scroll';
        return settings;
    }

    it('settings', () => {
        for (const settings of [new Settings(), customizedSettings()]) {
            const mapObject = JsonConverter.settingsToJsObject(settings);
            const plainObject = plain(w => SettingsSerializer.write(settings, w));

            expect(JsonConverter.settingsToJson(settings)).toBe(mapPathJson(mapObject));

            const fromMap = JsonConverter.jsObjectToSettings(structuredClone(mapObject));
            const fromPlain = JsonConverter.jsObjectToSettings(structuredClone(plainObject));
            expect(mapPathJson(JsonConverter.settingsToJsObject(fromPlain))).toBe(
                mapPathJson(JsonConverter.settingsToJsObject(fromMap))
            );
        }
    });

    it('nullable-number-settings', () => {
        const settings = new Settings();
        expect(settings.player.touchHoldTimeInMilliseconds).toBe(null);
        for (const time of [300, null, 0]) {
            settings.fillFromJson({ player: { touchHoldTimeInMilliseconds: time } });
            expect(settings.player.touchHoldTimeInMilliseconds).toBe(time);
            const json = JsonConverter.settingsToJson(settings);
            expect(JsonConverter.jsonToSettings(json).player.touchHoldTimeInMilliseconds).toBe(time);
            // as data-player-touch-hold-time-in-milliseconds and data-player-touchholdtimeinmilliseconds arrive
            for (const key of ['playerTouchHoldTimeInMilliseconds', 'playerTouchholdtimeinmilliseconds']) {
                const fromAttributes = new Settings();
                fromAttributes.player.touchHoldTimeInMilliseconds = 1;
                SettingsSerializer.fromJson(fromAttributes, new Map<string, unknown>([[key, time]]));
                expect(fromAttributes.player.touchHoldTimeInMilliseconds).toBe(time);
            }
        }
    });

    it('records-are-objects', () => {
        const score = tryLoad('test-data/guitarpro7/hammer.gp')!;
        const plainObject = plain(w => ScoreSerializer.write(score, w));
        expect(plainObject).not.toBeInstanceOf(Map);
        const track = (plainObject.tracks as unknown[])[0];
        expect(track).not.toBeInstanceOf(Map);
        expect(typeof track).toBe('object');
    });
});

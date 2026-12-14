/** @target web */
import fs from 'node:fs';
import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { LayoutMode } from '@coderline/alphatab/LayoutMode';
import { Logger } from '@coderline/alphatab/Logger';
import { LogLevel } from '@coderline/alphatab/LogLevel';
import { JsonConverter } from '@coderline/alphatab/model/JsonConverter';
import type { Score } from '@coderline/alphatab/model/Score';
import { AlphaTabWebWorker } from '@coderline/alphatab/platform/worker/AlphaTabWebWorker';
import type {
    IAlphaTabWorkerGlobalScope,
    IAlphaTabWorkerMessage
} from '@coderline/alphatab/platform/worker/AlphaTabWorkerProtocol';
import { ScoreRenderer } from '@coderline/alphatab/rendering/ScoreRenderer';
import { BoundsLookupWire } from '@coderline/alphatab/rendering/utils/BoundsLookupWire';
import { BoundsLookupWireWriter } from '@coderline/alphatab/rendering/utils/BoundsLookupWireWriter';
import type { IBoundsLookupWriter } from '@coderline/alphatab/rendering/utils/IBoundsLookupWriter';
import { Settings } from '@coderline/alphatab/Settings';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ScoreCorpus } from '../ScoreCorpus';

// The web worker writes the bounds directly in wire format; that must equal the encoded lookup the
// object writer builds from the same calls. The format does not depend on layout mode or scale (the
// layout passes scaled values), so the tests vary what the writer itself handles: the order of the
// calls, the nesting, partial updates and note bounds.
describe('BoundsLookupWireWriter', () => {
    let previousLogLevel = LogLevel.Info;
    beforeAll(() => {
        previousLogLevel = Logger.logLevel;
        Logger.logLevel = LogLevel.None;
    });
    afterAll(() => {
        Logger.logLevel = previousLogLevel;
    });

    function createSettings(layoutMode: LayoutMode, includeNoteBounds: boolean): Settings {
        const settings = new Settings();
        settings.core.engine = 'svg';
        settings.core.enableLazyLoading = true;
        settings.core.includeNoteBounds = includeNoteBounds;
        settings.core.logLevel = LogLevel.None;
        settings.display.layoutMode = layoutMode;
        return settings;
    }

    function expectSameData(label: string, actual: Float64Array | null, expected: Float64Array | null) {
        if (expected === null || actual === null) {
            expect(actual === null, label).toBe(expected === null);
            return;
        }
        expect(actual.length, label).toBe(expected.length);
        for (let i = 0; i < expected.length; i++) {
            if (!Object.is(actual[i], expected[i])) {
                expect.fail(`${label}: value ${i} differs: ${actual[i]} vs ${expected[i]}`);
            }
        }
    }

    // two tracks, the first on a score and a tab staff (each beat listed twice) with two voices, chords
    // and rests, the second on two staves; long enough for several systems
    const tex = (() => {
        const guitar1: string[] = [];
        const guitar2: string[] = [];
        const piano1: string[] = [];
        const piano2: string[] = [];
        for (let i = 0; i < 16; i++) {
            guitar1.push(i % 4 === 3 ? 'r.1' : `(0.1 ${i % 5}.2 2.3).4 3.3.8 5.1.8 r.4 ${i % 7}.1.4`);
            guitar2.push(i % 2 === 0 ? `0.6.2 ${i % 3}.5.2` : 'r.1');
            piano1.push(`C5.4 (E4 G4).4 r.8 D5.8 C5.4`);
            piano2.push(i % 3 === 0 ? 'C3.1' : 'C3.2 G2.2');
        }
        return [
            '\\track "Guitar" \\staff {score tabs}',
            `\\voice ${guitar1.join(' | ')}`,
            `\\voice ${guitar2.join(' | ')}`,
            '\\track "Piano" \\staff {score}',
            piano1.join(' | '),
            '\\staff {score} \\clef F4',
            piano2.join(' | ')
        ].join('\n');
    })();

    function loadScore(settings: Settings): Score {
        return ScoreLoader.loadAlphaTex(tex, settings);
    }

    describe('writer', () => {
        const score = loadScore(new Settings());
        const guitarBar = score.tracks[0].staves[0].bars[0];
        const pianoBar = score.tracks[1].staves[0].bars[0];
        const pianoLowerBar = score.tracks[1].staves[1].bars[0];
        const voice1 = guitarBar.voices[0].beats;
        const voice2 = guitarBar.voices[1].beats;
        const chord = voice1[0];

        // feeds the same calls to the object writer of a renderer and to a wire writer
        function writers() {
            const renderer = new ScoreRenderer(new Settings());
            const objects = renderer.boundsWriter;
            const wire = new BoundsLookupWireWriter();
            return {
                write(calls: (w: IBoundsLookupWriter) => void) {
                    calls(objects);
                    calls(wire);
                },
                expectSame(label: string) {
                    const lookup = renderer.boundsLookup;
                    expectSameData(label, wire.encode(), lookup ? BoundsLookupWire.encode(lookup) : null);
                }
            };
        }

        function masterBar(w: IBoundsLookupWriter, index: number, x: number, y = 0) {
            w.addMasterBar(index, x === 0, x, 100, y, 80, y + 5, 70, y + 10, 60);
        }

        function system(w: IBoundsLookupWriter, firstMasterBar: number, masterBarCount: number, y: number) {
            w.beginStaffSystem(0, y, 800, 90, 100);
            for (let m = 0; m < masterBarCount; m++) {
                masterBar(w, firstMasterBar + m, m * 100, y);
                w.addBar(guitarBar, 'tab', m * 100, y, 100, 40, y + 2, 13);
                w.addBeat(voice1[1], m * 100 + 10, 10, m * 100 + 5, 20, m * 100 + 12);
                w.endBar();
            }
            w.endStaffSystem();
        }

        it('lifecycle', () => {
            const t = writers();
            t.expectSame('before the first render');
            t.write(w => {
                // a partial update without a previous lookup starts a new one
                w.begin(true);
                w.clearFromMasterBar(0);
                expect(w.isFinished).toBe(false);
                w.finish(1);
                expect(w.isFinished).toBe(true);
            });
            t.expectSame('empty render');
        });

        it('orders-bars-by-position', () => {
            const t = writers();
            t.write(w => {
                w.begin(false);
                w.beginStaffSystem(0, 0, 800, 300, 320);
                masterBar(w, 0, 0);
                w.addBar(pianoLowerBar, 'score', 0, 200, 100, 40, 202, 9);
                w.endBar();
                w.addBar(pianoBar, 'score', 0, 100, 100, 40, 102, 9);
                w.endBar();
                // same position: the order of the calls is kept
                w.addBar(guitarBar, 'tab', 0, 0, 100, 40, 2, 13);
                w.endBar();
                w.addBar(score.tracks[0].staves[0].bars[1], 'score', 0, 0, 100, 40, 2, 9);
                w.endBar();
                // same y, ordered by x
                w.addBar(pianoBar, 'score', 50, 100, 50, 40, 102, 9);
                w.endBar();
                w.endStaffSystem();
                w.finish(1);
            });
            t.expectSame('bars');
        });

        it('orders-beats-by-position', () => {
            for (const includeNotes of [false, true]) {
                const t = writers();
                t.write(w => {
                    w.begin(false);
                    w.beginStaffSystem(0, 0, 800, 90, 100);
                    masterBar(w, 0, 0);
                    w.addBar(guitarBar, 'tab', 0, 0, 400, 40, 2, 13);
                    // the voices are written one after the other, their beats interleave by position
                    const positions = [
                        [voice1[0], 40],
                        [voice1[1], 120],
                        [voice1[2], 200],
                        [voice2[0], 40],
                        [voice2[1], 160]
                    ] as const;
                    for (const [beat, x] of positions) {
                        w.addBeat(beat, x + 2, 30, x, 40, x + 5);
                        if (includeNotes) {
                            for (const note of beat.notes) {
                                w.addNote(note, x + 5, 10 + note.index * 5, 8, 6);
                            }
                        }
                    }
                    w.endBar();
                    // a bar without beats, like a multi-bar rest
                    w.addBar(pianoBar, 'score', 0, 100, 400, 40, 102, 9);
                    w.endBar();
                    w.endStaffSystem();
                    w.finish(1);
                });
                t.expectSame(`beats, notes ${includeNotes}`);
            }
        });

        it('reopens-master-bars', () => {
            const t = writers();
            const opened: boolean[] = [];
            t.write(w => {
                w.begin(false);
                w.beginStaffSystem(0, 0, 800, 190, 200);
                for (let m = 0; m < 3; m++) {
                    masterBar(w, m, m * 100);
                    w.addBar(score.tracks[0].staves[0].bars[m], 'score', m * 100, 0, 100, 40, 2, 9);
                    w.endBar();
                }
                // the next staff adds its bars to the master bars of the first: with a matching hint,
                // a wrong hint and to a master bar that does not exist yet
                for (const [index, hint] of [
                    [0, 0],
                    [2, 0],
                    [1, 7],
                    [3, 3]
                ]) {
                    const found = w.openMasterBar(index, hint);
                    opened.push(found);
                    if (!found) {
                        masterBar(w, index, index * 100);
                    }
                    w.addBar(score.tracks[1].staves[0].bars[index], 'score', index * 100, 100, 100, 40, 102, 9);
                    w.endBar();
                }
                w.endStaffSystem();
                w.finish(1);
            });
            expect(opened).toEqual([true, true, true, false, true, true, true, false]);
            t.expectSame('reopened master bars');
        });

        it('partial-update', () => {
            const t = writers();
            t.write(w => {
                w.begin(false);
                system(w, 0, 2, 0);
                // a system without master bars is no system boundary for clearing
                w.beginStaffSystem(0, 100, 800, 0, 0);
                w.endStaffSystem();
                system(w, 2, 2, 200);
                system(w, 4, 1, 300);
                w.finish(1);
            });
            t.expectSame('full render');

            t.write(w => {
                w.begin(true);
                w.clearFromMasterBar(2);
                system(w, 2, 3, 200);
                w.finish(1);
            });
            t.expectSame('cleared from the third system');

            t.write(w => {
                w.begin(true);
                w.clearFromMasterBar(10);
                w.finish(1);
            });
            t.expectSame('nothing cleared');

            t.write(w => {
                w.begin(true);
                w.clearFromMasterBar(0);
                system(w, 0, 1, 0);
                w.finish(1);
            });
            t.expectSame('all cleared');

            t.write(w => {
                w.begin(false);
                system(w, 0, 1, 0);
                w.finish(1);
            });
            t.expectSame('full render after partial updates');
        });

        it('ignores-scale-on-finish', () => {
            const t = writers();
            t.write(w => {
                w.begin(false);
                system(w, 0, 2, 0);
                w.finish(1.5);
                w.begin(true);
                w.clearFromMasterBar(5);
                system(w, 5, 1, 100);
                w.finish(1.5);
            });
            t.expectSame('scale 1.5');
        });

        it('grows-buffers', () => {
            // larger than the initial buffers of the writer, and unordered beats beyond them
            const t = writers();
            const bars = score.tracks[0].staves[0].bars;
            const fill = (w: IBoundsLookupWriter, systemIndex: number) => {
                w.beginStaffSystem(0, systemIndex * 1000, 800, 900, 1000);
                for (let m = 0; m < 4; m++) {
                    const index = systemIndex * 4 + m;
                    masterBar(w, index, m * 200, systemIndex * 1000);
                    w.addBar(bars[index], 'score', m * 200, systemIndex * 1000, 200, 40, systemIndex * 1000 + 2, 9);
                    for (let b = 0; b < 60; b++) {
                        w.addBeat(chord, 0, 1, (b * 37) % 60, 1, 0);
                        for (const note of chord.notes) {
                            w.addNote(note, b, note.index, 1, 1);
                        }
                    }
                    w.endBar();
                }
                w.endStaffSystem();
            };
            t.write(w => {
                w.begin(false);
                fill(w, 0);
                fill(w, 1);
                w.finish(1);
                w.begin(true);
                w.clearFromMasterBar(4);
                fill(w, 1);
                fill(w, 2);
                fill(w, 3);
                w.finish(1);
            });
            t.expectSame('large lookup');
        });
    });

    // the calls of the layout: every render, resize and partial update writes a lookup equal to the
    // one of a renderer without wire writer
    function expectRendersMatch(label: string, score: Score, layoutMode: LayoutMode, includeNoteBounds: boolean) {
        const objects = new ScoreRenderer(createSettings(layoutMode, includeNoteBounds));
        const wire = new ScoreRenderer(createSettings(layoutMode, includeNoteBounds));
        const writer = new BoundsLookupWireWriter();
        wire.boundsWriter = writer;

        const tracks = score.tracks.map(t => t.index);
        const steps: [string, (r: ScoreRenderer) => void][] = [
            [
                'render',
                r => {
                    r.width = 1300;
                    r.renderScore(score, tracks);
                }
            ],
            [
                'resize',
                r => {
                    r.width = 900;
                    r.resizeRender();
                }
            ],
            [
                'partial update',
                r => r.renderScore(score, tracks, { firstChangedMasterBar: score.masterBars.length >> 1 })
            ]
        ];
        for (const [name, step] of steps) {
            step(objects);
            step(wire);
            expect(wire.boundsLookup, `${label} ${name}`).toBeNull();
            expectSameData(
                `${label} ${name}`,
                writer.encode(),
                objects.boundsLookup ? BoundsLookupWire.encode(objects.boundsLookup) : null
            );
        }
    }

    for (const includeNoteBounds of [false, true]) {
        it(`renders-notes-${includeNoteBounds}`, () => {
            const settings = createSettings(LayoutMode.Page, includeNoteBounds);
            expectRendersMatch('score', loadScore(settings), LayoutMode.Page, includeNoteBounds);
        });
    }

    it('partial-update-keeps-systems', () => {
        const settings = createSettings(LayoutMode.Page, true);
        const score = loadScore(settings);
        const renderer = new ScoreRenderer(settings);
        const writer = new BoundsLookupWireWriter();
        renderer.boundsWriter = writer;
        const tracks = score.tracks.map(t => t.index);
        renderer.width = 1300;
        renderer.renderScore(score, tracks);
        const full = writer.encode()!;

        const decoded = BoundsLookupWire.decode(full, score);
        const systems = decoded.staffSystems;
        expect(systems.length).toBeGreaterThan(3);
        const firstChanged = systems[2].bars[0].index;

        writer.begin(true);
        writer.clearFromMasterBar(firstChanged);
        writer.finish(1);
        const kept = writer.encode()!;
        const keptDecoded = BoundsLookupWire.decode(kept, score);
        expect(keptDecoded.staffSystems.length).toBe(2);
        expectSameData('kept systems', kept, full.subarray(0, kept.length));

        renderer.renderScore(score, tracks, { firstChangedMasterBar: firstChanged });
        expectSameData('after partial update', writer.encode(), full);
    });

    it('partial-update-falling-back-to-full-layout', () => {
        const settings = createSettings(LayoutMode.Horizontal, true);
        const score = loadScore(settings);
        const renderer = new ScoreRenderer(settings);
        const writer = new BoundsLookupWireWriter();
        renderer.boundsWriter = writer;
        const tracks = score.tracks.map(t => t.index);
        renderer.width = 1300;
        renderer.renderScore(score, tracks);
        const full = writer.encode()!;
        expect(BoundsLookupWire.decode(full, score).staffSystems.length).toBe(1);

        renderer.renderScore(score, tracks, { firstChangedMasterBar: score.masterBars.length >> 1 });
        expectSameData('after partial update', writer.encode(), full);

        expectRendersMatch('horizontal', score, LayoutMode.Horizontal, true);
    });

    it('web-worker-posts-wire', () => {
        const settings = createSettings(LayoutMode.Page, true);
        const score = loadScore(settings);
        const tracks = score.tracks.map(t => t.index);

        const posted: IAlphaTabWorkerMessage[] = [];
        let handler: ((e: MessageEvent<IAlphaTabWorkerMessage>) => void) | null = null;
        const scope: IAlphaTabWorkerGlobalScope<IAlphaTabWorkerMessage> = {
            postMessage: m => posted.push(m),
            addEventListener: (_, h) => {
                handler = h;
            },
            removeEventListener: () => {}
        };
        new AlphaTabWebWorker(scope);
        const send = (data: unknown) => handler!({ data } as MessageEvent<IAlphaTabWorkerMessage>);
        const lastWire = (): Float64Array => {
            const message = posted.filter(m => m.cmd === 'alphaTab.postRenderFinishedWire').pop()!;
            posted.length = 0;
            return (message as unknown as { boundsLookup: Float64Array }).boundsLookup;
        };

        const objects = new ScoreRenderer(settings);
        send({ cmd: 'alphaTab.initialize', settings: JsonConverter.settingsToJsObject(settings), renderScale: 0 });
        send({ cmd: 'alphaTab.setWidth', width: 1300 });
        send({
            cmd: 'alphaTab.renderScore',
            score: JsonConverter.scoreToJsObject(score),
            trackIndexes: tracks,
            fontSizes: new Map()
        });
        objects.width = 1300;
        objects.renderScore(score, tracks);
        expect(posted.some(m => m.cmd === 'alphaTab.postRenderFinished')).toBe(false);
        expectSameData('render', lastWire(), BoundsLookupWire.encode(objects.boundsLookup!));

        send({ cmd: 'alphaTab.setWidth', width: 800 });
        send({ cmd: 'alphaTab.resizeRender' });
        objects.width = 800;
        objects.resizeRender();
        expectSameData('resize', lastWire(), BoundsLookupWire.encode(objects.boundsLookup!));

        const renderHints = { firstChangedMasterBar: score.masterBars.length >> 1 };
        send({ cmd: 'alphaTab.render', renderHints });
        objects.render(renderHints);
        expectSameData('partial update', lastWire(), BoundsLookupWire.encode(objects.boundsLookup!));
    });

    describe.runIf(ScoreCorpus.full)('full-corpus', () => {
        const configurations = [
            { layoutMode: LayoutMode.Page, includeNoteBounds: false },
            { layoutMode: LayoutMode.Page, includeNoteBounds: true },
            { layoutMode: LayoutMode.Horizontal, includeNoteBounds: true }
        ];
        for (const c of configurations) {
            it(`corpus-${LayoutMode[c.layoutMode]}-notes-${c.includeNoteBounds}`, () => {
                let checked = 0;
                for (const file of ScoreCorpus.files(process.cwd())) {
                    let score: Score;
                    try {
                        score = ScoreLoader.loadScoreFromBytes(
                            new Uint8Array(fs.readFileSync(file)),
                            createSettings(c.layoutMode, c.includeNoteBounds)
                        );
                    } catch {
                        continue;
                    }
                    expectRendersMatch(file, score, c.layoutMode, c.includeNoteBounds);
                    checked++;
                }
                expect(checked).toBeGreaterThan(100);
            }, 300_000);
        }
    });
});

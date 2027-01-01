import type { AlphaTabApiBase } from '@coderline/alphatab/AlphaTabApiBase';
import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import type { Beat } from '@coderline/alphatab/model/Beat';
import type { PlaybackHighlightChangeEventArgs } from '@coderline/alphatab/PlaybackHighlightChangeEventArgs';
import { PlayerMode, ScrollMode } from '@coderline/alphatab/PlayerSettings';
import type { SurfaceConnection } from '@coderline/alphatab/platform/hosted/SurfaceConnection';
import { BeatBounds } from '@coderline/alphatab/rendering/utils/BeatBounds';
import { Bounds } from '@coderline/alphatab/rendering/utils/Bounds';
import { Settings } from '@coderline/alphatab/Settings';
import { PlaybackRange } from '@coderline/alphatab/synth/PlaybackRange';
import { Completion } from 'test/Completion';
import { TestPlatformFacade } from 'test/TestPlatformFacade';
import { TestUiFacade } from 'test/visualTests/TestUiFacade';
import { describe, expect, it } from 'vitest';

/**
 * A pointer position in score coordinates.
 * @internal
 */
class TestPointer {
    public readonly x: number;
    public readonly y: number;

    public constructor(x: number, y: number) {
        this.x = x;
        this.y = y;
    }
}

describe('AlphaTabApiMouseTests', () => {
    async function createApi(configure?: (settings: Settings) => void): Promise<AlphaTabApiBase<unknown>> {
        const settings = new Settings();
        settings.core.engine = 'svg';
        settings.player.playerMode = PlayerMode.EnabledSynthesizer;
        settings.player.enableCursor = true;
        settings.player.enablePlaybackRangeSelection = true;
        configure?.(settings);

        const score = ScoreLoader.loadAlphaTex('C4 D4 E4 F4 | G4 A4 B4 C5', settings);

        const facade = new TestPlatformFacade();
        facade.host.width = 1300;
        const api = TestUiFacade.createTestApi(facade, settings);
        const rendered = new Completion<boolean>();
        api.postRenderFinished.on(() => rendered.resolve(true));
        api.error.on(e => rendered.reject(e));
        api.renderScore(score, [0]);
        await rendered.promise;
        return api;
    }

    async function untilRendered(api: AlphaTabApiBase<unknown>, action: () => void): Promise<void> {
        const rendered = new Completion<boolean>();
        const unsubscribeRender = api.postRenderFinished.on(() => rendered.resolve(true));
        const unsubscribeError = api.error.on(e => rendered.reject(e));
        try {
            action();
            await rendered.promise;
        } finally {
            unsubscribeRender();
            unsubscribeError();
        }
    }

    async function rerender(api: AlphaTabApiBase<unknown>): Promise<void> {
        await untilRendered(api, () => api.render());
    }

    function beats(api: AlphaTabApiBase<unknown>): Beat[] {
        return api.score!.tracks[0].staves[0].bars[0].voices[0].beats;
    }

    function argsAtBeat(api: AlphaTabApiBase<unknown>, beat: Beat): TestPointer {
        const bounds = api.boundsLookup!.findBeat(beat)!.realBounds;
        return new TestPointer(bounds.x + bounds.w / 2, bounds.y + bounds.h / 2);
    }

    function mouseDown(api: AlphaTabApiBase<unknown>, args: TestPointer) {
        api.surface.pointerDown(args.x, args.y);
    }

    function mouseMove(api: AlphaTabApiBase<unknown>, args: TestPointer) {
        api.surface.pointerMove(args.x, args.y);
    }

    function mouseUp(api: AlphaTabApiBase<unknown>, args: TestPointer) {
        api.surface.pointerUp(args.x, args.y);
    }

    async function click(api: AlphaTabApiBase<unknown>, beat: Beat): Promise<void> {
        const args = argsAtBeat(api, beat);
        mouseDown(api, args);
        mouseUp(api, args);

        // the cursor is placed in an invoke queued by the click
        const cursorPlaced = new Completion<boolean>();
        api.uiFacade.beginInvoke(() => cursorPlaced.resolve(true));
        await cursorPlaced.promise;
    }

    function scrollToCursorFromTop(api: AlphaTabApiBase<unknown>): number {
        const scroll = api.uiFacade.getScrollContainer();
        scroll.scrollTop = 0;
        api.scrollToCursor();
        return scroll.scrollTop;
    }

    function trackHighlights(api: AlphaTabApiBase<unknown>): PlaybackHighlightChangeEventArgs[] {
        const highlights: PlaybackHighlightChangeEventArgs[] = [];
        api.playbackRangeHighlightChanged.on(e => {
            highlights.push(e);
        });
        return highlights;
    }

    it('render-during-press-on-single-beat', async () => {
        const api = await createApi();
        mouseDown(api, argsAtBeat(api, beats(api)[1]));

        const highlights = trackHighlights(api);
        await rerender(api);

        expect(highlights.length).toBe(0);

        api.destroy();
    });

    it('render-after-click-without-range-reset', async () => {
        const api = await createApi(s => {
            s.player.resetPlaybackRangeOnClick = false;
        });
        const args = argsAtBeat(api, beats(api)[1]);
        mouseDown(api, args);
        mouseUp(api, args);

        await rerender(api);

        api.destroy();
    });

    it('render-during-press-across-beats-uses-new-layout', async () => {
        const api = await createApi();
        const start = beats(api)[0];
        const end = beats(api)[2];
        mouseDown(api, argsAtBeat(api, start));
        const highlights = trackHighlights(api);
        mouseMove(api, argsAtBeat(api, end));

        expect(highlights.length).toBe(1);
        const oldStartBounds = highlights[0].startBeatBounds!;
        const oldEndBounds = highlights[0].endBeatBounds!;

        await rerender(api);

        expect(highlights.length).toBe(2);
        const refreshed = highlights[1];
        expect(refreshed.startBeat).toBe(start);
        expect(refreshed.endBeat).toBe(end);
        expect(refreshed.startBeatBounds).toBe(api.boundsLookup!.findBeat(start));
        expect(refreshed.endBeatBounds).toBe(api.boundsLookup!.findBeat(end));
        expect(refreshed.startBeatBounds).not.toBe(oldStartBounds);
        expect(refreshed.endBeatBounds).not.toBe(oldEndBounds);

        api.destroy();
    });

    it('api-highlight-survives-render-without-range-selection', async () => {
        const api = await createApi(s => {
            s.player.enablePlaybackRangeSelection = false;
        });
        const start = beats(api)[0];
        const end = beats(api)[3];
        api.highlightPlaybackRange(start, end);

        const highlights = trackHighlights(api);
        await rerender(api);

        expect(highlights.length).toBe(1);
        expect(highlights[0].startBeat).toBe(start);
        expect(highlights[0].endBeat).toBe(end);
        expect(highlights[0].startBeatBounds).toBe(api.boundsLookup!.findBeat(start));

        api.destroy();
    });

    it('release-outside-beats-ends-press', async () => {
        const api = await createApi();
        mouseDown(api, argsAtBeat(api, beats(api)[0]));
        mouseUp(api, new TestPointer(-100, -100));

        const highlights = trackHighlights(api);
        mouseMove(api, argsAtBeat(api, beats(api)[2]));

        expect(highlights.length).toBe(0);

        api.destroy();
    });

    it('scroll-mode-off-at-runtime-page-layout', async () => {
        const api = await createApi(s => {
            s.player.scrollMode = ScrollMode.Continuous;
            s.display.barsPerRow = 1;
        });
        await click(api, api.score!.tracks[0].staves[0].bars[1].voices[0].beats[0]);

        expect(scrollToCursorFromTop(api)).toBeGreaterThan(0);

        api.settings.player.scrollMode = ScrollMode.Off;
        api.updateSettings();
        expect(scrollToCursorFromTop(api)).toBe(0);

        api.settings.player.scrollMode = ScrollMode.Continuous;
        api.updateSettings();
        expect(scrollToCursorFromTop(api)).toBeGreaterThan(0);

        api.destroy();
    });

    describe('clicks', () => {
        function host(api: AlphaTabApiBase<unknown>): SurfaceConnection {
            return (api.platform as TestPlatformFacade).host.connection;
        }

        function recordClicks(api: AlphaTabApiBase<unknown>): string[] {
            const clicks: string[] = [];
            api.beatMouseUp.on(_ => {
                clicks.push('up');
            });
            api.beatClicked.on(b => {
                clicks.push(`beat:${b.index}`);
            });
            api.noteClicked.on(n => {
                clicks.push(`note:${n.beat.index}`);
            });
            return clicks;
        }

        it('click', async () => {
            const api = await createApi();
            const clicks = recordClicks(api);
            const args = argsAtBeat(api, beats(api)[1]);
            host(api).pointerDown(args.x, args.y);
            expect(clicks.join(',')).toBe('');
            host(api).pointerMove(args.x + 1, args.y);
            host(api).pointerUp(args.x + 1, args.y);
            expect(clicks.join(',')).toBe('up,beat:1');
            api.destroy();
        });

        it('press-outside-beats', async () => {
            const api = await createApi();
            const clicks = recordClicks(api);
            const args = argsAtBeat(api, beats(api)[1]);
            host(api).pointerDown(-100, -100);
            host(api).pointerUp(args.x, args.y);
            expect(clicks.join(',')).toBe('');
            api.destroy();
        });

        it('drag-selection', async () => {
            const api = await createApi();
            const clicks = recordClicks(api);
            const start = argsAtBeat(api, beats(api)[0]);
            const end = argsAtBeat(api, beats(api)[2]);
            host(api).pointerDown(start.x, start.y);
            host(api).pointerMove(end.x, end.y);
            host(api).pointerUp(end.x, end.y);

            // also when it ends where it started
            host(api).pointerDown(start.x, start.y);
            host(api).pointerMove(end.x, end.y);
            host(api).pointerMove(start.x, start.y);
            host(api).pointerUp(start.x, start.y);
            expect(clicks.join(',')).toBe('up,up');
            api.destroy();
        });

        it('hold-without-movement', async () => {
            const api = await createApi();
            const clicks = recordClicks(api);
            const args = argsAtBeat(api, beats(api)[1]);
            host(api).pointerDown(args.x, args.y, null, true);
            host(api).pointerUp(args.x, args.y);
            expect(clicks.join(',')).toBe('up');

            // the next tap is a click again
            host(api).pointerDown(args.x, args.y);
            host(api).pointerUp(args.x, args.y);
            expect(clicks.join(',')).toBe('up,up,beat:1');
            api.destroy();
        });

        it('cancel', async () => {
            const api = await createApi();
            const clicks = recordClicks(api);
            const args = argsAtBeat(api, beats(api)[1]);
            host(api).pointerDown(args.x, args.y);
            host(api).pointerCancel();
            expect(clicks.join(',')).toBe('up');
            api.destroy();
        });

        it('movement-without-range-selection', async () => {
            const api = await createApi(s => {
                s.player.enablePlaybackRangeSelection = false;
            });
            const clicks = recordClicks(api);
            const start = argsAtBeat(api, beats(api)[0]);
            const end = argsAtBeat(api, beats(api)[2]);
            host(api).pointerDown(start.x, start.y);
            host(api).pointerMove(end.x, end.y);
            host(api).pointerUp(end.x, end.y);
            expect(clicks.join(',')).toBe('up,beat:0');
            api.destroy();
        });

        it('note-click', async () => {
            const api = await createApi(s => {
                s.core.includeNoteBounds = true;
            });
            const clicks = recordClicks(api);
            const beat = beats(api)[1];
            const head = api.boundsLookup!.findBeat(beat)!.notes![0].noteHeadBounds;
            const x = head.x + head.w / 2;
            const y = head.y + head.h / 2;
            host(api).pointerDown(x, y);
            host(api).pointerUp(x, y);
            expect(clicks.join(',')).toBe('up,beat:1,note:1');

            clicks.splice(0, clicks.length);
            host(api).pointerDown(x, y, null, true);
            host(api).pointerUp(x, y);
            expect(clicks.join(',')).toBe('up');
            api.destroy();
        });
    });

    describe('range-highlight', () => {
        const bar = 3840;

        function beat(api: AlphaTabApiBase<unknown>, barIndex: number, beatIndex: number, track: number = 0): Beat {
            return api.score!.tracks[track].staves[0].bars[barIndex].voices[0].beats[beatIndex];
        }

        async function load(api: AlphaTabApiBase<unknown>, tex: string, tracks?: number[]): Promise<void> {
            await untilRendered(api, () => api.renderScore(ScoreLoader.loadAlphaTex(tex, api.settings), tracks ?? [0]));
        }

        /**
         * Renders again with other positions.
         */
        async function moveLayout(api: AlphaTabApiBase<unknown>): Promise<void> {
            api.settings.display.scale = api.settings.display.scale === 1 ? 1.5 : 1;
            api.updateSettings();
            await rerender(api);
        }

        function labelAt(api: AlphaTabApiBase<unknown>, x: number, y: number): string {
            const found = api.boundsLookup!.getBeatAtPos(x, y);
            return found ? `${found.voice.bar.index}.${found.index}` : '?';
        }

        /**
         * The first and last beat below the drawn highlight in the current layout, as `bar.beat`.
         */
        function drawn(api: AlphaTabApiBase<unknown>): string {
            const cursors = api.surface.cursors;
            if (cursors.selectionCount === 0) {
                return 'none';
            }
            const first = cursors.selectionInto(0, new Bounds());
            const last = cursors.selectionInto(cursors.selectionCount - 1, new Bounds());
            return `${labelAt(api, first.x + 2, first.y + 2)}-${labelAt(api, last.x + last.w - 2, last.y + 2)}`;
        }

        async function expectDrawn(api: AlphaTabApiBase<unknown>, expected: string): Promise<void> {
            expect(drawn(api)).toBe(expected);
            await moveLayout(api);
            expect(drawn(api)).toBe(expected);
        }

        function drag(api: AlphaTabApiBase<unknown>, start: Beat, end: Beat): void {
            mouseDown(api, argsAtBeat(api, start));
            mouseMove(api, argsAtBeat(api, end));
            mouseUp(api, argsAtBeat(api, end));
        }

        function range(startTick: number, endTick: number): PlaybackRange {
            const value = new PlaybackRange();
            value.startTick = startTick;
            value.endTick = endTick;
            return value;
        }

        function expectRange(api: AlphaTabApiBase<unknown>, startTick: number, endTick: number): void {
            expect(api.playbackRange).toBeTruthy();
            expect(api.playbackRange!.startTick).toBe(startTick);
            expect(api.playbackRange!.endTick).toBe(endTick);
            expect(api.tickCache!.playbackRange!.startTick).toBe(startTick);
        }

        it('set-range', async () => {
            const api = await createApi();
            api.playbackRange = range(960, 4800);
            await expectDrawn(api, '0.1-1.0');
            expectRange(api, 960, 4800);
            api.destroy();
        });

        it('set-range-ending-on-bar-line', async () => {
            const api = await createApi();
            api.playbackRange = range(0, bar);
            await expectDrawn(api, '0.0-0.3');
            api.playbackRange = range(bar, 2 * bar);
            await expectDrawn(api, '1.0-1.3');
            api.destroy();
        });

        it('set-range-of-one-beat', async () => {
            const api = await createApi();
            await load(api, 'C4.1 | D4.1 | E4.1');
            api.playbackRange = range(bar, 2 * bar);
            await expectDrawn(api, '1.0-1.0');
            api.destroy();
        });

        it('range-ends-behind-the-target-of-a-bend', async () => {
            const api = await createApi();
            await load(api, '\\staff {score tabs} :4 3.3 3.3{b (0 4)} 5.3 5.3');
            const highlights = trackHighlights(api);
            const start = beat(api, 0, 0);
            const end = beat(api, 0, 1);
            const bend = api.boundsLookup!.findBeat(end)!;
            const bendEnd = bend.realBounds.x + bend.realBounds.w;

            api.highlightPlaybackRange(start, end);
            let block = highlights[highlights.length - 1].highlightBlocks![0];
            expect(block.x + block.w).toBeCloseTo(bendEnd, 6);

            // the worker reports the target as second box of the beat, see WorkerScoreRenderer.test.ts
            const target = new BeatBounds();
            target.beat = end;
            target.visualBounds = new Bounds(bendEnd, bend.realBounds.y, 30, bend.realBounds.h);
            target.realBounds = new Bounds(bendEnd, bend.realBounds.y, 30, bend.realBounds.h);
            bend.barBounds.addBeat(target);

            api.highlightPlaybackRange(start, end);
            const highlight = highlights[highlights.length - 1];
            block = highlight.highlightBlocks![0];
            expect(block.x + block.w).toBeCloseTo(bendEnd + 30, 6);
            expect(highlight.endBeatBounds).toBe(bend);
            api.destroy();
        });

        it('set-range-after-drag', async () => {
            const api = await createApi();
            drag(api, beat(api, 0, 0), beat(api, 0, 2));
            api.playbackRange = range(bar, 2 * bar - 960);
            await expectDrawn(api, '1.0-1.2');
            api.destroy();
        });

        it('remove-range-after-drag', async () => {
            const api = await createApi();
            drag(api, beat(api, 0, 0), beat(api, 0, 2));
            api.playbackRange = null;
            await expectDrawn(api, 'none');
            api.destroy();
        });

        it('highlight-keeps-range', async () => {
            const api = await createApi();
            api.playbackRange = range(0, bar);
            api.highlightPlaybackRange(beat(api, 1, 0), beat(api, 1, 2));
            await expectDrawn(api, '1.0-1.2');
            expectRange(api, 0, bar);
            api.destroy();
        });

        it('highlight-of-one-beat-shows-nothing', async () => {
            const api = await createApi();
            api.playbackRange = range(0, bar);
            api.highlightPlaybackRange(beat(api, 1, 0), beat(api, 1, 0));
            await expectDrawn(api, 'none');
            api.destroy();
        });

        it('drag-keeps-range-until-release', async () => {
            const api = await createApi();
            api.playbackRange = range(0, bar);
            mouseDown(api, argsAtBeat(api, beat(api, 1, 1)));
            await expectDrawn(api, '0.0-0.3');
            mouseMove(api, argsAtBeat(api, beat(api, 1, 3)));
            await expectDrawn(api, '1.1-1.3');
            // back on the pressed beat the last selection stays
            mouseMove(api, argsAtBeat(api, beat(api, 1, 1)));
            await expectDrawn(api, '1.1-1.3');
            expectRange(api, 0, bar);
            mouseUp(api, argsAtBeat(api, beat(api, 1, 3)));
            await expectDrawn(api, '1.1-1.3');
            expectRange(api, bar + 960, 2 * bar - 50);
            api.destroy();
        });

        it('backward-drag', async () => {
            const api = await createApi();
            mouseDown(api, argsAtBeat(api, beat(api, 1, 1)));
            mouseMove(api, argsAtBeat(api, beat(api, 0, 3)));
            mouseMove(api, argsAtBeat(api, beat(api, 0, 2)));
            await expectDrawn(api, '0.2-1.1');
            mouseUp(api, argsAtBeat(api, beat(api, 0, 2)));
            await expectDrawn(api, '0.2-1.1');
            expectRange(api, 1920, bar + 1920 - 50);
            api.destroy();
        });

        it('apply-keeps-the-exact-beats', async () => {
            const api = await createApi();
            // the ticks of the range alone lead to the beats of the first voice
            await load(api, '\\track \\staff \\voice C4.4 D4 E4 F4 \\voice C3.4 D3 E3 F3');
            const voice = api.score!.tracks[0].staves[0].bars[0].voices[1];
            const highlights = trackHighlights(api);
            api.highlightPlaybackRange(voice.beats[3], voice.beats[1]);
            api.applyPlaybackRangeFromHighlight();
            expectRange(api, 960, bar - 50);
            expect(api.tickPosition).toBe(960);
            await moveLayout(api);
            const last = highlights[highlights.length - 1];
            expect(last.startBeat).toBe(voice.beats[1]);
            expect(last.endBeat).toBe(voice.beats[3]);

            // also after a further selection was cancelled
            api.highlightPlaybackRange(voice.beats[0], voice.beats[1]);
            api.clearPlaybackRangeHighlight();
            expect(highlights[highlights.length - 1].startBeat).toBe(voice.beats[1]);
            expect(highlights[highlights.length - 1].endBeat).toBe(voice.beats[3]);
            api.destroy();
        });

        it('clear-selection-returns-to-range', async () => {
            const api = await createApi();
            api.playbackRange = range(0, bar);
            api.highlightPlaybackRange(beat(api, 1, 0), beat(api, 1, 2));
            api.clearPlaybackRangeHighlight();
            await expectDrawn(api, '0.0-0.3');
            expectRange(api, 0, bar);
            api.destroy();
        });

        it('clear-selection-without-range', async () => {
            const api = await createApi();
            api.highlightPlaybackRange(beat(api, 1, 0), beat(api, 1, 2));
            const highlights = trackHighlights(api);
            api.clearPlaybackRangeHighlight();
            expect(highlights.length).toBe(1);
            expect(highlights[0].startBeat).toBeUndefined();
            await expectDrawn(api, 'none');
            expect(api.playbackRange).toBeNull();
            api.destroy();
        });

        it('clear-without-selection', async () => {
            const api = await createApi();
            drag(api, beat(api, 0, 0), beat(api, 0, 2));
            const highlights = trackHighlights(api);
            api.clearPlaybackRangeHighlight();
            expect(highlights.length).toBe(0);
            await expectDrawn(api, '0.0-0.2');
            expectRange(api, 0, 2880 - 50);
            api.destroy();
        });

        it('clear-during-drag-cancels-it', async () => {
            const api = await createApi();
            drag(api, beat(api, 0, 0), beat(api, 0, 2));
            let released = 0;
            api.beatMouseUp.on(_ => {
                released++;
            });
            mouseDown(api, argsAtBeat(api, beat(api, 1, 0)));
            mouseMove(api, argsAtBeat(api, beat(api, 1, 2)));
            api.clearPlaybackRangeHighlight();
            await expectDrawn(api, '0.0-0.2');
            mouseMove(api, argsAtBeat(api, beat(api, 1, 3)));
            mouseUp(api, argsAtBeat(api, beat(api, 1, 3)));
            await expectDrawn(api, '0.0-0.2');
            expectRange(api, 0, 2880 - 50);
            expect(released).toBe(1);
            api.destroy();
        });

        it('clear-on-mouse-down-keeps-the-drag', async () => {
            const api = await createApi();
            api.beatMouseDown.on(_ => {
                api.clearPlaybackRangeHighlight();
            });
            drag(api, beat(api, 0, 1), beat(api, 0, 2));
            await expectDrawn(api, '0.1-0.2');
            expectRange(api, 960, 2880 - 50);
            api.destroy();
        });

        it('highlight-on-mouse-down-is-applied', async () => {
            const api = await createApi();
            api.beatMouseDown.on(b => {
                const barBeats = b.voice.beats;
                api.highlightPlaybackRange(barBeats[0], barBeats[barBeats.length - 1]);
            });
            await click(api, beat(api, 1, 1));
            await expectDrawn(api, '1.0-1.3');
            expectRange(api, bar, 2 * bar - 50);
            api.destroy();
        });

        it('custom-drag-of-the-documentation', async () => {
            const api = await createApi(s => {
                s.player.enablePlaybackRangeSelection = false;
                s.player.enableSeekToClick = false;
            });
            let dragStart: Beat | null = null;
            api.beatMouseDown.on(b => {
                dragStart = b;
            });
            api.beatMouseMove.on(b => {
                if (!dragStart || b === dragStart) {
                    return;
                }
                api.highlightPlaybackRange(dragStart, b);
            });
            api.beatMouseUp.on(b => {
                if (!dragStart || !b || b === dragStart) {
                    api.clearPlaybackRangeHighlight();
                    dragStart = null;
                    return;
                }
                api.applyPlaybackRangeFromHighlight();
                dragStart = null;
            });

            drag(api, beat(api, 0, 1), beat(api, 0, 2));
            await expectDrawn(api, '0.1-0.2');
            expectRange(api, 960, 2880 - 50);

            mouseDown(api, argsAtBeat(api, beat(api, 1, 0)));
            expect(drawn(api)).toBe('0.1-0.2');
            mouseMove(api, argsAtBeat(api, beat(api, 1, 1)));
            expect(drawn(api)).toBe('1.0-1.1');
            mouseMove(api, argsAtBeat(api, beat(api, 1, 0)));
            mouseUp(api, argsAtBeat(api, beat(api, 1, 0)));
            await expectDrawn(api, '0.1-0.2');
            expectRange(api, 960, 2880 - 50);
            api.destroy();
        });

        it('click-with-range-reset', async () => {
            const api = await createApi();
            drag(api, beat(api, 0, 0), beat(api, 0, 2));
            await click(api, beat(api, 1, 1));
            expect(api.playbackRange).toBeNull();
            expect(api.tickPosition).toBe(bar + 960);
            await expectDrawn(api, 'none');
            api.destroy();
        });

        it('click-without-range-reset', async () => {
            const api = await createApi(s => {
                s.player.resetPlaybackRangeOnClick = false;
            });
            drag(api, beat(api, 0, 0), beat(api, 0, 2));
            await click(api, beat(api, 0, 1));
            expect(api.tickPosition).toBe(960);
            await expectDrawn(api, '0.0-0.2');
            await click(api, beat(api, 1, 1));
            expect(api.tickPosition).toBe(2880 - 50);
            await expectDrawn(api, '0.0-0.2');
            expectRange(api, 0, 2880 - 50);
            api.destroy();
        });

        const twoTracks = '\\track C4.4 D4 E4 F4 | G4.4 A4 B4 C5 \\track C3.2 D3.2 | E3.2 F3.2';

        it('other-tracks', async () => {
            const api = await createApi();
            await load(api, twoTracks, [0]);
            drag(api, beat(api, 0, 1), beat(api, 1, 1));
            const highlights = trackHighlights(api);

            await untilRendered(api, () => api.renderTracks([api.score!.tracks[1]]));
            expect(drawn(api)).toBe('0.0-1.0');
            expect(highlights[0].startBeat).toBe(beat(api, 0, 0, 1));

            api.highlightPlaybackRange(beat(api, 1, 0, 1), beat(api, 1, 1, 1));
            await untilRendered(api, () => api.renderTracks(api.score!.tracks));
            expect(highlights[highlights.length - 1].startBeat).toBe(beat(api, 1, 0, 1));

            await untilRendered(api, () => api.renderTracks([api.score!.tracks[0]]));
            await expectDrawn(api, '0.1-1.1');
            expectRange(api, 960, bar + 1920 - 50);
            api.destroy();
        });

        it('beats-outside-the-displayed-bars', async () => {
            const api = await createApi();
            drag(api, beat(api, 0, 0), beat(api, 0, 2));
            api.highlightPlaybackRange(beat(api, 0, 1), beat(api, 0, 3));
            api.settings.display.startBar = 2;
            api.settings.display.barCount = 1;
            api.updateSettings();
            await rerender(api);
            expect(drawn(api)).toBe('none');
            api.highlightPlaybackRange(beat(api, 0, 1), beat(api, 1, 3));
            await expectDrawn(api, 'none');
            api.clearPlaybackRangeHighlight();
            await expectDrawn(api, 'none');
            expectRange(api, 0, 2880 - 50);

            api.settings.display.startBar = 1;
            api.settings.display.barCount = -1;
            api.updateSettings();
            await rerender(api);
            expect(drawn(api)).toBe('0.0-0.2');
            api.destroy();
        });

        it('another-score', async () => {
            const api = await createApi();
            drag(api, beat(api, 0, 0), beat(api, 0, 2));
            mouseDown(api, argsAtBeat(api, beat(api, 1, 0)));
            mouseMove(api, argsAtBeat(api, beat(api, 1, 2)));
            let hasRangeOnLoad = true;
            let drawnOnLoad = '';
            api.scoreLoaded.on(_ => {
                hasRangeOnLoad = api.playbackRange !== null;
                drawnOnLoad = drawn(api);
            });
            await load(api, 'C4.4 D4 E4 F4 | G4 A4 B4 C5');
            expect(hasRangeOnLoad).toBe(false);
            expect(drawnOnLoad).toBe('none');
            expect(api.playbackRange).toBeNull();
            expect(api.tickCache!.playbackRange).toBeNull();

            // the press ended with the score
            mouseMove(api, argsAtBeat(api, beat(api, 0, 3)));
            mouseUp(api, argsAtBeat(api, beat(api, 0, 3)));
            await expectDrawn(api, 'none');
            expect(api.playbackRange).toBeNull();
            api.tickPosition = bar + 960;
            expect(api.tickPosition).toBe(bar + 960);
            api.destroy();
        });

        it('range-set-in-score-loaded', async () => {
            const api = await createApi();
            drag(api, beat(api, 0, 0), beat(api, 0, 2));
            api.scoreLoaded.on(_ => {
                api.playbackRange = range(bar, 2 * bar);
            });
            await load(api, 'C4.4 D4 E4 F4 | G4 A4 B4 C5');
            await expectDrawn(api, '1.0-1.3');
            expectRange(api, bar, 2 * bar);
            api.destroy();
        });

        it('midi-of-the-same-score-loaded-again', async () => {
            const api = await createApi();
            drag(api, beat(api, 0, 0), beat(api, 0, 2));
            api.highlightPlaybackRange(beat(api, 1, 0), beat(api, 1, 2));
            api.loadMidiForScore();
            await expectDrawn(api, '1.0-1.2');
            api.clearPlaybackRangeHighlight();
            await expectDrawn(api, '0.0-0.2');
            expectRange(api, 0, 2880 - 50);
            api.destroy();
        });

        it('render-without-highlight-sends-no-event', async () => {
            const api = await createApi();
            const highlights = trackHighlights(api);
            await moveLayout(api);
            expect(highlights.length).toBe(0);
            api.destroy();
        });
    });
});

/**
 * A multi-bar rest is one symbol with one long beat: the cursor, clicks and ranges work with that beat.
 * The multi-bar rest groups the cursor follows (tick cache) must be the ones the layout renders,
 * also after the layout mode changes at runtime.
 */
import type { AlphaTabApiBase } from '@coderline/alphatab/AlphaTabApiBase';
import type { ICursorHandler } from '@coderline/alphatab/CursorHandler';
import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { LayoutMode } from '@coderline/alphatab/LayoutMode';
import type { MidiTickLookupFindBeatResultCursorMode } from '@coderline/alphatab/midi/MidiTickLookup';
import { PlayerMode } from '@coderline/alphatab/PlayerSettings';
import type { Cursors } from '@coderline/alphatab/platform/Cursors';
import type { IContainer } from '@coderline/alphatab/platform/IContainer';
import type { ScoreRenderer } from '@coderline/alphatab/rendering/ScoreRenderer';
import type { ScoreRendererWrapper } from '@coderline/alphatab/rendering/ScoreRendererWrapper';
import type { BeatBounds } from '@coderline/alphatab/rendering/utils/BeatBounds';
import { Settings } from '@coderline/alphatab/Settings';
import { PlaybackRange } from '@coderline/alphatab/synth/PlaybackRange';
import { Completion } from 'test/Completion';
import { TestPlatformFacade } from 'test/TestPlatformFacade';
import { TestUiFacade } from 'test/visualTests/TestUiFacade';
import { VisualTestHelper } from 'test/visualTests/VisualTestHelper';
import { describe, expect, it } from 'vitest';
import { TestPlatform } from 'test/TestPlatform';

/**
 * Records where the cursors are placed and moved to.
 * @internal
 */
class MultiBarRestCursorHandler implements ICursorHandler {
    public barIndex: number = -1;
    public x: number = -1;
    public placed: number = 0;
    public transitions: number[][] = [];

    public onAttach(_cursors: Cursors): void {}
    public onDetach(_cursors: Cursors): void {}
    public placeBarCursor(_barCursor: IContainer, beatBounds: BeatBounds): void {
        this.barIndex = beatBounds.barBounds.masterBarBounds.index;
    }
    public placeBeatCursor(_beatCursor: IContainer, _beatBounds: BeatBounds, startBeatX: number): void {
        this.x = startBeatX;
        this.placed++;
    }
    public transitionBeatCursor(
        _beatCursor: IContainer,
        _beatBounds: BeatBounds,
        startBeatX: number,
        nextBeatX: number,
        duration: number,
        _cursorMode: MidiTickLookupFindBeatResultCursorMode
    ): void {
        this.transitions.push([startBeatX, nextBeatX, duration]);
    }
}

/**
 * An API showing a score with multi-bar rests, 2000 ms per bar.
 * @internal
 */
class MultiBarRestFixture {
    public readonly api: AlphaTabApiBase<unknown>;
    public readonly facade: TestPlatformFacade;
    public readonly cursor: MultiBarRestCursorHandler = new MultiBarRestCursorHandler();
    public readonly playedBeats: string[] = [];

    public constructor(api: AlphaTabApiBase<unknown>, facade: TestPlatformFacade) {
        this.api = api;
        this.facade = facade;
        api.customCursorHandler = this.cursor;
        api.playedBeatChanged.on(b => {
            this.playedBeats.push(`${b.voice.bar.index}.${b.index}`);
        });
    }

    public bounds(barIndex: number): BeatBounds {
        return this.api.boundsLookup!.findMasterBarByIndex(barIndex)!.bars[0].beats[0];
    }

    /** The position after the given part of the rest at bar 1, the next beat being at bar 5. */
    public restX(ratio: number): number {
        const startX = this.bounds(1).onNotesX;
        return startX + (this.bounds(5).onNotesX - startX) * ratio;
    }

    public async flush(): Promise<void> {
        for (let i = 0; i < 5; i++) {
            const turn = new Completion<boolean>();
            TestPlatform.runLater(() => turn.resolve(true));
            await turn.promise;
        }
    }

    public async seek(tick: number): Promise<void> {
        this.api.tickPosition = tick;
        await this.flush();
    }

    /** Without a sound font the playback runs silently on the platform clock. */
    public async advance(time: number): Promise<void> {
        for (let t = 0; t < time; t += 100) {
            this.facade.synthOutputs.time.advance(100);
            await this.flush();
        }
    }

    public pointer(barIndex: number, beatIndex: number, ratio: number): number[] {
        const bounds = this.api.boundsLookup!.findMasterBarByIndex(barIndex)!.bars[0].beats[beatIndex].realBounds;
        return [bounds.x + bounds.w * ratio, bounds.y + bounds.h / 2];
    }

    public async drag(from: number[], to: number[]): Promise<void> {
        const surface = this.api.surface;
        surface.pointerDown(from[0], from[1]);
        surface.pointerMove(to[0], to[1]);
        surface.pointerUp(to[0], to[1]);
        await this.flush();
    }
}

describe('AlphaTabApiMultiBarRestTests', () => {
    function describeGroups(info: Map<number, number[]> | null): string {
        if (!info) {
            return 'none';
        }
        const keys: number[] = [];
        for (const key of info.keys()) {
            keys.push(key);
        }
        keys.sort((a, b) => a - b);
        const parts: string[] = [];
        for (const key of keys) {
            parts.push(`${key}:${info.get(key)!.join(',')}`);
        }
        return parts.join(' ');
    }

    function layoutGroups(api: AlphaTabApiBase<unknown>): string {
        const wrapper = api.renderer as unknown as ScoreRendererWrapper;
        return describeGroups((wrapper.instance as unknown as ScoreRenderer).layout!.multiBarRestInfo);
    }

    function tickCacheGroups(api: AlphaTabApiBase<unknown>): string {
        return describeGroups(api.tickCache!.multiBarRestInfo);
    }

    async function renderAndWait(api: AlphaTabApiBase<unknown>, action: () => void): Promise<void> {
        const rendered = new Completion<boolean>();
        const unsubscribe = api.postRenderFinished.on(() => rendered.resolve(true));
        try {
            action();
            await rendered.promise;
        } finally {
            unsubscribe();
        }
    }

    it('keeps the playback cursor in sync when the additional singer changes', async () => {
        const fixture = await createFixture(
            '\\track {multiBarRest} :1 C4 | r | r | r | r | r | C4 \\track "Singer" \\lyrics "Word" :1 r | r | r | C4 | r | r | r'
        );
        const api = fixture.api;
        try {
            expect(layoutGroups(api)).toBe('1:2,3,4,5');
            for (const index of [1, -1]) {
                await renderAndWait(api, () => {
                    api.settings.notation.additionalLyricsTrackIndex = index;
                    api.updateSettings();
                    api.render();
                });
                expect(layoutGroups(api)).toBe(index === 1 ? '1:2 4:5' : '1:2,3,4,5');
                expect(tickCacheGroups(api)).toBe(layoutGroups(api));
            }
        } finally {
            api.destroy();
        }
    });

    it('tick-cache-follows-layout-mode', async () => {
        await VisualTestHelper.prepareAlphaSkia();
        const settings = new Settings();
        VisualTestHelper.prepareSettingsForTest(settings);
        settings.player.playerMode = PlayerMode.Disabled;
        settings.display.layoutMode = LayoutMode.Page;

        const score = ScoreLoader.loadAlphaTex('\\track { multiBarRest } :1 C4 | r | r | r | r | r | r | C4', settings);
        score.tracks[0].addLineBreaks(2);
        score.tracks[0].addLineBreaks(4);

        const platform = new TestPlatformFacade();
        platform.host.width = 1300;
        const api = TestUiFacade.createTestApi(platform, settings);
        try {
            await renderAndWait(api, () => api.renderScore(score, [0]));
            // Page ignores the forced breaks
            expect(layoutGroups(api)).toBe('1:2,3,4,5,6');
            expect(tickCacheGroups(api)).toBe(layoutGroups(api));

            await renderAndWait(api, () => {
                api.settings.display.layoutMode = LayoutMode.Parchment;
                api.updateSettings();
                api.render();
            });
            // Parchment ends the groups at the forced breaks before bars 2 and 4
            expect(layoutGroups(api)).toBe('2:3 4:5,6');
            expect(tickCacheGroups(api)).toBe(layoutGroups(api));

            await renderAndWait(api, () => {
                api.settings.display.layoutMode = LayoutMode.Page;
                api.updateSettings();
                api.render();
            });
            expect(layoutGroups(api)).toBe('1:2,3,4,5,6');
            expect(tickCacheGroups(api)).toBe(layoutGroups(api));
        } finally {
            api.destroy();
        }
    });

    /** The bars 1 to 4 are one multi-bar rest. */
    const restTex = '\\track {multiBarRest} \\tempo 120 . C4.4*4 | r.1 | r.1 | r.1 | r.1 | C4.4*4 | C4.4*4';

    async function createFixture(tex: string, configure?: (settings: Settings) => void): Promise<MultiBarRestFixture> {
        const settings = new Settings();
        settings.core.engine = 'svg';
        settings.player.playerMode = PlayerMode.EnabledSynthesizer;
        settings.player.enableCursor = true;
        settings.player.enablePlaybackRangeSelection = true;
        configure?.(settings);
        const facade = new TestPlatformFacade();
        facade.host.width = 1300;
        const api = TestUiFacade.createTestApi(facade, settings);
        await renderAndWait(api, () => api.renderScore(ScoreLoader.loadAlphaTex(tex, settings), [0]));
        const f = new MultiBarRestFixture(api, facade);
        await f.flush();
        return f;
    }

    async function testPlayback(layoutMode: LayoutMode): Promise<void> {
        const f = await createFixture(restTex, s => {
            s.display.layoutMode = layoutMode;
        });
        f.api.tickPosition = 2880;
        f.api.play();
        await f.advance(400);
        f.cursor.transitions.splice(0, f.cursor.transitions.length);
        await f.advance(8600);

        expect(f.playedBeats.join(' ')).toBe('0.3 1.0 5.0');
        // one movement over the rest, one from there to the next beat
        expect(f.cursor.transitions.length).toBe(2);
        const rest = f.cursor.transitions[0];
        expect(rest[0]).toBeCloseTo(f.restX(0), -1);
        expect(rest[1]).toBe(f.restX(1));
        expect(rest[2]).toBeGreaterThan(7800);
        expect(f.cursor.transitions[1][0]).toBeCloseTo(f.restX(1), -1);
        f.api.destroy();
    }

    it('playback-moves-across-the-rest-page', () => testPlayback(LayoutMode.Page));
    it('playback-moves-across-the-rest-horizontal', () => testPlayback(LayoutMode.Horizontal));

    it('playback-loops-within-the-rest', async () => {
        const f = await createFixture(restTex);
        const range = new PlaybackRange();
        range.startTick = 2 * 3840;
        range.endTick = 3 * 3840;
        f.api.playbackRange = range;
        f.api.isLooping = true;
        f.api.play();
        await f.advance(1800);
        const placed = f.cursor.placed;
        await f.advance(400);
        expect(f.cursor.placed).toBe(placed + 1);
        // the range starts after a quarter of the rest and ends in the middle
        expect(f.cursor.x).toBeCloseTo(f.restX(0.25), -1);
        expect(f.cursor.x).toBeLessThan(f.restX(0.3));
        f.api.destroy();
    });

    it('seek-to-every-bar', async () => {
        const f = await createFixture(restTex);
        for (let i = 0; i < 4; i++) {
            await f.seek((i + 1) * 3840 + 1920);
            expect(f.cursor.barIndex).toBe(1);
            expect(f.cursor.x).toBeCloseTo(f.restX((i + 0.5) / 4), 3);
        }
        await f.seek(5 * 3840);
        expect(f.cursor.barIndex).toBe(5);
        expect(f.cursor.x).toBe(f.restX(1));
        f.api.destroy();
    });

    it('click-selects-the-first-bar', async () => {
        const f = await createFixture(restTex);
        const point = f.pointer(1, 0, 0.9);
        await f.drag(point, point);
        expect(f.api.tickPosition).toBe(3840);
        expect(f.cursor.barIndex).toBe(1);
        expect(f.cursor.x).toBe(f.restX(0));
        f.api.destroy();
    });

    async function testDrag(from: number[], to: number[], startTick: number, endTick: number): Promise<void> {
        const f = await createFixture(restTex);
        await f.drag(f.pointer(from[0], from[1], 0.5), f.pointer(to[0], to[1], 0.5));
        expect(f.api.playbackRange!.startTick).toBe(startTick);
        expect(f.api.playbackRange!.endTick).toBe(endTick - 50);
        f.api.destroy();
    }

    it('dragging-onto-the-rest-selects-all-its-bars', () => testDrag([0, 1], [1, 0], 960, 5 * 3840));
    it('dragging-from-the-rest-starts-at-its-first-bar', () => testDrag([1, 0], [5, 1], 3840, 5 * 3840 + 1920));
    it('dragging-back-onto-the-rest-starts-at-its-first-bar', () => testDrag([5, 1], [1, 0], 3840, 5 * 3840 + 1920));

    it('a-rest-only-in-the-second-voice-has-bounds', async () => {
        const f = await createFixture(
            '\\track {multiBarRest} \\tempo 120 . \\voice C4.4*4 | | | \\voice r.1 | r.1 | r.1'
        );
        expect(f.api.boundsLookup!.findMasterBarByIndex(2)).toBe(null);
        const voices = f.bounds(1).barBounds.beats.map(b => b.beat.voice.index);
        expect(voices.join(' ')).toBe('0 1');
        await f.seek(2 * 3840);
        expect(f.cursor.barIndex).toBe(1);
        f.api.destroy();
    });
});

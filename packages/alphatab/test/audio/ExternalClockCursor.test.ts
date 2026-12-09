/**
 * The cursor of an API following a backing track whose time changes rarely. The test UI facade
 * runs the cursor updates on `setImmediate`, so web-only.
 *
 * @target web
 */

import { AlphaTabApiBase } from '@coderline/alphatab/AlphaTabApiBase';
import type { ICursorHandler } from '@coderline/alphatab/CursorHandler';
import {
    EventEmitter,
    EventEmitterOfT,
    type IEventEmitter,
    type IEventEmitterOfT
} from '@coderline/alphatab/EventEmitter';
import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import type { MidiTickLookupFindBeatResultCursorMode } from '@coderline/alphatab/midi/MidiTickLookup';
import type { BackingTrack } from '@coderline/alphatab/model/BackingTrack';
import type { Score } from '@coderline/alphatab/model/Score';
import { PlayerMode } from '@coderline/alphatab/PlayerSettings';
import type { Cursors } from '@coderline/alphatab/platform/Cursors';
import type { IContainer } from '@coderline/alphatab/platform/IContainer';
import type { BeatBounds } from '@coderline/alphatab/rendering/utils/BeatBounds';
import { Settings } from '@coderline/alphatab/Settings';
import type { IBackingTrackSynthOutput } from '@coderline/alphatab/synth/IBackingTrackSynthOutput';
import type { ISynthOutputDevice } from '@coderline/alphatab/synth/ISynthOutput';
import type { ManualSynthTime } from 'test/audio/InProcessSynthOutput';
import { TestUiFacade } from 'test/visualTests/TestUiFacade';
import { describe, expect, it } from 'vitest';

/** Counts how often the beat cursor is placed instead of animated. */
class CountingCursorHandler implements ICursorHandler {
    public placed: number = 0;
    public transitions: number = 0;
    /** The `playedBeatChanged` events counted alongside. */
    public beats: number = 0;

    public onAttach(_cursors: Cursors): void {}

    public onDetach(_cursors: Cursors): void {}

    public placeBarCursor(_barCursor: IContainer, _beatBounds: BeatBounds): void {}

    public placeBeatCursor(_beatCursor: IContainer, _beatBounds: BeatBounds, _startBeatX: number): void {
        this.placed++;
    }

    public transitionBeatCursor(
        _beatCursor: IContainer,
        _beatBounds: BeatBounds,
        _startBeatX: number,
        _nextBeatX: number,
        _duration: number,
        _cursorMode: MidiTickLookupFindBeatResultCursorMode
    ): void {
        this.transitions++;
    }
}

/** A backing track whose time advances with the manual clock of the test. */
class SteppedMedia implements IBackingTrackSynthOutput {
    public time: number = 0;
    public clock: ManualSynthTime | null = null;

    public advance(ms: number): void {
        this.clock?.advance(ms);
        this.time += ms;
        (this.timeUpdate as EventEmitterOfT<number>).trigger(this.time);
    }

    public timeUpdate: IEventEmitterOfT<number> = new EventEmitterOfT<number>();
    public backingTrackDuration: number = 32000;
    public playbackRate: number = 1;
    public masterVolume: number = 1;
    public sampleRate: number = 44100;
    public seekTo(time: number): void {
        this.time = time;
    }
    public loadBackingTrack(_backingTrack: BackingTrack): void {}
    public open(_bufferTimeInMilliseconds: number): void {
        (this.ready as EventEmitter).trigger();
    }
    public play(): void {}
    public destroy(): void {}
    public pause(): void {}
    public addSamples(_samples: Float32Array): void {}
    public resetSamples(): void {}
    public activate(): void {}
    public ready: IEventEmitter = new EventEmitter();
    public samplesPlayed: IEventEmitterOfT<number> = new EventEmitterOfT<number>();
    public sampleRequest: IEventEmitter = new EventEmitter();
    public async enumerateOutputDevices(): Promise<ISynthOutputDevice[]> {
        return [];
    }
    public async setOutputDevice(_device: ISynthOutputDevice | null): Promise<void> {}
    public async getOutputDevice(): Promise<ISynthOutputDevice | null> {
        return null;
    }
}

describe('ExternalClockCursorTests', () => {
    /** 16 bars of quarter notes at 120 BPM: one beat every 500 ms. */
    const tex = `\\tempo 120 . ${Array(16).fill('C4.4*4').join(' | ')}`;

    function nextMacrotask(): Promise<void> {
        return new Promise<void>(resolve => setImmediate(resolve));
    }

    async function countCursor(interval: number): Promise<CountingCursorHandler> {
        const settings = new Settings();
        settings.core.engine = 'svg';
        settings.player.playerMode = PlayerMode.EnabledBackingTrack;
        const facade = new TestUiFacade();
        const media = new SteppedMedia();
        media.clock = facade.synthOutputs.time;
        facade.backingTrackOutput = media;
        facade.rootContainer.width = 1300;
        const api = new AlphaTabApiBase<unknown>(facade, settings);
        const cursor = new CountingCursorHandler();
        api.customCursorHandler = cursor;
        api.playedBeatChanged.on(() => {
            cursor.beats++;
        });
        const score = ScoreLoader.loadAlphaTex(tex, settings);
        const rendered = Promise.withResolvers<Score>();
        api.postRenderFinished.on(() => rendered.resolve(score));
        api.error.on(e => rendered.reject(e));
        api.renderScore(score);
        await rendered.promise;
        for (let i = 0; i < 5; i++) {
            await nextMacrotask();
        }
        expect(api.play()).toBe(true);
        for (let i = 0; i < 5; i++) {
            await nextMacrotask();
        }
        cursor.placed = 0;
        cursor.transitions = 0;
        cursor.beats = 0;
        while (media.time + interval <= 8000) {
            media.advance(interval);
            for (let i = 0; i < 4; i++) {
                await nextMacrotask();
            }
        }
        api.destroy();
        return cursor;
    }

    it('cursor-animates-through-250-ms-updates', async () => {
        const counted = await countCursor(250);
        // 8 s of media cover the beats starting at 0, 500, ... 8000 ms: each is reported once
        expect(counted.placed).toBe(0);
        expect(counted.beats).toBe(17);
    });
});

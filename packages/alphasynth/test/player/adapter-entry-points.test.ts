import { SynthPlayer } from '@coderline/alphasynth/player/SynthPlayer';
import { TickSampleConverter } from '@coderline/alphasynth/player/TickSampleConverter';
import { EntryPointHelpers, LoopbackOutput } from 'test/test-helpers/PlayerLoopback';
import { PositionUpdates } from 'test/test-helpers/PositionUpdates';
import { describe, expect, it } from 'vitest';

describe('time and tick conversion under playback speed (PAR-120)', () => {
    it('converts between ms and ticks across a tempo change', () => {
        // 120 BPM for the first 2 beats (960 ticks = 1000 ms), then 60 BPM.
        const converter = new TickSampleConverter(
            [
                { ticks: 0, microsecondsPerBeat: 500_000 },
                { ticks: 960, microsecondsPerBeat: 1_000_000 }
            ],
            480,
            44100
        );
        expect(converter.samplesToTicks(Math.round(0.5 * 44100))).toBe(480);
        expect(converter.samplesToTicks(44100)).toBe(960);
        // 1000 ms + 1000 ms at 60 BPM = 480 more ticks.
        expect(converter.samplesToTicks(2 * 44100)).toBe(1440);
        expect(converter.ticksToSamples(1440)).toBe(88200);
    });

    it('the worker reports position time scaled by the speed for a tick seek', () => {
        const player = new SynthPlayer();
        const loop = new LoopbackOutput();
        player.connect(loop);
        player.loadMidi(EntryPointHelpers.events, EntryPointHelpers.tempoMap, EntryPointHelpers.timeSigMap, 480, 960);
        player.setPlaybackSpeed(0.5);
        player.seek(480);
        const seeks = PositionUpdates.collect(loop.replies).filter(p => p.isSeek);
        const last = seeks[seeks.length - 1];
        // 480 ticks = 500 ms of song = 1000 ms of listening time at half speed.
        expect(last.currentTick).toBe(480);
        expect(last.currentTime).toBeCloseTo(1000, 6);
        expect(last.endTime).toBeCloseTo(2000, 6);
    });

    it('reports the loaded MIDI bounds with the first tempo right after loading', () => {
        const player = new SynthPlayer();
        const loop = new LoopbackOutput();
        player.connect(loop);
        player.loadMidi(EntryPointHelpers.events, EntryPointHelpers.tempoMap, EntryPointHelpers.timeSigMap, 480, 960);
        const info = player.currentPosition;
        expect(info.endTick).toBe(960);
        expect(info.originalTempo).toBeCloseTo(120, 9);
        expect(info.currentTick).toBe(0);
    });
});

import { BankSelectMode } from '@coderline/alphasynth/core/core/SynthTypes';
import { AudioExporterCore } from '@coderline/alphasynth/player/AudioExporterCore';
import type { AudioExportOptions } from '@coderline/alphasynth/player/AudioExportOptions';
import type { MidiEvent, MidiTempoEvent, MidiTimeSigEvent } from '@coderline/alphasynth/player/MidiTypes';
import { TestData } from 'test/test-helpers/TestData';
import { describe, expect, it } from 'vitest';

/**
 * Playback speed scales MIDI event timing only; the rendered pitch of a sustained note must not
 * change. Reference pitch: 12-TET with A4 = 440 Hz, f(48) = 440 · 2^((48 − 69) / 12) = 130.812783 Hz.
 * @internal
 */
class SpeedPitchHelpers {
    static readonly sampleRate: number = 44100;

    static loadSonivox(): ArrayBuffer {
        return TestData.loadArrayBuffer('test-data/core/sonivox.sf2');
    }

    static options(speed: number): AudioExportOptions {
        return {
            sampleRate: SpeedPitchHelpers.sampleRate,
            masterVolume: 16383,
            metronomeVolume: 0,
            channelVolume: new Map<number, number>(),
            channelProgram: new Map<number, number>(),
            channelPan: new Map<number, number>(),
            channelTransposition: new Map<number, number>(),
            playbackRange: null,
            portCount: 1,
            soundFontBuffers: [],
            playbackSpeed: speed,
            reverbType: -1,
            chorusType: -1,
            masterTuning: 0,
            bankSelectMode: BankSelectMode.Gs,
            syncPoints: []
        };
    }

    /** Left channel of a one-note (key 48) render, 2 beats at 120 BPM. */
    static renderLeft(bank: ArrayBuffer, speed: number): Float32Array {
        const events: Array<MidiEvent> = [
            { ticks: 0, type: 'programChange', channel: 0, program: 0 },
            { ticks: 0, type: 'noteOn', channel: 0, key: 48, velocity: 100 },
            { ticks: 960, type: 'noteOff', channel: 0, key: 48 }
        ];
        const tempoMap: Array<MidiTempoEvent> = [{ ticks: 0, microsecondsPerBeat: 500_000 }];
        const timeSigMap: Array<MidiTimeSigEvent> = [{ ticks: 0, numerator: 4, denominatorPow: 2 }];
        const core = new AudioExporterCore(SpeedPitchHelpers.options(speed), null);
        core.loadSoundBanks([bank.slice(0)]);
        core.loadMidi(events, tempoMap, timeSigMap, 480, 960);
        core.applyOptions();
        const left: Array<number> = [];
        while (true) {
            const chunk = core.render(4096);
            if (chunk === null) {
                break;
            }
            for (let i = 0; i < chunk.samples.length; i += 2) {
                left.push(chunk.samples[i]);
            }
        }
        return new Float32Array(left);
    }

    /** Fundamental in Hz from the normalised autocorrelation peak over lags 100..500 (88–441 Hz). */
    static fundamentalHz(x: Float32Array, start: number, length: number): number {
        let bestLag = 0;
        let best = -2;
        const r = new Float64Array(502);
        for (let lag = 99; lag <= 501; lag++) {
            let num = 0;
            let e0 = 0;
            let e1 = 0;
            for (let i = start; i < start + length; i++) {
                num += x[i] * x[i + lag];
                e0 += x[i] * x[i];
                e1 += x[i + lag] * x[i + lag];
            }
            r[lag] = num / Math.sqrt(e0 * e1 + 1e-30);
        }
        for (let lag = 100; lag <= 500; lag++) {
            if (r[lag] > best) {
                best = r[lag];
                bestLag = lag;
            }
        }
        const a = r[bestLag - 1];
        const b = r[bestLag];
        const c = r[bestLag + 1];
        const denom = a - 2 * b + c;
        const shift = denom !== 0 ? (0.5 * (a - c)) / denom : 0;
        return SpeedPitchHelpers.sampleRate / (bestLag + shift);
    }
}

describe('AudioExporterCore — playbackSpeed preserves pitch', () => {
    const bank = SpeedPitchHelpers.loadSonivox();
    const expectedHz = 440 * Math.pow(2, (48 - 69) / 12);
    const windowStart = 2205;
    const windowLength = 4096;
    const baseline = SpeedPitchHelpers.fundamentalHz(
        SpeedPitchHelpers.renderLeft(bank, 1.0),
        windowStart,
        windowLength
    );

    it('speed 1.0 renders key 48 at the 12-TET pitch', () => {
        expect(expectedHz).toBeCloseTo(130.812783, 5);
        expect(Math.abs(1200 * Math.log2(baseline / 130.812783))).toBeLessThan(25);
    });

    it('speed 0.5 keeps the fundamental within 5 cents of speed 1.0', () => {
        const hz = SpeedPitchHelpers.fundamentalHz(SpeedPitchHelpers.renderLeft(bank, 0.5), windowStart, windowLength);
        expect(Math.abs(1200 * Math.log2(hz / baseline))).toBeLessThan(5);
        expect(Math.abs(1200 * Math.log2(hz / expectedHz))).toBeLessThan(25);
    });

    it('speed 1.5 keeps the fundamental within 5 cents of speed 1.0', () => {
        const hz = SpeedPitchHelpers.fundamentalHz(SpeedPitchHelpers.renderLeft(bank, 1.5), windowStart, windowLength);
        expect(Math.abs(1200 * Math.log2(hz / baseline))).toBeLessThan(5);
        expect(Math.abs(1200 * Math.log2(hz / expectedHz))).toBeLessThan(25);
    });

    it('speed 2 keeps the fundamental within 5 cents of speed 1.0', () => {
        const hz = SpeedPitchHelpers.fundamentalHz(SpeedPitchHelpers.renderLeft(bank, 2.0), windowStart, windowLength);
        expect(Math.abs(1200 * Math.log2(hz / baseline))).toBeLessThan(5);
        expect(Math.abs(1200 * Math.log2(hz / expectedHz))).toBeLessThan(25);
    });
});

import { BankSelectMode } from '@coderline/alphasynth/core/core/SynthTypes';
import type { ISynthesizer } from '@coderline/alphasynth/core/playback/ISynthesizer';
import { SynthConstants } from '@coderline/alphasynth/core/SynthConstants';
import { AudioExporterCore } from '@coderline/alphasynth/player/AudioExporterCore';
import type { AudioExportOptions } from '@coderline/alphasynth/player/AudioExportOptions';
import type { MidiEvent, MidiFile } from '@coderline/alphasynth/player/MidiTypes';
import { type WavExportConfigurator, WavExporter } from '@coderline/alphasynth/player/WavExporter';
import { TestData } from 'test/test-helpers/TestData';
import { describe, expect, it } from 'vitest';

/**
 * Forwards {@link WavExportConfigurator.configure} to a callback.
 * @internal
 */
class EffectsOffConfigurator implements WavExportConfigurator {
    private readonly _configure: (s: ISynthesizer) => void;

    constructor(configure: (s: ISynthesizer) => void) {
        this._configure = configure;
    }

    configure(synth: ISynthesizer): void {
        this._configure(synth);
    }
}

/**
 * @internal
 */
class EffectsOffHelpers {
    static readonly sampleRate: number = 44100;
    static readonly durationTicks: number = 1500;
    /** First sample of the tail: 0.45 s, after the 0.25 s note and its release. */
    static readonly tailFrom: number = 19845;

    static sf2(): ArrayBuffer {
        return TestData.loadArrayBuffer('test-data/core/sonivox.sf2');
    }

    /** Xylophone note of 0.25 s at 120 BPM with the given sends; `prefix` events come first. */
    static note(prefix: Array<MidiEvent>, reverbSend: number, chorusSend: number, delaySend: number): Array<MidiEvent> {
        const events: Array<MidiEvent> = [];
        for (const e of prefix) {
            events.push(e);
        }
        events.push(
            { ticks: 1, type: 'programChange', channel: 0, program: 13 },
            { ticks: 1, type: 'controlChange', channel: 0, cc: 91, value: reverbSend },
            { ticks: 1, type: 'controlChange', channel: 0, cc: 93, value: chorusSend },
            { ticks: 1, type: 'controlChange', channel: 0, cc: 94, value: delaySend },
            { ticks: 1, type: 'noteOn', channel: 0, key: 72, velocity: 100 },
            { ticks: 240, type: 'noteOff', channel: 0, key: 72 }
        );
        return events;
    }

    static options(reverbType: number, chorusType: number): AudioExportOptions {
        return {
            sampleRate: EffectsOffHelpers.sampleRate,
            masterVolume: 16383,
            metronomeVolume: 0,
            channelVolume: new Map<number, number>(),
            channelProgram: new Map<number, number>(),
            channelPan: new Map<number, number>(),
            channelTransposition: new Map<number, number>(),
            playbackRange: null,
            portCount: 1,
            soundFontBuffers: [],
            playbackSpeed: 1,
            reverbType: reverbType,
            chorusType: chorusType,
            masterTuning: 0,
            bankSelectMode: BankSelectMode.Gs,
            syncPoints: []
        };
    }

    static render(events: Array<MidiEvent>, options: AudioExportOptions): Float32Array {
        const core = new AudioExporterCore(options, null);
        core.loadSoundBanks([EffectsOffHelpers.sf2()]);
        core.loadMidi(
            events,
            [{ ticks: 0, microsecondsPerBeat: 500_000 }],
            [{ ticks: 0, numerator: 4, denominatorPow: 2 }],
            480,
            EffectsOffHelpers.durationTicks
        );
        core.applyOptions();
        const left: Array<number> = [];
        for (
            let c = core.render(EffectsOffHelpers.sampleRate);
            c !== null;
            c = core.render(EffectsOffHelpers.sampleRate)
        ) {
            for (let i = 0; i < c.samples.length; i += 2) {
                left.push(c.samples[i]);
            }
        }
        core.destroy();
        return new Float32Array(left);
    }

    /** Level of the synthesizer's output gain, in dB. */
    static readonly outputGainDb: number = 20 * Math.log10(SynthConstants.OutputGain);

    static tailDbfs(left: Float32Array): number {
        let sum = 0;
        for (let i = EffectsOffHelpers.tailFrom; i < left.length; i++) {
            sum += left[i] * left[i];
        }
        return 10 * Math.log10(sum / Math.max(1, left.length - EffectsOffHelpers.tailFrom) + 1e-30);
    }

    /** Left channel of a canonical 44-byte-header 16-bit stereo WAV as floats. */
    static wavLeft(wav: Uint8Array): Float32Array {
        const view = new DataView(wav.buffer, wav.byteOffset, wav.length);
        const frames = (wav.length - 44) / 4;
        const left = new Float32Array(frames);
        for (let i = 0; i < frames; i++) {
            left[i] = view.getInt16(44 + i * 4, true) / 32768;
        }
        return left;
    }

    static peak(left: Float32Array): number {
        let p = 0;
        for (let i = 0; i < left.length; i++) {
            p = Math.max(p, Math.abs(left[i]));
        }
        return p;
    }

    static wav(configure: ((s: ISynthesizer) => void) | null): Float32Array {
        const midi: MidiFile = {
            format: 0,
            ticksPerBeat: 480,
            tempoMap: [{ ticks: 0, microsecondsPerBeat: 500_000 }],
            timeSigMap: [{ ticks: 0, numerator: 4, denominatorPow: 2 }],
            events: EffectsOffHelpers.note([], 127, 127, 0),
            durationTicks: EffectsOffHelpers.durationTicks,
            portCount: 1
        };
        const wav = new WavExporter().render(
            EffectsOffHelpers.sf2(),
            midi,
            1,
            EffectsOffHelpers.sampleRate,
            configure === null ? null : new EffectsOffConfigurator(configure)
        );
        return EffectsOffHelpers.wavLeft(wav);
    }
}

describe('host effects-off survives MIDI resets (INF-451)', () => {
    const off = (): AudioExportOptions => EffectsOffHelpers.options(-1, -1);

    it('baseline: -1 silences the wet tail without a reset', () => {
        const left = EffectsOffHelpers.render(EffectsOffHelpers.note([], 127, 127, 0), off());
        expect(EffectsOffHelpers.tailDbfs(left)).toBeLessThan(-80 + EffectsOffHelpers.outputGainDb);
    });

    it('[INF-451] stays off after a GS reset in the MIDI', () => {
        const left = EffectsOffHelpers.render(
            EffectsOffHelpers.note([{ ticks: 0, type: 'gsReset', channel: 0 }], 127, 127, 0),
            off()
        );
        expect(EffectsOffHelpers.tailDbfs(left)).toBeLessThan(-80 + EffectsOffHelpers.outputGainDb);
    });

    it('stays off after a GM reset in the MIDI', () => {
        const left = EffectsOffHelpers.render(
            EffectsOffHelpers.note([{ ticks: 0, type: 'gmReset', channel: 0 }], 127, 127, 0),
            off()
        );
        expect(EffectsOffHelpers.tailDbfs(left)).toBeLessThan(-80 + EffectsOffHelpers.outputGainDb);
    });

    it('ignores reverb and chorus type SysEx from the MIDI while off', () => {
        const left = EffectsOffHelpers.render(
            EffectsOffHelpers.note(
                [
                    { ticks: 0, type: 'reverbType', channel: 0, reverbType: 4 },
                    { ticks: 0, type: 'chorusType', channel: 0, chorusType: 2 }
                ],
                127,
                127,
                0
            ),
            off()
        );
        expect(EffectsOffHelpers.tailDbfs(left)).toBeLessThan(-80 + EffectsOffHelpers.outputGainDb);
    });

    it('bypasses the delay send bus when reverb and chorus are off', () => {
        const left = EffectsOffHelpers.render(EffectsOffHelpers.note([], 0, 0, 127), off());
        expect(EffectsOffHelpers.tailDbfs(left)).toBeLessThan(-80 + EffectsOffHelpers.outputGainDb);
    });

    it('control: with the effects on, the same MIDI has an audible wet tail', () => {
        const wet = EffectsOffHelpers.render(
            EffectsOffHelpers.note([{ ticks: 0, type: 'gsReset', channel: 0 }], 127, 127, 0),
            EffectsOffHelpers.options(4, 0)
        );
        expect(EffectsOffHelpers.tailDbfs(wet)).toBeGreaterThan(-60 + EffectsOffHelpers.outputGainDb);
    });

    it('control: the delay bus is audible while the reverb is on', () => {
        const delayed = EffectsOffHelpers.render(
            EffectsOffHelpers.note([], 0, 0, 127),
            EffectsOffHelpers.options(4, -1)
        );
        const dry = EffectsOffHelpers.render(EffectsOffHelpers.note([], 0, 0, 0), EffectsOffHelpers.options(4, -1));
        expect(EffectsOffHelpers.tailDbfs(delayed)).toBeGreaterThan(EffectsOffHelpers.tailDbfs(dry) + 10);
    });

    it('a MIDI reset restores the reset defaults when the host never switched effects off', () => {
        const noReset = EffectsOffHelpers.render(
            EffectsOffHelpers.note([], 127, 127, 0),
            EffectsOffHelpers.options(0, 0)
        );
        const reset = EffectsOffHelpers.render(
            EffectsOffHelpers.note([{ ticks: 0, type: 'gsReset', channel: 0 }], 127, 127, 0),
            EffectsOffHelpers.options(0, 0)
        );
        // Reset re-arms Hall 2 (type 4) and Chorus 1 (type 0); type 0 reverb (Room 1) decays faster.
        expect(
            Math.abs(EffectsOffHelpers.tailDbfs(reset) - EffectsOffHelpers.tailDbfs(noReset))
        ).toBeGreaterThanOrEqual(0.05);
    });
});

describe('WavExporter applies the configurator after the export options (INF-452)', () => {
    it('[INF-452] configurator master volume takes effect', () => {
        const ratio =
            EffectsOffHelpers.peak(EffectsOffHelpers.wav((s: ISynthesizer) => s.setMasterVolume(8192))) /
            EffectsOffHelpers.peak(EffectsOffHelpers.wav(null));
        // 8192 / 16383 = 0.500031 linear
        expect(ratio).toBeCloseTo(0.500031, 3);
    });

    it('[INF-452] configurator reverb/chorus off takes effect', () => {
        const left = EffectsOffHelpers.wav((s: ISynthesizer) => {
            s.setReverbType(-1);
            s.setChorusType(-1);
        });
        expect(EffectsOffHelpers.tailDbfs(left)).toBeLessThan(-80 + EffectsOffHelpers.outputGainDb);
    });
});

import type { MidiEvent, MidiTempoEvent, MidiTimeSigEvent } from '@coderline/alphasynth/player/MidiTypes';
import type { OneShotOptions } from '@coderline/alphasynth/player/OneShotOptions';
import { Sf2Builder } from 'test/test-helpers/Sf2Builder';

/**
 * Sound banks, MIDI and options for one-shot tests. MIDI timing is 1 tick = 1
 * sample at 44100 Hz (44100 ticks per beat at 1 s per beat), 4/4.
 *
 * @internal
 */
export class OneShotTestData {
    static readonly rate: number = 44100;
    /** Frequency of key 60 with program 0 of {@link bank}. */
    static readonly lowHz: number = 441;
    /** Frequency of key 60 with program 1 of {@link bank}. */
    static readonly highHz: number = 882;

    /**
     * Looped sines tracking the key from root 60: program 0 at 441 Hz, program 1
     * at 882 Hz (key 60), the drum bank 128 / program 0 like program 0.
     * `periodScale` divides the periods, so a second bank built with 2 sounds an
     * octave higher.
     */
    static bank(periodScale: number = 1): ArrayBuffer {
        const b = new Sf2Builder();
        const low = b.addSample({ data: Sf2Builder.sine(1616, 100 / periodScale), originalPitch: 60 });
        const high = b.addSample({ data: Sf2Builder.sine(1616, 50 / periodScale), originalPitch: 60 });
        const lowInst = b.addInstrument('low');
        lowInst.addZone().keyRange(0, 127).sampleId(low).gen(54, 1);
        const highInst = b.addInstrument('high');
        highInst.addZone().keyRange(0, 127).sampleId(high).gen(54, 1);
        b.addPreset('low', 0, 0).addZone().instrument(lowInst.index);
        b.addPreset('high', 1, 0).addZone().instrument(highInst.index);
        b.addPreset('drums', 0, 128).addZone().instrument(lowInst.index);
        return b.toArrayBuffer();
    }

    /** A note from tick 0 to `offTick`. */
    static note(channel: number, key: number, offTick: number): Array<MidiEvent> {
        return [
            { ticks: 0, type: 'noteOn', channel: channel, key: key, velocity: 100 },
            { ticks: offTick, type: 'noteOff', channel: channel, key: key }
        ];
    }

    static tempo(): Array<MidiTempoEvent> {
        return [{ ticks: 0, microsecondsPerBeat: 1_000_000 }];
    }

    static timeSig(): Array<MidiTimeSigEvent> {
        return [{ ticks: 0, numerator: 4, denominatorPow: 2 }];
    }

    /** Unity master volume and speed, no channel volumes, no transposition. */
    static options(): OneShotOptions {
        return {
            masterVolume: 16383,
            playbackSpeed: 1,
            channelVolumes: new Map<number, number>(),
            channelPrograms: new Map<number, number>(),
            channelPans: new Map<number, number>(),
            channelTranspositions: new Map<number, number>()
        };
    }
}

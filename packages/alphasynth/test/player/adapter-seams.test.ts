import type { IOggVorbisDecodeJob } from '@coderline/alphasynth/core/audio/IOggVorbisDecodeJob';
import type { IOggVorbisDecoder } from '@coderline/alphasynth/core/audio/IOggVorbisDecoder';
import { VorbisDecoder } from '@coderline/alphasynth/core/audio/ogg/VorbisDecoder';
import { SampleDecodeRequest } from '@coderline/alphasynth/core/audio/SampleDecodeRequest';
import type { IRegion } from '@coderline/alphasynth/core/bank/IRegion';
import { SoundBankManager } from '@coderline/alphasynth/core/bank/SoundBankManager';
import { BankSelectMode } from '@coderline/alphasynth/core/core/SynthTypes';
import { Sf2SoundBank } from '@coderline/alphasynth/core/soundfont/Sf2SoundBank';
import { Synthesizer } from '@coderline/alphasynth/core/synthesis/Synthesizer';
import { ChannelTransposition } from '@coderline/alphasynth/player/ChannelTransposition';
import { DecodeRequestPlanner } from '@coderline/alphasynth/player/DecodeRequestPlanner';
import type { ISynthOutput } from '@coderline/alphasynth/player/ISynthOutput';
import type { MidiEvent } from '@coderline/alphasynth/player/MidiTypes';
import { SynthPlayer } from '@coderline/alphasynth/player/SynthPlayer';
import { SynthWorkerHandler, type SynthWorkerOutput } from '@coderline/alphasynth/player/SynthWorkerHandler';
import type { AlphaSynthWorkerMessage } from '@coderline/alphasynth/player/SynthWorkerProtocol';
import { OneShotTestData } from 'test/test-helpers/OneShotTestData';
import { ScriptedAudioSink } from 'test/test-helpers/ScriptedAudioSink';
import { TestData } from 'test/test-helpers/TestData';
import { describe, expect, it } from 'vitest';

/**
 * Transport that answers a play command with the state change before `sendMessage` returns.
 *
 * @internal
 */
class AdapterSeamsLoopbackOutput implements ISynthOutput {
    readonly sampleRate: number = 44100;
    onMessage: ((msg: AlphaSynthWorkerMessage) => void) | null = null;

    sendMessage(msg: AlphaSynthWorkerMessage, _transfer: Array<ArrayBuffer>): void {
        if (msg.cmd === 'alphasynth.play' && this.onMessage !== null) {
            this.onMessage({ cmd: 'alphasynth.stateChanged', isPlaying: true, stopped: false });
        }
    }

    activate(): void {
        /* no-op */
    }
}

/** @internal */
class AdapterSeamsHandlerOutput implements SynthWorkerOutput {
    messages: Array<AlphaSynthWorkerMessage> = [];
    pending: Array<() => void> = [];

    sendToMain(msg: AlphaSynthWorkerMessage): void {
        this.messages.push(msg);
    }

    scheduleMicrotask(callback: () => void): void {
        this.pending.push(callback);
    }

    scheduleTimeout(callback: () => void): void {
        this.pending.push(callback);
    }

    drain(): void {
        let guard = 0;
        while (this.pending.length > 0 && guard < 100000) {
            const cb = this.pending.shift();
            if (cb !== undefined) {
                cb();
            }
            guard++;
        }
    }
}

/** @internal */
class AdapterSeamsCountingDecoder implements IOggVorbisDecoder {
    private readonly _inner: VorbisDecoder = new VorbisDecoder();
    calls: number = 0;

    decode(data: Uint8Array): Int16Array {
        return this._inner.decode(data);
    }

    beginDecode(data: Uint8Array): IOggVorbisDecodeJob {
        this.calls++;
        return this._inner.beginDecode(data);
    }
}

/** @internal */
class AdapterSeamsHelpers {
    static readonly sampleRate: number = 44100;

    static handler(decoder: IOggVorbisDecoder | null): SynthWorkerHandler {
        return new SynthWorkerHandler(decoder);
    }

    static init(handler: SynthWorkerHandler, output: AdapterSeamsHandlerOutput): void {
        const sink = ScriptedAudioSink.forMilliseconds(500, AdapterSeamsHelpers.sampleRate);
        handler.init(sink, AdapterSeamsHelpers.sampleRate, output);
        output.messages.splice(0, output.messages.length);
    }

    static loadMidi(handler: SynthWorkerHandler, events: Array<MidiEvent>): void {
        handler.handleMessage({
            cmd: 'alphasynth.loadMidi',
            events: events,
            tempoMap: [{ ticks: 0, microsecondsPerBeat: 1_000_000 }],
            timeSigMap: [{ ticks: 0, numerator: 4, denominatorPow: 2 }],
            ticksPerBeat: 44100,
            durationTicks: 441000
        });
    }

    static sf3(): ArrayBuffer {
        return TestData.loadArrayBuffer('test-data/core/FluidR3Mono_GM.sf3');
    }

    static program40Song(): Array<MidiEvent> {
        return [
            { ticks: 0, type: 'programChange', channel: 0, program: 40 },
            { ticks: 0, type: 'noteOn', channel: 0, key: 60, velocity: 100 }
        ];
    }
}

describe('SynthPlayer.play result', () => {
    it('is true when a synchronous transport applies the play before send returns', () => {
        const player = new SynthPlayer();
        const output = new AdapterSeamsLoopbackOutput();
        player.connect(output);
        output.onMessage?.({
            cmd: 'alphasynth.midiLoaded',
            endTick: 1000,
            endTime: 1000,
            originalTempo: 120,
            modifiedTempo: 120
        });

        expect(player.play()).toBe(true);
        expect(player.play()).toBe(false);
    });
});

describe('SF3 decode request planning', () => {
    it('restricts every preset to the played (key, velocity) pairs and honours bank select', () => {
        const events: Array<MidiEvent> = [
            { ticks: 0, type: 'controlChange', channel: 1, cc: 0, value: 8 },
            { ticks: 0, type: 'programChange', channel: 1, program: 25 },
            { ticks: 0, type: 'noteOn', channel: 1, key: 64, velocity: 90 },
            { ticks: 0, type: 'noteOn', channel: 9, key: 36, velocity: 90 },
            { ticks: 0, type: 'noteOn', channel: 9, key: 38, velocity: 90 },
            { ticks: 0, type: 'noteOn', channel: 9, key: 40, velocity: 0 },
            { ticks: 0, type: 'programChange', channel: 2, program: 5 }
        ];

        const requests = DecodeRequestPlanner.fromEvents(events, 1, BankSelectMode.Gs, null, new Map<number, number>());

        expect(requests.length).toBe(2);
        expect(requests[0].midiBank).toBe(8);
        expect(requests[0].midiProgram).toBe(25);
        expect(Array.from(requests[0].keys!)).toEqual([64]);
        expect(Array.from(requests[0].velocities!)).toEqual([90]);
        expect(requests[1].midiBank).toBe(128);
        expect(requests[1].midiProgram).toBe(0);
        expect(Array.from(requests[1].keys!)).toEqual([36, 38]);
        expect(Array.from(requests[1].velocities!)).toEqual([90, 90]);
    });

    it('shifts the planned keys as the sequencer transposes them, sparing percussion from the live layer', () => {
        const events: Array<MidiEvent> = [
            { ticks: 0, type: 'noteOn', channel: 0, key: 60, velocity: 40 },
            { ticks: 0, type: 'noteOn', channel: 0, key: 60, velocity: 40 },
            { ticks: 0, type: 'noteOn', channel: 0, key: 60, velocity: 100 },
            { ticks: 0, type: 'noteOn', channel: 9, key: 36, velocity: 90 }
        ];
        const transposition = new ChannelTransposition();
        transposition.setSong(new Map<number, number>([[0, 2]]));
        transposition.setLive(0, -5);
        transposition.setLive(9, 7);

        const requests = DecodeRequestPlanner.fromEvents(
            events,
            1,
            BankSelectMode.Gs,
            transposition,
            new Map<number, number>()
        );

        expect(requests.length).toBe(2);
        expect(Array.from(requests[0].keys!)).toEqual([57, 57]);
        expect(Array.from(requests[0].velocities!)).toEqual([40, 100]);
        expect(Array.from(requests[1].keys!)).toEqual([36]);
    });

    it('plans live programs instead of every program of the channel, in bank 0 or as drum kit', () => {
        const events: Array<MidiEvent> = [
            { ticks: 0, type: 'controlChange', channel: 1, cc: 0, value: 8 },
            { ticks: 0, type: 'programChange', channel: 1, program: 25 },
            { ticks: 0, type: 'noteOn', channel: 1, key: 64, velocity: 90 },
            { ticks: 0, type: 'programChange', channel: 1, program: 26 },
            { ticks: 0, type: 'noteOn', channel: 1, key: 65, velocity: 90 },
            { ticks: 0, type: 'noteOn', channel: 9, key: 36, velocity: 90 }
        ];
        const programs = new Map<number, number>();
        programs.set(1, 40);
        programs.set(9, 16);

        const requests = DecodeRequestPlanner.fromEvents(events, 1, BankSelectMode.Gs, null, programs);

        expect(requests.map(r => `${r.midiBank}:${r.midiProgram}`)).toEqual(['0:40', '128:16']);
        expect(Array.from(requests[0].keys!)).toEqual([64, 65]);
    });

    it('combines CC0 and CC32 into 14-bit banks in MMA mode, in either order', () => {
        const events: Array<MidiEvent> = [
            { ticks: 0, type: 'controlChange', channel: 1, cc: 32, value: 104 },
            { ticks: 0, type: 'controlChange', channel: 1, cc: 0, value: 7 },
            { ticks: 0, type: 'noteOn', channel: 1, key: 64, velocity: 90 },
            { ticks: 0, type: 'controlChange', channel: 2, cc: 0, value: 0 },
            { ticks: 0, type: 'controlChange', channel: 2, cc: 32, value: 77 },
            { ticks: 0, type: 'noteOn', channel: 2, key: 64, velocity: 90 },
            { ticks: 0, type: 'controlChange', channel: 9, cc: 32, value: 77 },
            { ticks: 0, type: 'noteOn', channel: 9, key: 36, velocity: 90 }
        ];

        const mma = DecodeRequestPlanner.fromEvents(events, 1, BankSelectMode.Mma, null, new Map<number, number>());
        expect(mma.map(r => `${r.midiBank}:${r.midiProgram}`)).toEqual(['1000:0', '77:0', '128:0']);

        const gs = DecodeRequestPlanner.fromEvents(events, 1, BankSelectMode.Gs, null, new Map<number, number>());
        expect(gs.map(r => `${r.midiBank}:${r.midiProgram}`)).toEqual(['7:0', '0:0', '128:0']);
    });
});

describe('SF3 decode of played notes', () => {
    it('decodes only the velocity layer a played note selects', () => {
        const manager = new SoundBankManager();
        manager.addBank(Sf2SoundBank.load(AdapterSeamsHelpers.sf3()));
        const preset = manager.findPreset(1, 115)!;
        const loud: Array<IRegion> = [];
        const soft: Array<IRegion> = [];
        preset.findRegions(60, 127, loud);
        preset.findRegions(60, 30, soft);
        expect(loud[0].sampleData).not.toBe(soft[0].sampleData);

        const request = new SampleDecodeRequest();
        request.midiBank = 1;
        request.midiProgram = 115;
        request.keys = new Int32Array([60]);
        request.velocities = new Int32Array([127]);
        manager.decodeSamples(request, new VorbisDecoder());

        expect(loud.every(r => r.sampleData.isReady())).toBe(true);
        expect(soft.some(r => r.sampleData.isReady())).toBe(false);
        manager.destroy();
    });

    it('drops a note whose zone is not decoded, reports it once and plays it once that is decoded', () => {
        const synth = new Synthesizer(AdapterSeamsHelpers.sampleRate);
        synth.loadSoundBank(AdapterSeamsHelpers.sf3());
        synth.programChange(0, 65);

        synth.noteOn(0, 60, 30);
        synth.noteOn(0, 60, 30);
        expect(synth.activeVoiceCount).toBe(0);
        const reported: Array<SampleDecodeRequest> = [];
        synth.takeUndecodedNotes(reported);
        expect(reported.length).toBe(1);
        expect(reported[0].midiBank).toBe(0);
        expect(reported[0].midiProgram).toBe(65);
        expect(Array.from(reported[0].keys!)).toEqual([60]);
        expect(Array.from(reported[0].velocities!)).toEqual([30]);

        synth.decodeSamples(reported[0], new VorbisDecoder());
        synth.noteOn(0, 60, 30);
        expect(synth.activeVoiceCount).toBeGreaterThan(0);
        const again: Array<SampleDecodeRequest> = [];
        synth.takeUndecodedNotes(again);
        expect(again.length).toBe(0);
        synth.destroy();
    });
});

describe('SF3 decode is driven by the worker', () => {
    it('plans the loaded song again when its transposition changes', () => {
        const output = new AdapterSeamsHandlerOutput();
        const decoder = new AdapterSeamsCountingDecoder();
        const handler = AdapterSeamsHelpers.handler(decoder);
        AdapterSeamsHelpers.init(handler, output);
        handler.handleMessage({ cmd: 'alphasynth.loadBank', buffer: AdapterSeamsHelpers.sf3() });
        AdapterSeamsHelpers.loadMidi(handler, AdapterSeamsHelpers.program40Song());
        output.drain();
        const decoded = decoder.calls;

        handler.handleMessage({ cmd: 'alphasynth.setChannelTranspositionPitch', channel: 0, semitones: 0 });
        expect(handler.pendingDecodeRequests).toBe(0);
        handler.handleMessage({ cmd: 'alphasynth.setChannelTranspositionPitch', channel: 0, semitones: 12 });
        expect(handler.pendingDecodeRequests).toBe(2);
        output.drain();
        expect(decoder.calls).toBeGreaterThan(decoded);
    });

    it('queues the presets of a loaded MIDI after the bank is loaded', () => {
        const output = new AdapterSeamsHandlerOutput();
        const decoder = new AdapterSeamsCountingDecoder();
        const handler = AdapterSeamsHelpers.handler(decoder);
        AdapterSeamsHelpers.init(handler, output);

        handler.handleMessage({ cmd: 'alphasynth.loadBank', buffer: AdapterSeamsHelpers.sf3() });
        AdapterSeamsHelpers.loadMidi(handler, AdapterSeamsHelpers.program40Song());

        expect(handler.pendingDecodeRequests).toBe(2);
        output.drain();
        const decoded = decoder.calls;
        expect(decoded).toBeGreaterThan(0);

        handler.handleMessage({
            cmd: 'alphasynth.decodeSamples',
            requests: [{ midiBank: 0, midiProgram: 40, keys: new Int32Array([60]), velocities: new Int32Array([100]) }]
        });
        output.drain();
        expect(decoder.calls).toBe(decoded);
    });

    it('queues the presets of the loaded MIDI when the bank arrives after it', () => {
        const output = new AdapterSeamsHandlerOutput();
        const decoder = new AdapterSeamsCountingDecoder();
        const handler = AdapterSeamsHelpers.handler(decoder);
        AdapterSeamsHelpers.init(handler, output);

        AdapterSeamsHelpers.loadMidi(handler, AdapterSeamsHelpers.program40Song());
        handler.handleMessage({ cmd: 'alphasynth.loadBank', buffer: AdapterSeamsHelpers.sf3() });

        expect(handler.pendingDecodeRequests).toBeGreaterThanOrEqual(2);
        output.drain();
        expect(decoder.calls).toBeGreaterThan(0);
    });

    it('queues the presets of a one-shot', () => {
        const output = new AdapterSeamsHandlerOutput();
        const decoder = new AdapterSeamsCountingDecoder();
        const handler = AdapterSeamsHelpers.handler(decoder);
        AdapterSeamsHelpers.init(handler, output);
        handler.handleMessage({ cmd: 'alphasynth.loadBank', buffer: AdapterSeamsHelpers.sf3() });
        AdapterSeamsHelpers.loadMidi(handler, []);
        output.drain();
        expect(decoder.calls).toBeGreaterThan(0);
        const before = decoder.calls;

        handler.handleMessage({
            cmd: 'alphasynth.playOneShot',
            events: AdapterSeamsHelpers.program40Song(),
            tempoMap: [{ ticks: 0, microsecondsPerBeat: 1_000_000 }],
            timeSigMap: [{ ticks: 0, numerator: 4, denominatorPow: 2 }],
            ticksPerBeat: 44100,
            durationTicks: 44100,
            portCount: 1,
            options: OneShotTestData.options()
        });
        output.drain();

        expect(decoder.calls).toBeGreaterThan(before);
    });
});

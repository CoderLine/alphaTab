import { BankSelectMode } from '@coderline/alphasynth/core/core/SynthTypes';
import type { AudioExportOptions } from '@coderline/alphasynth/player/AudioExportOptions';
import type { ISynthOutput } from '@coderline/alphasynth/player/ISynthOutput';
import type { MidiEvent, MidiTempoEvent, MidiTimeSigEvent } from '@coderline/alphasynth/player/MidiTypes';
import { SynthWorkerHandler } from '@coderline/alphasynth/player/SynthWorkerHandler';
import type { AlphaSynthWorkerMessage } from '@coderline/alphasynth/player/SynthWorkerProtocol';
import { HostedHandlerOutput } from 'test/test-helpers/HostedHandlerOutput';
import { ScriptedAudioSink } from 'test/test-helpers/ScriptedAudioSink';
import { TestData } from 'test/test-helpers/TestData';

/**
 * Connects a {@link SynthPlayer} to a {@link TimelinePlayerOutput} whose renderer is a real
 * {@link SynthWorkerHandler} in the same thread ({@link HostedHandlerOutput}); the host's
 * replies reach the player synchronously. The handler's scheduled work never runs, so nothing
 * is rendered and the position moves only by loads and seeks.
 *
 * @internal
 */
export class LoopbackOutput implements ISynthOutput {
    readonly sampleRate: number = 44100;
    readonly handler: SynthWorkerHandler = new SynthWorkerHandler();
    readonly hosted: HostedHandlerOutput;

    constructor() {
        const sink = ScriptedAudioSink.forMilliseconds(500, 44100);
        this.hosted = new HostedHandlerOutput(this.handler, 44100);
        this.handler.init(sink, 44100, this.hosted);
        sink.attach(this.handler, this.hosted);
    }

    /** The host's messages towards the player, in order. */
    get replies(): Array<AlphaSynthWorkerMessage> {
        return this.hosted.messages;
    }

    get onMessage(): ((msg: AlphaSynthWorkerMessage) => void) | null {
        return this.hosted.playerOutput.onMessage;
    }

    set onMessage(value: ((msg: AlphaSynthWorkerMessage) => void) | null) {
        this.hosted.playerOutput.onMessage = value;
    }

    sendMessage(msg: AlphaSynthWorkerMessage, _transfer: Array<ArrayBuffer>): void {
        this.hosted.send(msg);
    }

    activate(): void {}
}

/**
 * MIDI and export options for the player entry-point tests.
 *
 * @internal
 */
export class EntryPointHelpers {
    static readonly tempoMap: Array<MidiTempoEvent> = [{ ticks: 0, microsecondsPerBeat: 500_000 }];
    static readonly timeSigMap: Array<MidiTimeSigEvent> = [{ ticks: 0, numerator: 4, denominatorPow: 2 }];
    static readonly events: Array<MidiEvent> = [
        { ticks: 0, type: 'noteOn', channel: 0, key: 60, velocity: 100 },
        { ticks: 960, type: 'noteOff', channel: 0, key: 60 }
    ];

    static options(banks: Array<ArrayBuffer>): AudioExportOptions {
        return {
            sampleRate: 44100,
            masterVolume: 16383,
            metronomeVolume: 0,
            channelVolume: new Map<number, number>(),
            channelProgram: new Map<number, number>(),
            channelPan: new Map<number, number>(),
            channelTransposition: new Map<number, number>(),
            playbackRange: null,
            portCount: 1,
            soundFontBuffers: banks,
            playbackSpeed: 1,
            reverbType: 4,
            chorusType: 0,
            masterTuning: 0,
            bankSelectMode: BankSelectMode.Gs,
            syncPoints: []
        };
    }

    static sf2(): ArrayBuffer {
        return TestData.loadArrayBuffer('test-data/core/sonivox.sf2');
    }
}

import { BankSelectMode } from '@coderline/alphasynth/core/core/SynthTypes';
import { AudioExporterCore } from '@coderline/alphasynth/player/AudioExporterCore';
import type { AudioExportOptions } from '@coderline/alphasynth/player/AudioExportOptions';
import type { ISynthOutput } from '@coderline/alphasynth/player/ISynthOutput';
import type { MidiEvent, MidiTempoEvent, MidiTimeSigEvent } from '@coderline/alphasynth/player/MidiTypes';
import { SynthPlayer } from '@coderline/alphasynth/player/SynthPlayer';
import { SynthWorkerHandler, type SynthWorkerOutput } from '@coderline/alphasynth/player/SynthWorkerHandler';
import type { AlphaSynthWorkerMessage } from '@coderline/alphasynth/player/SynthWorkerProtocol';
import { BankSelectBank } from 'test/test-helpers/BankSelectBank';
import { ScriptedAudioSink } from 'test/test-helpers/ScriptedAudioSink';
import { describe, expect, it } from 'vitest';

/**
 * A {@link SynthPlayer} driving a {@link SynthWorkerHandler} in the same thread, with the
 * {@link BankSelectBank} loaded and a song of one key-69 note per channel given by the test.
 * MIDI timing is 1 tick = 1 sample (44100 ticks per beat at 1 s per beat).
 *
 * @internal
 */
class BankSelectWorkerHarness implements ISynthOutput, SynthWorkerOutput {
    static readonly rate: number = 44100;
    static readonly tempoMap: Array<MidiTempoEvent> = [{ ticks: 0, microsecondsPerBeat: 1_000_000 }];
    static readonly timeSigMap: Array<MidiTimeSigEvent> = [{ ticks: 0, numerator: 4, denominatorPow: 2 }];
    readonly sampleRate: number = BankSelectWorkerHarness.rate;
    onMessage: ((msg: AlphaSynthWorkerMessage) => void) | null = null;
    readonly player: SynthPlayer = new SynthPlayer();
    readonly handler: SynthWorkerHandler = new SynthWorkerHandler();
    readonly sink: ScriptedAudioSink = ScriptedAudioSink.forMilliseconds(100, BankSelectWorkerHarness.rate);
    private readonly _pending: Array<() => void> = [];

    constructor() {
        this.handler.init(this.sink, BankSelectWorkerHarness.rate, this);
        this.sink.attach(this.handler, this);
    }

    static note(channel: number, ccs: Array<number>): Array<MidiEvent> {
        const events: Array<MidiEvent> = [];
        for (let i = 0; i < ccs.length; i += 2) {
            events.push({ ticks: 0, type: 'controlChange', channel: channel, cc: ccs[i], value: ccs[i + 1] });
        }
        events.push({ ticks: 0, type: 'noteOn', channel: channel, key: BankSelectBank.key, velocity: 100 });
        events.push({ ticks: 200000, type: 'noteOff', channel: channel, key: BankSelectBank.key });
        return events;
    }

    /** Loads the bank and `events` through the player, plays 0.2 s and returns the bank that sounds. */
    playedBank(events: Array<MidiEvent>): number {
        this.player.connect(this);
        this.player.setReverbType(-1);
        this.player.setChorusType(-1);
        this.player.loadSoundFont(BankSelectBank.build());
        this.player.loadMidi(
            events,
            BankSelectWorkerHarness.tempoMap,
            BankSelectWorkerHarness.timeSigMap,
            44100,
            441000
        );
        this.player.play();
        this._runPending();
        const frames = 8820;
        const left = new Float32Array(frames);
        const block = new Float32Array(441 * 2);
        for (let pos = 0; pos < frames; pos += 441) {
            this._runPending();
            this.sink.consume(441, block);
            for (let i = 0; i < 441; i++) {
                left[pos + i] = block[i * 2];
            }
        }
        return BankSelectBank.identifyTail(left, BankSelectWorkerHarness.rate, 4410);
    }

    sendMessage(msg: AlphaSynthWorkerMessage, _transfer: Array<ArrayBuffer>): void {
        this.handler.handleMessage(msg);
        this._runPending();
    }

    activate(): void {}

    sendToMain(msg: AlphaSynthWorkerMessage): void {
        if (this.onMessage !== null) {
            this.onMessage(msg);
        }
    }

    scheduleMicrotask(callback: () => void): void {
        this._pending.push(callback);
    }

    scheduleTimeout(callback: () => void): void {
        this._pending.push(callback);
    }

    private _runPending(): void {
        let guard = 0;
        while (this._pending.length > 0 && guard < 1000) {
            this._pending.shift()!();
            guard++;
        }
    }
}

describe('Bank select mode on the player and exporter', () => {
    function exportedBank(mode: BankSelectMode, events: Array<MidiEvent>): number {
        const options: AudioExportOptions = {
            sampleRate: 44100,
            masterVolume: 16383,
            metronomeVolume: 0,
            channelVolume: new Map<number, number>(),
            channelTransposition: new Map<number, number>(),
            playbackRange: null,
            portCount: 1,
            soundFontBuffers: [],
            playbackSpeed: 1,
            reverbType: -1,
            chorusType: -1,
            masterTuning: 0,
            bankSelectMode: mode,
            syncPoints: []
        };
        const core = new AudioExporterCore(options, null);
        core.loadSoundBanks([BankSelectBank.build()]);
        core.loadMidi(events, BankSelectWorkerHarness.tempoMap, BankSelectWorkerHarness.timeSigMap, 44100, 441000);
        core.applyOptions();
        const chunk = core.render(8820)!;
        const left = new Float32Array(chunk.samples.length / 2);
        for (let i = 0; i < left.length; i++) {
            left[i] = chunk.samples[i * 2];
        }
        core.destroy();
        return BankSelectBank.identifyTail(left, 44100, 4410);
    }

    it('the worker selects GS banks unless the player sets another mode', () => {
        const h = new BankSelectWorkerHarness();
        expect(h.playedBank(BankSelectWorkerHarness.note(0, [0, 7, 32, 104]))).toBe(7);
    });

    it('the player forwards the MMA mode to the worker', () => {
        const h = new BankSelectWorkerHarness();
        h.player.setBankSelectMode(BankSelectMode.Mma);
        // 7 × 128 + 104 = 1000
        expect(h.playedBank(BankSelectWorkerHarness.note(0, [0, 7, 32, 104]))).toBe(1000);
    });

    it('the player keeps percussion on bank 128 in MMA mode', () => {
        const h = new BankSelectWorkerHarness();
        h.player.setBankSelectMode(BankSelectMode.Mma);
        expect(h.playedBank(BankSelectWorkerHarness.note(9, [0, 0, 32, 77]))).toBe(128);
    });

    it('the exporter applies the mode of its options', () => {
        const events = BankSelectWorkerHarness.note(0, [0, 0, 32, 77]);
        expect(exportedBank(BankSelectMode.Gs, events)).toBe(0);
        expect(exportedBank(BankSelectMode.Mma, events)).toBe(77);
    });
});

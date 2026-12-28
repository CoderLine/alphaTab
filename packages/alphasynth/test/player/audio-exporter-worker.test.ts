import { BankSelectMode } from '@coderline/alphasynth/core/core/SynthTypes';
import type { AudioExportChunk } from '@coderline/alphasynth/player/AudioExportChunk';
import type { AudioExportOptions } from '@coderline/alphasynth/player/AudioExportOptions';
import type { MidiEvent, MidiTempoEvent, MidiTimeSigEvent } from '@coderline/alphasynth/player/MidiTypes';
import { ScriptedAudioSink } from 'test/test-helpers/ScriptedAudioSink';
import { describe, expect, it } from 'vitest';

/**
 * @record
 *
 * @internal
 */
interface AudioExporterWorkerMidiFixture {
    events: Array<MidiEvent>;
    tempoMap: Array<MidiTempoEvent>;
    timeSigMap: Array<MidiTimeSigEvent>;
    ticksPerBeat: number;
    durationTicks: number;
}

/**
 * @record
 *
 * @internal
 */
interface InitHandlerResult {
    handler: SynthWorkerHandler;
    output: AudioExporterWorkerMockOutput;
}

import type { SynthWorkerOutput } from '@coderline/alphasynth/player/SynthWorkerHandler';
import { SynthWorkerHandler } from '@coderline/alphasynth/player/SynthWorkerHandler';
import type { AlphaSynthWorkerMessage } from '@coderline/alphasynth/player/SynthWorkerProtocol';
import { TransportAction } from '@coderline/alphasynth/player/TransportAction';
import { TestData } from 'test/test-helpers/TestData';

/**
 * Mock SynthWorkerOutput shared between tests. Captures every sendToMain
 * message so the tests can assert on exporter-related replies directly.
 *
 * @internal
 */
class AudioExporterWorkerMockOutput implements SynthWorkerOutput {
    messages: Array<AlphaSynthWorkerMessage> = [];
    private _pending: Array<() => void> = [];

    sendToMain(msg: AlphaSynthWorkerMessage): void {
        this.messages.push(msg);
    }
    scheduleMicrotask(callback: () => void): void {
        this._pending.push(callback);
    }
    scheduleTimeout(callback: () => void): void {
        this._pending.push(callback);
    }
    runPending(): void {
        while (this._pending.length > 0) {
            this._pending.shift()!();
        }
    }
    ofType(cmd: string): Array<AlphaSynthWorkerMessage> {
        return this.messages.filter((m: AlphaSynthWorkerMessage) => m.cmd === cmd);
    }
    clear(): void {
        this.messages.splice(0, this.messages.length);
    }
}

/**
 * Static helpers for the audio-exporter worker tests. Top-level
 * functions/consts are not transpilable to C#/Kotlin; statics on a class
 * lower cleanly.
 *
 * @internal
 */
class AudioExporterWorkerTestHelpers {
    static readonly sampleRate: number = 44100;

    static loadSonivox(): ArrayBuffer {
        return TestData.loadArrayBuffer('test-data/core/sonivox.sf2');
    }

    static defaultOptions(): AudioExportOptions {
        return {
            sampleRate: AudioExporterWorkerTestHelpers.sampleRate,
            masterVolume: 16383,
            metronomeVolume: 0,
            channelVolume: new Map<number, number>(),
            channelProgram: new Map<number, number>(),
            channelPan: new Map<number, number>(),
            channelTransposition: new Map<number, number>(),
            playbackRange: null,
            portCount: 1,
            soundFontBuffers: [],
            playbackSpeed: 1.0,
            reverbType: 0,
            chorusType: 0,
            masterTuning: 0,
            bankSelectMode: BankSelectMode.Gs,
            syncPoints: []
        };
    }

    static makeOneNoteMidi(): AudioExporterWorkerMidiFixture {
        return {
            events: [
                { ticks: 0, type: 'noteOn', channel: 0, key: 48, velocity: 100 },
                { ticks: 960, type: 'noteOff', channel: 0, key: 48 }
            ],
            tempoMap: [{ ticks: 0, microsecondsPerBeat: 500_000 }],
            timeSigMap: [{ ticks: 0, numerator: 4, denominatorPow: 2 }],
            ticksPerBeat: 480,
            durationTicks: 960
        };
    }

    /** Sends `exporter.create` for the one-note fixture with the given bank source. */
    static create(handler: SynthWorkerHandler, exporterId: number, inheritBanks: boolean): void {
        const midi = AudioExporterWorkerTestHelpers.makeOneNoteMidi();
        handler.handleMessage({
            cmd: 'alphasynth.exporter.create',
            exporterId: exporterId,
            options: AudioExporterWorkerTestHelpers.defaultOptions(),
            inheritBanks: inheritBanks,
            events: midi.events,
            tempoMap: midi.tempoMap,
            timeSigMap: midi.timeSigMap,
            ticksPerBeat: midi.ticksPerBeat,
            durationTicks: midi.durationTicks
        });
    }

    /** Renders `exporterId` in 250 ms requests until the terminal `null` chunk. */
    static renderAll(
        handler: SynthWorkerHandler,
        output: AudioExporterWorkerMockOutput,
        exporterId: number
    ): Array<AudioExportChunk> {
        const chunks: Array<AudioExportChunk> = [];
        for (let request = 0; request < 100; request++) {
            output.clear();
            handler.handleMessage({ cmd: 'alphasynth.exporter.render', exporterId: exporterId, milliseconds: 250 });
            const rendered = output.ofType('alphasynth.exporter.rendered');
            expect(rendered.length).toBe(1);
            const reply = rendered[0];
            if (reply.cmd === 'alphasynth.exporter.rendered') {
                if (reply.chunk === null) {
                    return chunks;
                }
                chunks.push(reply.chunk);
            }
        }
        expect.fail('the export did not end');
        return chunks;
    }

    static peak(chunks: Array<AudioExportChunk>): number {
        let peak = 0;
        for (const chunk of chunks) {
            for (let i = 0; i < chunk.samples.length; i++) {
                peak = Math.max(peak, Math.abs(chunk.samples[i]));
            }
        }
        return peak;
    }

    static frames(chunks: Array<AudioExportChunk>): number {
        let frames = 0;
        for (const chunk of chunks) {
            frames += chunk.samples.length / 2;
        }
        return frames;
    }

    static initHandler(): InitHandlerResult {
        const handler = new SynthWorkerHandler();
        const output = new AudioExporterWorkerMockOutput();
        const sink = ScriptedAudioSink.forMilliseconds(500, AudioExporterWorkerTestHelpers.sampleRate);
        handler.init(sink, AudioExporterWorkerTestHelpers.sampleRate, output);
        sink.attach(handler, output);
        output.clear();
        return { handler, output };
    }
}

describe('SynthWorkerHandler — exporter lifecycle (inherit path)', () => {
    let handler: SynthWorkerHandler;
    let output: AudioExporterWorkerMockOutput;
    let sf2: ArrayBuffer;

    function setupEach(): void {
        const init = AudioExporterWorkerTestHelpers.initHandler();
        handler = init.handler;
        output = init.output;
        sf2 = AudioExporterWorkerTestHelpers.loadSonivox();
        handler.handleMessage({ cmd: 'alphasynth.loadBank', buffer: sf2 });
        output.clear();
    }

    it('creates, renders non-null chunks, and disposes cleanly', () => {
        setupEach();
        const midi = AudioExporterWorkerTestHelpers.makeOneNoteMidi();
        handler.handleMessage({
            cmd: 'alphasynth.exporter.create',
            exporterId: 7,
            options: AudioExporterWorkerTestHelpers.defaultOptions(),
            inheritBanks: true,
            events: midi.events,
            tempoMap: midi.tempoMap,
            timeSigMap: midi.timeSigMap,
            ticksPerBeat: midi.ticksPerBeat,
            durationTicks: midi.durationTicks
        });

        const created = output.ofType('alphasynth.exporter.created');
        expect(created.length).toBe(1);
        const c0 = created[0];
        if (c0.cmd === 'alphasynth.exporter.created') {
            expect(c0.exporterId).toBe(7);
        }

        output.clear();
        // Request 100 ms of audio.
        handler.handleMessage({ cmd: 'alphasynth.exporter.render', exporterId: 7, milliseconds: 100 });
        const rendered = output.ofType('alphasynth.exporter.rendered');
        expect(rendered.length).toBeGreaterThan(0);
        const first = rendered[0];
        if (first.cmd === 'alphasynth.exporter.rendered') {
            expect(first.exporterId).toBe(7);
            expect(first.chunk).not.toBeNull();
            expect(first.chunk!.samples.length).toBeGreaterThan(0);
            expect(first.chunk!.samples.length % 2).toBe(0);
        }

        output.clear();
        handler.handleMessage({ cmd: 'alphasynth.exporter.dispose', exporterId: 7 });
        // Render after dispose should produce an error reply.
        handler.handleMessage({ cmd: 'alphasynth.exporter.render', exporterId: 7, milliseconds: 50 });
        const errors = output.ofType('alphasynth.exporter.error');
        expect(errors.length).toBe(1);
        const e0 = errors[0];
        if (e0.cmd === 'alphasynth.exporter.error') {
            expect(e0.exporterId).toBe(7);
        }
    });

    it('a render request longer than the song produces one reply with the whole song', () => {
        setupEach();
        const midi = AudioExporterWorkerTestHelpers.makeOneNoteMidi();
        handler.handleMessage({
            cmd: 'alphasynth.exporter.create',
            exporterId: 1,
            options: AudioExporterWorkerTestHelpers.defaultOptions(),
            inheritBanks: true,
            events: midi.events,
            tempoMap: midi.tempoMap,
            timeSigMap: midi.timeSigMap,
            ticksPerBeat: midi.ticksPerBeat,
            durationTicks: midi.durationTicks
        });
        output.clear();

        // the song lasts 1 s
        handler.handleMessage({ cmd: 'alphasynth.exporter.render', exporterId: 1, milliseconds: 2500 });
        const rendered = output.ofType('alphasynth.exporter.rendered');
        expect(rendered.length).toBe(1);
        const r0 = rendered[0];
        if (r0.cmd === 'alphasynth.exporter.rendered') {
            const sampleRate = AudioExporterWorkerTestHelpers.sampleRate;
            expect(r0.chunk!.samples.length / 2).toBeGreaterThanOrEqual(sampleRate);
        }
    });

    it('render with unknown exporterId produces an error', () => {
        setupEach();
        handler.handleMessage({ cmd: 'alphasynth.exporter.render', exporterId: 9999, milliseconds: 50 });
        const errors = output.ofType('alphasynth.exporter.error');
        expect(errors.length).toBe(1);
        const e0 = errors[0];
        if (e0.cmd === 'alphasynth.exporter.error') {
            expect(e0.exporterId).toBe(9999);
        }
    });
});

describe('SynthWorkerHandler — exporter bank source resolution', () => {
    it('inheritBanks=true with no cached banks renders silence of the song length', () => {
        const init = AudioExporterWorkerTestHelpers.initHandler();
        const handler = init.handler;
        const output = init.output;
        AudioExporterWorkerTestHelpers.create(handler, 1, true);
        expect(output.ofType('alphasynth.exporter.error').length).toBe(0);
        expect(output.ofType('alphasynth.exporter.created').length).toBe(1);

        const chunks = AudioExporterWorkerTestHelpers.renderAll(handler, output, 1);
        // 960 ticks at 480 ticks per beat and 120 BPM: 1 s, rendered in 64-frame blocks.
        expect(chunks.length).toBe(4);
        expect(chunks[0].currentTick).toBe(0);
        expect(chunks[0].currentTimeMs).toBe(0);
        expect(chunks[1].currentTick).toBe(chunks[0].nextTick);
        expect(chunks[1].currentTimeMs).toBeCloseTo((chunks[0].samples.length / 2 / 44100) * 1000, 6);
        expect(chunks[3].nextTick).toBeGreaterThanOrEqual(960);
        expect(chunks[3].endTick).toBe(960);
        expect(chunks[3].endTimeMs).toBeCloseTo(1000, 6);
        const frames = AudioExporterWorkerTestHelpers.frames(chunks);
        expect(frames).toBeGreaterThanOrEqual(44100);
        expect(frames).toBeLessThan(44100 + 64);
        expect(AudioExporterWorkerTestHelpers.peak(chunks)).toBe(0);
    });

    it('inheritBanks=false without supplied buffers → error', () => {
        const init = AudioExporterWorkerTestHelpers.initHandler();
        const handler = init.handler;
        const output = init.output;
        AudioExporterWorkerTestHelpers.create(handler, 1, false);
        expect(output.ofType('alphasynth.exporter.created').length).toBe(0);
        const errors = output.ofType('alphasynth.exporter.error');
        expect(errors.length).toBe(1);
        const e0 = errors[0];
        if (e0.cmd === 'alphasynth.exporter.error') {
            expect(e0.message).toContain('inheritBanks is false');
        }
    });

    it('supplied soundFontBuffers are used even when inheritBanks=true', () => {
        const result2 = AudioExporterWorkerTestHelpers.initHandler();
        const handler = result2.handler;
        const output = result2.output;
        // No live bank loaded: the sound comes from the supplied buffers.
        const midi = AudioExporterWorkerTestHelpers.makeOneNoteMidi();
        const options = AudioExporterWorkerTestHelpers.defaultOptions();
        const sf2 = AudioExporterWorkerTestHelpers.loadSonivox();
        options.soundFontBuffers = [sf2];
        handler.handleMessage({
            cmd: 'alphasynth.exporter.create',
            exporterId: 2,
            options: options,
            inheritBanks: true,
            events: midi.events,
            tempoMap: midi.tempoMap,
            timeSigMap: midi.timeSigMap,
            ticksPerBeat: midi.ticksPerBeat,
            durationTicks: midi.durationTicks
        });
        expect(output.ofType('alphasynth.exporter.created').length).toBe(1);
        expect(output.ofType('alphasynth.exporter.error').length).toBe(0);
    });
});

describe('SynthWorkerHandler — concurrent exporters', () => {
    it('exports read the bank of the playing song without a copy and get identical audio', () => {
        const init = AudioExporterWorkerTestHelpers.initHandler();
        const handler = init.handler;
        const output = init.output;
        const sf2 = AudioExporterWorkerTestHelpers.loadSonivox();
        handler.handleMessage({ cmd: 'alphasynth.loadBank', buffer: sf2 });
        expect(handler.loadedBankBuffers[0]).toBe(sf2);
        const midi = AudioExporterWorkerTestHelpers.makeOneNoteMidi();
        handler.handleMessage({
            cmd: 'alphasynth.loadMidi',
            events: midi.events,
            tempoMap: midi.tempoMap,
            timeSigMap: midi.timeSigMap,
            ticksPerBeat: midi.ticksPerBeat,
            durationTicks: midi.durationTicks
        });
        handler.handleMessage({
            cmd: 'alphasynth.transport',
            action: TransportAction.Play,
            tick: 0,
            generation: 1
        });
        output.runPending();
        expect(handler.activeVoiceCount).toBeGreaterThan(0);

        AudioExporterWorkerTestHelpers.create(handler, 1, true);
        const first = AudioExporterWorkerTestHelpers.renderAll(handler, output, 1);
        handler.handleMessage({ cmd: 'alphasynth.exporter.dispose', exporterId: 1 });
        AudioExporterWorkerTestHelpers.create(handler, 2, true);
        const second = AudioExporterWorkerTestHelpers.renderAll(handler, output, 2);
        expect(handler.activeVoiceCount).toBeGreaterThan(0);

        expect(AudioExporterWorkerTestHelpers.peak(first)).toBeGreaterThan(0.01);
        expect(second.length).toBe(first.length);
        let differences = 0;
        for (let i = 0; i < first.length; i++) {
            expect(second[i].samples.length).toBe(first[i].samples.length);
            for (let k = 0; k < first[i].samples.length; k++) {
                if (second[i].samples[k] !== first[i].samples[k]) {
                    differences++;
                }
            }
        }
        expect(differences).toBe(0);
    });

    it('two exporters render independently and interleaved', () => {
        const result3 = AudioExporterWorkerTestHelpers.initHandler();
        const handler = result3.handler;
        const output = result3.output;
        const sf2 = AudioExporterWorkerTestHelpers.loadSonivox();
        handler.handleMessage({ cmd: 'alphasynth.loadBank', buffer: sf2 });
        output.clear();

        const midi = AudioExporterWorkerTestHelpers.makeOneNoteMidi();

        handler.handleMessage({
            cmd: 'alphasynth.exporter.create',
            exporterId: 100,
            options: AudioExporterWorkerTestHelpers.defaultOptions(),
            inheritBanks: true,
            events: midi.events,
            tempoMap: midi.tempoMap,
            timeSigMap: midi.timeSigMap,
            ticksPerBeat: midi.ticksPerBeat,
            durationTicks: midi.durationTicks
        });
        handler.handleMessage({
            cmd: 'alphasynth.exporter.create',
            exporterId: 101,
            options: AudioExporterWorkerTestHelpers.defaultOptions(),
            inheritBanks: true,
            events: midi.events,
            tempoMap: midi.tempoMap,
            timeSigMap: midi.timeSigMap,
            ticksPerBeat: midi.ticksPerBeat,
            durationTicks: midi.durationTicks
        });

        expect(output.ofType('alphasynth.exporter.created').length).toBe(2);

        output.clear();
        // Interleave renders.
        handler.handleMessage({ cmd: 'alphasynth.exporter.render', exporterId: 100, milliseconds: 50 });
        handler.handleMessage({ cmd: 'alphasynth.exporter.render', exporterId: 101, milliseconds: 50 });

        const rendered = output.ofType('alphasynth.exporter.rendered');
        // Each render of 50 ms produces exactly 1 reply (well under the 1 s cap).
        expect(rendered.length).toBe(2);
        const ids: Array<number> = [];
        for (const m of rendered) {
            if (m.cmd === 'alphasynth.exporter.rendered') {
                ids.push(m.exporterId);
            }
        }
        // Order preserved: 100 then 101.
        expect(ids).toEqual([100, 101]);
    });
});

describe('SynthWorkerHandler — bank cache lifecycle', () => {
    it('removeBank purges the matching cache entry — later inherit renders silence', () => {
        const result4 = AudioExporterWorkerTestHelpers.initHandler();
        const handler = result4.handler;
        const output = result4.output;
        const sf2 = AudioExporterWorkerTestHelpers.loadSonivox();
        handler.handleMessage({ cmd: 'alphasynth.loadBank', buffer: sf2 });
        const bankInfo = output.ofType('alphasynth.bankInfo');
        expect(bankInfo.length).toBe(1);
        const bi0 = bankInfo[0];
        let bankId = 0;
        if (bi0.cmd === 'alphasynth.bankInfo') {
            bankId = bi0.bankId;
        }
        output.clear();

        AudioExporterWorkerTestHelpers.create(handler, 41, true);
        const withBank = AudioExporterWorkerTestHelpers.renderAll(handler, output, 41);
        expect(AudioExporterWorkerTestHelpers.peak(withBank)).toBeGreaterThan(0.01);

        handler.handleMessage({ cmd: 'alphasynth.removeBank', bankId: bankId });
        output.clear();

        AudioExporterWorkerTestHelpers.create(handler, 42, true);
        expect(output.ofType('alphasynth.exporter.created').length).toBe(1);
        const withoutBank = AudioExporterWorkerTestHelpers.renderAll(handler, output, 42);
        expect(AudioExporterWorkerTestHelpers.frames(withoutBank)).toBe(
            AudioExporterWorkerTestHelpers.frames(withBank)
        );
        expect(AudioExporterWorkerTestHelpers.peak(withoutBank)).toBe(0);
    });
});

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
            channelTransposition: new Map<number, number>(),
            playbackRange: null,
            portCount: 1,
            soundFontBuffers: [],
            playbackSpeed: 1.0,
            reverbType: 0,
            chorusType: 0,
            masterTuning: 0,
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

    it('caps per-reply render at 1000 ms — long request produces multiple replies', () => {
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

        // Ask for 2500 ms — should split into 3 chunks (1000, 1000, 500) plus
        // potentially a trailing null if the song ends inside the window.
        handler.handleMessage({ cmd: 'alphasynth.exporter.render', exporterId: 1, milliseconds: 2500 });
        const rendered = output.ofType('alphasynth.exporter.rendered');
        // Song duration is 1 s — the first 1000 ms reply renders the song,
        // the second reply may or may not be null terminator, the third
        // definitely is. We assert at least 2 replies arrive for a >1000 ms
        // request (the exact count depends on whether the song-end happens
        // to land on the reply boundary).
        expect(rendered.length).toBeGreaterThanOrEqual(2);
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
    it('inheritBanks=true with no cached banks → error', () => {
        const result1 = AudioExporterWorkerTestHelpers.initHandler();
        const handler = result1.handler;
        const output = result1.output;
        // No loadBank call → inherit cache empty.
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
        const errors = output.ofType('alphasynth.exporter.error');
        expect(errors.length).toBe(1);
        const e0 = errors[0];
        if (e0.cmd === 'alphasynth.exporter.error') {
            expect(e0.message).toContain('no banks');
        }
    });

    it('supplied soundFontBuffers are used even when inheritBanks=true', () => {
        const result2 = AudioExporterWorkerTestHelpers.initHandler();
        const handler = result2.handler;
        const output = result2.output;
        // NOTE: no live bank loaded — inherit would fail, so only the
        // supplied buffers path can succeed here.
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
    it('removeBank purges the matching cache entry — later inherit fails', () => {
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

        handler.handleMessage({ cmd: 'alphasynth.removeBank', bankId: bankId });
        output.clear();

        // Inherit should now fail because the cache was emptied.
        const midi = AudioExporterWorkerTestHelpers.makeOneNoteMidi();
        handler.handleMessage({
            cmd: 'alphasynth.exporter.create',
            exporterId: 42,
            options: AudioExporterWorkerTestHelpers.defaultOptions(),
            inheritBanks: true,
            events: midi.events,
            tempoMap: midi.tempoMap,
            timeSigMap: midi.timeSigMap,
            ticksPerBeat: midi.ticksPerBeat,
            durationTicks: midi.durationTicks
        });
        const errors = output.ofType('alphasynth.exporter.error');
        expect(errors.length).toBe(1);
    });
});

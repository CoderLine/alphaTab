import type { ISynthOutput } from '@coderline/alphasynth/player/ISynthOutput';
import type { ILogger } from '@coderline/alphasynth/player/Logger';
import { Logger } from '@coderline/alphasynth/player/Logger';
import { LogLevel } from '@coderline/alphasynth/player/LogLevel';
import type { MidiTempoEvent } from '@coderline/alphasynth/player/MidiTypes';
import { SynthPlayer } from '@coderline/alphasynth/player/SynthPlayer';
import type { SynthWorkerOutput } from '@coderline/alphasynth/player/SynthWorkerHandler';
import { SynthWorkerHandler } from '@coderline/alphasynth/player/SynthWorkerHandler';
import type { AlphaSynthWorkerMessage } from '@coderline/alphasynth/player/SynthWorkerProtocol';
import type { PositionUpdateView } from 'test/test-helpers/PositionUpdates';
import { PositionUpdates } from 'test/test-helpers/PositionUpdates';
import { ScriptedAudioSink } from 'test/test-helpers/ScriptedAudioSink';
import { describe, expect, it } from 'vitest';

/**
 * @internal
 */
class CarrierMockOutput implements SynthWorkerOutput {
    messages: Array<AlphaSynthWorkerMessage> = [];

    sendToMain(msg: AlphaSynthWorkerMessage): void {
        this.messages.push(msg);
    }

    scheduleMicrotask(_callback: () => void): void {}

    scheduleTimeout(_callback: () => void): void {}

    count(cmd: string): number {
        return this.messages.filter((m: AlphaSynthWorkerMessage) => m.cmd === cmd).length;
    }

    positions(): Array<PositionUpdateView> {
        return PositionUpdates.collect(this.messages);
    }

    clear(): void {
        this.messages.splice(0, this.messages.length);
    }
}

/**
 * @internal
 */
class CarrierHarness {
    static readonly sampleRate: number = 44100;
    /** ticksPerBeat 44100 at 1 s per beat: 1 tick = 1 sample. */
    static readonly unitTempo: Array<MidiTempoEvent> = [{ ticks: 0, microsecondsPerBeat: 1_000_000 }];

    readonly handler: SynthWorkerHandler = new SynthWorkerHandler();
    readonly output: CarrierMockOutput = new CarrierMockOutput();

    constructor(tempoMap: Array<MidiTempoEvent>, durationTicks: number) {
        const sink = ScriptedAudioSink.forMilliseconds(1000, CarrierHarness.sampleRate);
        this.handler.init(sink, CarrierHarness.sampleRate, this.output);
        sink.attach(this.handler, this.output);
        this.handler.handleMessage({
            cmd: 'alphasynth.loadMidi',
            events: [],
            tempoMap: tempoMap,
            timeSigMap: [{ ticks: 0, numerator: 4, denominatorPow: 2 }],
            ticksPerBeat: 44100,
            durationTicks: durationTicks
        });
        this.output.clear();
    }

    last(): PositionUpdateView {
        const all = this.output.positions();
        return all[all.length - 1];
    }
}

describe('position events carry tempo (PAR-111)', () => {
    // 120 BPM until tick 88200 (2 beats), then 60 BPM.
    const tempoMap: Array<MidiTempoEvent> = [
        { ticks: 0, microsecondsPerBeat: 500_000 },
        { ticks: 88200, microsecondsPerBeat: 1_000_000 }
    ];

    it('reports the tempo-map BPM at the seek tick', () => {
        const h = new CarrierHarness(tempoMap, 441000);
        h.handler.handleMessage({ cmd: 'alphasynth.seek', tick: 44100 });
        expect(h.last().originalTempo).toBeCloseTo(120, 9);
        expect(h.last().modifiedTempo).toBeCloseTo(120, 9);

        h.handler.handleMessage({ cmd: 'alphasynth.seek', tick: 100000 });
        expect(h.last().originalTempo).toBeCloseTo(60, 9);
        expect(h.last().modifiedTempo).toBeCloseTo(60, 9);
    });

    it('scales modifiedTempo by the playback speed and keeps originalTempo', () => {
        const h = new CarrierHarness(tempoMap, 441000);
        h.handler.handleMessage({ cmd: 'alphasynth.setPlaybackSpeed', speed: 0.5 });
        h.handler.handleMessage({ cmd: 'alphasynth.seek', tick: 44100 });
        expect(h.last().originalTempo).toBeCloseTo(120, 9);
        expect(h.last().modifiedTempo).toBeCloseTo(60, 9);
    });
});

/**
 * @internal
 */
class CarrierPlayerOutput implements ISynthOutput {
    readonly sampleRate: number = 44100;
    onMessage: ((msg: AlphaSynthWorkerMessage) => void) | null = null;
    sent: Array<AlphaSynthWorkerMessage> = [];

    sendMessage(msg: AlphaSynthWorkerMessage, _transfer: Array<ArrayBuffer>): void {
        this.sent.push(msg);
    }

    activate(): void {}
}

/**
 * @internal
 */
class RecordingLogger implements ILogger {
    lines: Array<string> = [];

    debug(category: string, msg: string): void {
        this.lines.push(`D ${category} ${msg}`);
    }

    info(category: string, msg: string): void {
        this.lines.push(`I ${category} ${msg}`);
    }

    warning(category: string, msg: string): void {
        this.lines.push(`W ${category} ${msg}`);
    }

    error(category: string, msg: string): void {
        this.lines.push(`E ${category} ${msg}`);
    }
}

describe('log level and diagnostics (PAR-118)', () => {
    function withLogger(body: () => void): void {
        const savedLevel = Logger.logLevel;
        const savedLog = Logger.log;
        try {
            body();
        } finally {
            Logger.logLevel = savedLevel;
            Logger.log = savedLog;
        }
    }

    it('drops everything while no sink is installed', () => {
        withLogger(() => {
            Logger.log = null;
            Logger.logLevel = LogLevel.Debug;
            const h = new CarrierHarness(CarrierHarness.unitTempo, 441000);
            h.handler.handleMessage({ cmd: 'alphasynth.play' });
            expect(Logger.isEnabled(LogLevel.Error)).toBe(false);
        });
    });

    it('the worker applies setLogLevel and logs commands at debug', () => {
        withLogger(() => {
            const sink = new RecordingLogger();
            Logger.log = sink;
            Logger.logLevel = LogLevel.None;
            const h = new CarrierHarness(CarrierHarness.unitTempo, 441000);
            h.handler.handleMessage({ cmd: 'alphasynth.seek', tick: 10 });
            expect(sink.lines.length).toBe(0);

            h.handler.handleMessage({ cmd: 'alphasynth.setLogLevel', level: LogLevel.Debug });
            expect(Logger.logLevel).toBe(LogLevel.Debug);
            h.handler.handleMessage({ cmd: 'alphasynth.seek', tick: 10 });
            expect(sink.lines).toContain('D SynthWorker command alphasynth.seek');
        });
    });

    it('filters by level', () => {
        withLogger(() => {
            const sink = new RecordingLogger();
            Logger.log = sink;
            Logger.logLevel = LogLevel.Warning;
            Logger.debug('t', 'a');
            Logger.info('t', 'b');
            Logger.warning('t', 'c');
            Logger.error('t', 'd');
            expect(sink.lines).toEqual(['W t c', 'E t d']);
        });
    });

    it('reports a failed MIDI load as an error', () => {
        withLogger(() => {
            const sink = new RecordingLogger();
            Logger.log = sink;
            Logger.logLevel = LogLevel.Error;
            const h = new CarrierHarness(CarrierHarness.unitTempo, 441000);
            h.handler.handleMessage({
                cmd: 'alphasynth.loadMidi',
                events: [],
                tempoMap: [],
                timeSigMap: [],
                ticksPerBeat: 0,
                durationTicks: 0
            });
            expect(h.output.count('alphasynth.midiLoadFailed')).toBe(1);
            expect(sink.lines.length).toBe(1);
            expect(sink.lines[0].startsWith('E SynthWorker MIDI load failed')).toBe(true);
        });
    });

    it('SynthPlayer.logLevel sets the local level and forwards it to the worker', () => {
        withLogger(() => {
            Logger.logLevel = LogLevel.Info;
            const player = new SynthPlayer();
            const output = new CarrierPlayerOutput();
            player.connect(output);
            player.logLevel = LogLevel.Warning;
            const levels: Array<LogLevel> = [];
            for (const m of output.sent) {
                if (m.cmd === 'alphasynth.setLogLevel') {
                    levels.push(m.level);
                }
            }
            expect(levels).toEqual([LogLevel.Warning]);
            expect(Logger.logLevel).toBe(LogLevel.Warning);
            expect(player.logLevel).toBe(LogLevel.Warning);
        });
    });
});

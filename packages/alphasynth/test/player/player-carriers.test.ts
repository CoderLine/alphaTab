import type { BackingTrackSyncPoint } from '@coderline/alphasynth/player/BackingTrackSyncPoint';
import type { ISynthOutput } from '@coderline/alphasynth/player/ISynthOutput';
import type { ILogger } from '@coderline/alphasynth/player/Logger';
import { Logger } from '@coderline/alphasynth/player/Logger';
import { LogLevel } from '@coderline/alphasynth/player/LogLevel';
import type { MidiTempoEvent } from '@coderline/alphasynth/player/MidiTypes';
import { PlaybackMode } from '@coderline/alphasynth/player/PlaybackMode';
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

    externalSeeks(): Array<number> {
        const result: Array<number> = [];
        for (const m of this.messages) {
            if (m.cmd === 'alphasynth.externalSeek') {
                result.push(m.timeMs);
            }
        }
        return result;
    }

    stopped(): number {
        let n = 0;
        for (const m of this.messages) {
            if (m.cmd === 'alphasynth.stateChanged' && m.stopped) {
                n++;
            }
        }
        return n;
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

    startExternal(): void {
        this.handler.handleMessage({ cmd: 'alphasynth.setPlaybackMode', mode: PlaybackMode.ExternalClockOnly });
        this.handler.handleMessage({ cmd: 'alphasynth.play' });
        this.output.clear();
    }

    time(timeMs: number): void {
        this.handler.handleMessage({ cmd: 'alphasynth.externalTimeUpdate', timeMs: timeMs });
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

    it('uses the sync-point tempo in external-clock mode and the speed on top', () => {
        const h = new CarrierHarness(CarrierHarness.unitTempo, 441000);
        const points: Array<BackingTrackSyncPoint> = [
            {
                synthTick: 0,
                synthTime: 0,
                synthBpm: 60,
                syncTime: 0,
                syncBpm: 90,
                masterBarIndex: 0,
                masterBarOccurence: 0
            },
            {
                synthTick: 100000,
                synthTime: 2267.57,
                synthBpm: 60,
                syncTime: 3000,
                syncBpm: 45,
                masterBarIndex: 1,
                masterBarOccurence: 0
            }
        ];
        h.handler.handleMessage({ cmd: 'alphasynth.updateSyncPoints', syncPoints: points });
        h.startExternal();
        h.time(10);
        expect(h.last().originalTempo).toBeCloseTo(60, 9);
        expect(h.last().modifiedTempo).toBeCloseTo(90, 9);

        h.handler.handleMessage({ cmd: 'alphasynth.setPlaybackSpeed', speed: 3 });
        h.time(3500);
        expect(h.last().modifiedTempo).toBeCloseTo(135, 9);
    });
});

describe('external-clock end, loop and range (PAR-112)', () => {
    it('finishes and stops at the end, asking the media to rewind', () => {
        const h = new CarrierHarness(CarrierHarness.unitTempo, 441000);
        h.startExternal();
        h.time(9990);
        expect(h.output.count('alphasynth.finished')).toBe(0);

        h.time(10100);
        expect(h.output.count('alphasynth.finished')).toBe(1);
        expect(h.output.stopped()).toBe(1);
        expect(h.output.externalSeeks()).toEqual([0]);
        expect(h.last().currentTick).toBe(0);
        expect(h.last().isSeek).toBe(true);
    });

    it('loops to the start without stopping', () => {
        const h = new CarrierHarness(CarrierHarness.unitTempo, 441000);
        h.handler.handleMessage({ cmd: 'alphasynth.setLoopEnabled', enabled: true });
        h.startExternal();
        h.time(10100);

        expect(h.output.count('alphasynth.finished')).toBe(1);
        expect(h.output.stopped()).toBe(0);
        expect(h.output.externalSeeks()).toEqual([0]);
        expect(h.last().currentTick).toBe(0);

        h.output.clear();
        h.time(40);
        expect(h.last().isSeek).toBe(false);
        expect(h.last().currentTick).toBeGreaterThan(1700);
        expect(h.output.count('alphasynth.finished')).toBe(0);
    });

    it('ends at the playback range end and rewinds to the range start', () => {
        const h = new CarrierHarness(CarrierHarness.unitTempo, 441000);
        h.handler.handleMessage({ cmd: 'alphasynth.setPlaybackRange', startTick: 88200, endTick: 176400 });
        h.startExternal();
        h.time(2000);
        h.time(3990);
        expect(h.output.count('alphasynth.finished')).toBe(0);
        h.time(4050);

        expect(h.output.count('alphasynth.finished')).toBe(1);
        expect(h.output.stopped()).toBe(1);
        expect(h.output.externalSeeks()).toEqual([2000]);
        expect(h.last().currentTick).toBe(88200);
    });

    it('loops within the playback range', () => {
        const h = new CarrierHarness(CarrierHarness.unitTempo, 441000);
        h.handler.handleMessage({ cmd: 'alphasynth.setPlaybackRange', startTick: 88200, endTick: 176400 });
        h.handler.handleMessage({ cmd: 'alphasynth.setLoopEnabled', enabled: true });
        h.startExternal();
        h.time(4100);
        expect(h.output.count('alphasynth.finished')).toBe(1);
        expect(h.output.stopped()).toBe(0);
        expect(h.output.externalSeeks()).toEqual([2000]);
        expect(h.last().currentTick).toBe(88200);
    });

    it('maps the media rewind through the sync points', () => {
        const h = new CarrierHarness(CarrierHarness.unitTempo, 441000);
        const points: Array<BackingTrackSyncPoint> = [
            {
                synthTick: 0,
                synthTime: 0,
                synthBpm: 60,
                syncTime: 500,
                syncBpm: 60,
                masterBarIndex: 0,
                masterBarOccurence: 0
            },
            {
                synthTick: 441000,
                synthTime: 10000,
                synthBpm: 60,
                syncTime: 12500,
                syncBpm: 48,
                masterBarIndex: 4,
                masterBarOccurence: 0
            }
        ];
        h.handler.handleMessage({ cmd: 'alphasynth.updateSyncPoints', syncPoints: points });
        h.handler.handleMessage({ cmd: 'alphasynth.setPlaybackRange', startTick: 220500, endTick: 441000 });
        h.startExternal();
        h.output.clear();
        h.time(12600);
        expect(h.output.count('alphasynth.finished')).toBe(1);
        // synth 5000 ms lies halfway between the anchors: sync 500 + 0.5 * 12000.
        expect(h.output.externalSeeks()[0]).toBeCloseTo(6500, 6);
    });

    it('does not finish while paused', () => {
        const h = new CarrierHarness(CarrierHarness.unitTempo, 441000);
        h.startExternal();
        h.handler.handleMessage({ cmd: 'alphasynth.pause' });
        h.output.clear();
        h.time(12000);
        expect(h.output.count('alphasynth.finished')).toBe(0);
        expect(h.output.stopped()).toBe(0);
    });

    it('asks the media to follow a seek in external mode', () => {
        const h = new CarrierHarness(CarrierHarness.unitTempo, 441000);
        h.startExternal();
        h.handler.handleMessage({ cmd: 'alphasynth.seek', tick: 132300 });
        expect(h.output.externalSeeks()).toEqual([3000]);
    });

    it('does not ask the media to seek for a scrub driven by the media itself', () => {
        const h = new CarrierHarness(CarrierHarness.unitTempo, 441000);
        h.startExternal();
        h.time(5000);
        expect(h.output.externalSeeks().length).toBe(0);
        expect(h.last().isSeek).toBe(true);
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

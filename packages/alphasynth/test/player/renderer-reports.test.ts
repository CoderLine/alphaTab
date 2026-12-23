import { MidiEventTypeCode, MidiEventTypeCodes } from '@coderline/alphasynth/player/MidiEventTypeCode';
import type { MidiEvent } from '@coderline/alphasynth/player/MidiTypes';
import { PlayedPart } from '@coderline/alphasynth/player/PlayedPart';
import type { SynthWorkerOutput } from '@coderline/alphasynth/player/SynthWorkerHandler';
import { SynthWorkerHandler } from '@coderline/alphasynth/player/SynthWorkerHandler';
import type { AlphaSynthWorkerMessage } from '@coderline/alphasynth/player/SynthWorkerProtocol';
import { TransportAction } from '@coderline/alphasynth/player/TransportAction';
import { AuditRender } from 'test/test-helpers/AuditRender';
import { ScriptedAudioSink } from 'test/test-helpers/ScriptedAudioSink';
import { describe, expect, it } from 'vitest';

/**
 * A `played` report of the handler, with the output frames the sink had played when it arrived.
 *
 * @record
 * @internal
 */
interface RendererReport {
    generation: number;
    part: PlayedPart;
    frames: number;
    sample: number;
    seams: number;
    seamEndSample: number;
    periodic: boolean;
}

/**
 * @internal
 */
class RendererReportOutput implements SynthWorkerOutput {
    public readonly messages: Array<AlphaSynthWorkerMessage> = [];
    public readonly reports: Array<RendererReport> = [];
    private readonly _pending: Array<() => void> = [];

    public sendToMain(msg: AlphaSynthWorkerMessage): void {
        this.messages.push(msg);
        if (msg.cmd === 'alphasynth.played') {
            this.reports.push({
                generation: msg.generation,
                part: msg.part,
                frames: msg.frames,
                sample: msg.sample,
                seams: msg.seams,
                seamEndSample: msg.seamEndSample,
                periodic: msg.periodic
            });
        }
    }

    public scheduleMicrotask(callback: () => void): void {
        this._pending.push(callback);
    }

    public scheduleTimeout(callback: () => void): void {
        this._pending.push(callback);
    }

    public drain(): void {
        let iterations = 0;
        while (this._pending.length > 0 && iterations < 1000) {
            this._pending.shift()!();
            iterations++;
        }
    }

    public count(cmd: string): number {
        return this.messages.filter((m: AlphaSynthWorkerMessage) => m.cmd === cmd).length;
    }

    public clear(): void {
        this.messages.splice(0, this.messages.length);
        this.reports.splice(0, this.reports.length);
    }
}

/**
 * A transport-driven handler on a scripted sink: 1 tick = 1 frame (44100 ticks per beat at
 * 60 BPM, 44.1 kHz), 11 chunks of 1024 frames buffered, one held note at tick 0 plus the events
 * given.
 *
 * @internal
 */
class RendererReportRig {
    public static readonly sampleRate: number = 44100;
    /** 50 ms of output frames: the periodic report interval. */
    public static readonly intervalFrames: number = 2205;

    public readonly handler: SynthWorkerHandler = new SynthWorkerHandler();
    public readonly output: RendererReportOutput = new RendererReportOutput();
    public readonly sink: ScriptedAudioSink;
    public generation: number = 0;
    public played: number = 0;

    public constructor(durationTicks: number, playFade: boolean, events: Array<MidiEvent>) {
        this.sink = new ScriptedAudioSink(11 * 1024, 1024, playFade);
        this.handler.init(this.sink, RendererReportRig.sampleRate, this.output);
        this.sink.attach(this.handler, this.output);
        this.handler.handleMessage({
            cmd: 'alphasynth.transport',
            action: TransportAction.Stop,
            tick: 0,
            generation: 0
        });
        this.handler.handleMessage({
            cmd: 'alphasynth.loadBank',
            buffer: AuditRender.buildBank({ loopStart: 100, loopEnd: 1900 })
        });
        const all: Array<MidiEvent> = [{ ticks: 0, type: 'noteOn', channel: 0, key: 60, velocity: 100 }];
        for (const ev of events) {
            all.push(ev);
        }
        this.handler.handleMessage({
            cmd: 'alphasynth.loadMidi',
            events: all,
            tempoMap: [{ ticks: 0, microsecondsPerBeat: 1_000_000 }],
            timeSigMap: [{ ticks: 0, numerator: 4, denominatorPow: 2 }],
            ticksPerBeat: 44100,
            durationTicks: durationTicks
        });
        this.output.drain();
    }

    public transport(action: TransportAction, tick: number): void {
        this.generation++;
        this.handler.handleMessage({
            cmd: 'alphasynth.transport',
            action: action,
            tick: tick,
            generation: this.generation
        });
    }

    /** Consumes `frames` in 128-frame quanta, letting the handler refill after each. */
    public consume(frames: number): void {
        for (let done = 0; done < frames; done += 128) {
            this.output.drain();
            this.sink.consume(128, null);
            this.played += 128;
        }
        this.output.drain();
    }

    public reportsOf(part: PlayedPart): Array<RendererReport> {
        return this.output.reports.filter((r: RendererReport) => r.part === part);
    }

    public last(): RendererReport {
        return this.output.reports[this.output.reports.length - 1];
    }
}

describe('SynthWorkerHandler transport reports', () => {
    it('reports at the first played frames after a play, then every 50 ms of output', () => {
        const rig = new RendererReportRig(441000, false, []);
        rig.output.clear();
        rig.transport(TransportAction.Play, 0);
        rig.consume(44100);
        const reports = rig.output.reports;
        expect(reports.length).toBeGreaterThan(10);
        expect(reports[0].frames).toBe(128);
        expect(reports[0].periodic).toBe(true);
        expect(reports[0].part).toBe(PlayedPart.Song);
        for (let i = 1; i < reports.length; i++) {
            const gap = reports[i].frames - reports[i - 1].frames;
            expect(reports[i].periodic).toBe(true);
            expect(gap).toBeGreaterThanOrEqual(RendererReportRig.intervalFrames);
            expect(gap).toBeLessThan(RendererReportRig.intervalFrames + 128);
        }
        for (const r of reports) {
            // 1 tick = 1 frame at speed 1: the song sample of the last played frame is the frame count
            expect(r.sample).toBe(r.frames);
            expect(r.generation).toBe(1);
        }
    });

    it('reports when the output reaches a block with a selected event', () => {
        // note-ons every 1000 frames; the filter selects note-ons only
        const events: Array<MidiEvent> = [];
        for (let i = 1; i < 20; i++) {
            const at: number = i * 1000;
            events.push({ ticks: at, type: 'noteOn', channel: 0, key: 64, velocity: 90 });
        }
        const rig = new RendererReportRig(441000, false, events);
        const mask = new Int32Array(MidiEventTypeCodes.Count);
        mask[MidiEventTypeCode.NoteOn] = 1;
        rig.handler.handleMessage({ cmd: 'alphasynth.setMidiEventsFilter', mask: mask });
        rig.output.clear();
        rig.transport(TransportAction.Play, 0);
        rig.consume(19 * 1000 + 512);
        const eventReports = rig.output.reports.filter((r: RendererReport) => !r.periodic);
        // each note-on at tick n·1000 is dispatched with the block ending at frame
        // 128·(floor(n·1000/128) + 1); the report goes out when the output has played up to that frame
        const expectedFrames: Array<number> = [];
        for (let n = 1; n < 20; n++) {
            expectedFrames.push((Math.floor((n * 1000) / 128) + 1) * 128);
        }
        const periodicFrames = rig.output.reports
            .filter((r: RendererReport) => r.periodic)
            .map((r: RendererReport) => r.frames);
        const expectedEventOnly = expectedFrames.filter((f: number) => periodicFrames.indexOf(f) < 0);
        expect(eventReports.map((r: RendererReport) => r.frames)).toEqual(expectedEventOnly);
        expect(rig.output.count('alphasynth.midiEventsPlayed')).toBe(0);
    });

    it('stamps the song sample of the seek target plus the played frames times the speed', () => {
        const rig = new RendererReportRig(441000, false, []);
        rig.handler.handleMessage({ cmd: 'alphasynth.setPlaybackSpeed', speed: 1.5 });
        rig.transport(TransportAction.Seek, 10000);
        rig.output.clear();
        rig.transport(TransportAction.Play, 0);
        rig.consume(8192);
        expect(rig.output.reports.length).toBeGreaterThan(2);
        for (const r of rig.output.reports) {
            expect(r.sample).toBeCloseTo(10000 + r.frames * 1.5, 6);
            expect(r.generation).toBe(2);
        }
    });

    it('counts loop seams with the end of the pass and continues at the loop start', () => {
        const rig = new RendererReportRig(441000, false, []);
        rig.handler.handleMessage({ cmd: 'alphasynth.setPlaybackRange', startTick: 0, endTick: 20000 });
        rig.handler.handleMessage({ cmd: 'alphasynth.setLoopEnabled', enabled: true });
        rig.output.clear();
        rig.transport(TransportAction.Play, 0);
        rig.consume(30720);
        // the pass ends at the first block boundary at or after tick 20000; the render loop finds
        // the end at the start of the next block, renders that block without advancing, fades it
        // out and starts the next pass after it
        const passEnd = Math.ceil(20000 / 64) * 64;
        const seamFrame = passEnd + 64;
        const seamReports = rig.output.reports.filter((r: RendererReport) => r.seams > 0);
        expect(seamReports.length).toBeGreaterThan(0);
        const first = seamReports[0];
        expect(first.seams).toBe(1);
        expect(first.seamEndSample).toBe(passEnd);
        expect(first.frames).toBe(seamFrame);
        for (const r of seamReports) {
            if (r.seams === 1) {
                expect(r.sample).toBe(r.frames - seamFrame);
            }
        }
        const before = rig.output.reports.filter((r: RendererReport) => r.seams === 0);
        expect(before[before.length - 1].frames).toBeLessThan(seamFrame);
        expect(rig.output.count('alphasynth.finished')).toBe(0);
        expect(rig.output.count('alphasynth.positionUpdate')).toBe(0);
    });

    it('reports count-in samples until the song start is played, and the count-in as rendered', () => {
        const rig = new RendererReportRig(441000, false, []);
        rig.handler.handleMessage({ cmd: 'alphasynth.setCountIn', volume: 1 });
        // the downbeat of bar 2: a count-in of one 4/4 bar of 44100-frame beats
        rig.transport(TransportAction.Seek, 176400);
        rig.output.clear();
        rig.transport(TransportAction.PlayWithCountIn, 0);
        rig.consume(4 * 44100 + 4096);
        // the song starts after the block in which the count-in ended
        const countInFrames = Math.ceil((4 * 44100) / 64) * 64;
        const countIn = rig.reportsOf(PlayedPart.CountIn);
        const song = rig.reportsOf(PlayedPart.Song);
        expect(countIn.length).toBeGreaterThan(0);
        expect(countIn[0].frames).toBe(128);
        for (const r of countIn) {
            expect(r.sample).toBe(r.frames);
            expect(r.frames).toBeLessThan(countInFrames);
        }
        expect(song.length).toBeGreaterThan(0);
        // reports come every 128 consumed frames
        expect(song[0].frames).toBe(Math.ceil(countInFrames / 128) * 128);
        expect(song[0].periodic).toBe(true);
        for (const r of song) {
            expect(r.sample).toBe(176400 + r.frames - countInFrames);
        }
        const rendered = rig.output.messages.filter(
            (m: AlphaSynthWorkerMessage) => m.cmd === 'alphasynth.countInRendered'
        );
        expect(rendered.length).toBe(1);
        const msg = rendered[0];
        expect(msg.cmd === 'alphasynth.countInRendered' ? msg.generation : -1).toBe(2);
        expect(rig.output.count('alphasynth.countInFinished')).toBe(0);
    });

    it('plays a count-in only when the command asks for one', () => {
        const rig = new RendererReportRig(441000, false, []);
        rig.handler.handleMessage({ cmd: 'alphasynth.setCountIn', volume: 1 });
        rig.output.clear();
        rig.transport(TransportAction.Play, 0);
        rig.consume(4096);
        expect(rig.reportsOf(PlayedPart.CountIn).length).toBe(0);
        expect(rig.output.reports[0].part).toBe(PlayedPart.Song);
        expect(rig.output.reports[0].sample).toBe(128);
    });

    it('reports the position a pause fade settled at, in the pause generation', () => {
        const rig = new RendererReportRig(441000, true, []);
        rig.transport(TransportAction.Play, 0);
        rig.consume(8192);
        rig.output.clear();
        rig.transport(TransportAction.Pause, 0);
        rig.consume(8192);
        const settled = rig.reportsOf(PlayedPart.Settled);
        expect(settled.length).toBe(1);
        expect(settled[0].generation).toBe(2);
        // the consumer plays the 80 ms fade (3528 frames) of the buffered audio after the pause
        expect(settled[0].sample).toBe(8192 + 3528);
        expect(rig.reportsOf(PlayedPart.Song).length).toBe(0);
        expect(rig.output.count('alphasynth.positionUpdate')).toBe(0);
    });

    it('reports the end after the drain once, then stops at the range start on its own', () => {
        const rig = new RendererReportRig(20000, false, []);
        rig.output.clear();
        rig.transport(TransportAction.Play, 0);
        rig.consume(30720);
        const end = rig.reportsOf(PlayedPart.End);
        expect(end.length).toBe(1);
        expect(end[0].sample).toBe(20000);
        expect(end[0].generation).toBe(1);
        expect(rig.output.reports[rig.output.reports.length - 1].part).toBe(PlayedPart.End);
        expect(rig.output.count('alphasynth.finished')).toBe(0);
        expect(rig.output.count('alphasynth.positionUpdate')).toBe(0);
        const states = rig.output.messages.filter((m: AlphaSynthWorkerMessage) => m.cmd === 'alphasynth.stateChanged');
        const lastState = states[states.length - 1];
        expect(lastState.cmd === 'alphasynth.stateChanged' && lastState.stopped).toBe(true);
    });

    it('starts again on a seek after it stopped on its own while the last command was a play', () => {
        const rig = new RendererReportRig(20000, false, []);
        rig.transport(TransportAction.Play, 0);
        rig.consume(30720);
        expect(rig.reportsOf(PlayedPart.End).length).toBe(1);
        rig.output.clear();
        rig.transport(TransportAction.Seek, 5000);
        rig.consume(1024);
        expect(rig.output.reports.length).toBeGreaterThan(0);
        expect(rig.output.reports[0].generation).toBe(2);
        expect(rig.output.reports[0].sample).toBe(5128);
    });

    it('sends no positions, events, finishes, ranges, song loads or count-in ends', () => {
        const events: Array<MidiEvent> = [{ ticks: 3000, type: 'noteOn', channel: 0, key: 64, velocity: 90 }];
        const rig = new RendererReportRig(30000, false, events);
        const mask = new Int32Array(MidiEventTypeCodes.Count);
        mask[MidiEventTypeCode.NoteOn] = 1;
        rig.handler.handleMessage({ cmd: 'alphasynth.setMidiEventsFilter', mask: mask });
        rig.handler.handleMessage({ cmd: 'alphasynth.setCountIn', volume: 1 });
        rig.handler.handleMessage({ cmd: 'alphasynth.setPlaybackRange', startTick: 0, endTick: 20000 });
        rig.handler.handleMessage({ cmd: 'alphasynth.setLoopEnabled', enabled: true });
        rig.transport(TransportAction.PlayWithCountIn, 0);
        rig.consume(4 * 44100 + 45056);
        rig.handler.handleMessage({ cmd: 'alphasynth.setLoopEnabled', enabled: false });
        rig.consume(45056);
        rig.handler.handleMessage({
            cmd: 'alphasynth.loadMidi',
            events: events,
            tempoMap: [{ ticks: 0, microsecondsPerBeat: 1_000_000 }],
            timeSigMap: [{ ticks: 0, numerator: 4, denominatorPow: 2 }],
            ticksPerBeat: 44100,
            durationTicks: 30000
        });
        rig.output.drain();
        expect(rig.output.reports.length).toBeGreaterThan(0);
        expect(rig.output.count('alphasynth.positionUpdate')).toBe(0);
        expect(rig.output.count('alphasynth.midiEventsPlayed')).toBe(0);
        expect(rig.output.count('alphasynth.finished')).toBe(0);
        expect(rig.output.count('alphasynth.playbackRangeChanged')).toBe(0);
        expect(rig.output.count('alphasynth.midiLoaded')).toBe(0);
        expect(rig.output.count('alphasynth.countInFinished')).toBe(0);
    });

    it('ignores transport commands while following a media line', () => {
        const rig = new RendererReportRig(441000, false, []);
        rig.handler.handleMessage({
            cmd: 'alphasynth.mediaLine',
            line: { lineId: 1, mediaTimeMs: 0, observedAtMs: 0, rate: 1, moving: false, playing: false }
        });
        rig.output.clear();
        rig.transport(TransportAction.Play, 0);
        rig.consume(8192);
        expect(rig.output.reports.length).toBe(0);
        expect(rig.output.count('alphasynth.stateChanged')).toBe(0);
    });
});

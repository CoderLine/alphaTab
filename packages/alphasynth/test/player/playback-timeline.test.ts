import { BankSelectMode } from '@coderline/alphasynth/core/core/SynthTypes';
import type { BackingTrackSyncPoint } from '@coderline/alphasynth/player/BackingTrackSyncPoint';
import type { ISynthClock } from '@coderline/alphasynth/player/ISynthClock';
import type { MediaLine } from '@coderline/alphasynth/player/MediaClock';
import { MidiEventTypeCode, MidiEventTypeCodes } from '@coderline/alphasynth/player/MidiEventTypeCode';
import type { MidiEvent } from '@coderline/alphasynth/player/MidiTypes';
import { PlaybackTimeline, type PlaybackTimelineOutput } from '@coderline/alphasynth/player/PlaybackTimeline';
import type { AlphaSynthWorkerMessage } from '@coderline/alphasynth/player/SynthWorkerProtocol';
import { TestData } from 'test/test-helpers/TestData';
import { describe, expect, it } from 'vitest';

/**
 * A position the timeline reported, with the clock time of the report.
 *
 * @record
 * @internal
 */
interface TimelineTestPosition {
    moment: number;
    time: number;
    tick: number;
    isSeek: boolean;
    originalTempo: number;
    modifiedTempo: number;
    endTime: number;
}

/**
 * The host of a timeline under test: records the replies, keeps a clock that moves only when the
 * test advances it, and runs the requested ticks due on the way.
 *
 * @internal
 */
class TimelineTestOutput implements PlaybackTimelineOutput, ISynthClock {
    public readonly messages: Array<AlphaSynthWorkerMessage> = [];
    public readonly positions: Array<TimelineTestPosition> = [];
    /** The media lines published, with the clock time of each in {@link lineMoments}. */
    public readonly lines: Array<MediaLine> = [];
    public readonly lineMoments: Array<number> = [];
    public timeline: PlaybackTimeline | null = null;
    public moment: number = 0;
    /** Microtasks and timeouts the timeline scheduled. */
    public scheduled: number = 0;
    public ticking: boolean = false;
    private _interval: number = 0;
    private _nextTick: number = 0;

    public get clock(): ISynthClock | null {
        return this;
    }

    public now(): number {
        return this.moment;
    }

    public sendToMain(msg: AlphaSynthWorkerMessage): void {
        this.messages.push(msg);
        if (msg.cmd === 'alphasynth.positionUpdate') {
            this.positions.push({
                moment: this.moment,
                time: msg.currentTime,
                tick: msg.currentTick,
                isSeek: msg.isSeek,
                originalTempo: msg.originalTempo,
                modifiedTempo: msg.modifiedTempo,
                endTime: msg.endTime
            });
        }
    }

    public scheduleMicrotask(_callback: () => void): void {
        this.scheduled++;
    }

    public scheduleTimeout(_callback: () => void): void {
        this.scheduled++;
    }

    public startTicking(intervalMs: number): void {
        this.ticking = true;
        this._interval = intervalMs;
        this._nextTick = this.moment + intervalMs;
    }

    public stopTicking(): void {
        this.ticking = false;
    }

    public publishMediaLine(line: MediaLine): void {
        this.lines.push(line);
        this.lineMoments.push(this.moment);
    }

    public sendToRenderer(_msg: AlphaSynthWorkerMessage): void {}

    public get lastLine(): MediaLine {
        return this.lines[this.lines.length - 1];
    }

    public count(cmd: string): number {
        return this.messages.filter((m: AlphaSynthWorkerMessage) => m.cmd === cmd).length;
    }

    /** Moves the clock forward; ticks due before the new time run at their due time. */
    public advance(ms: number): void {
        const target = this.moment + ms;
        while (this.ticking && this._nextTick < target) {
            this.moment = this._nextTick;
            this._nextTick += this._interval;
            this.timeline!.tick();
        }
        this.moment = target;
    }

    /** The commands sent from index `from` on. */
    public commandsFrom(from: number): Array<string> {
        return this.messages.slice(from).map((m: AlphaSynthWorkerMessage) => m.cmd);
    }

    /** The ticks of the note-ons reported in `midiEventsPlayed`. */
    public playedNoteTicks(): Array<number> {
        const ticks: Array<number> = [];
        for (const m of this.messages) {
            if (m.cmd === 'alphasynth.midiEventsPlayed') {
                for (const ev of m.events) {
                    if (ev.type === 'noteOn') {
                        ticks.push(ev.ticks);
                    }
                }
            }
        }
        return ticks;
    }
}

/**
 * A timeline on a song of quarter notes at 120 BPM (960 ticks per beat, 1920 ticks and two beats
 * per second), driven like a media player drives it.
 *
 * @internal
 */
class TimelineTestRig {
    public readonly timeline: PlaybackTimeline = new PlaybackTimeline();
    public readonly output: TimelineTestOutput = new TimelineTestOutput();
    public media: number = 0;

    public constructor(beats: number) {
        this.output.timeline = this.timeline;
        this.timeline.init(44100, this.output);
        const events: Array<MidiEvent> = [];
        for (let b = 0; b < beats; b++) {
            const tick: number = b * 960;
            events.push({ ticks: tick, type: 'noteOn', channel: 0, key: 60, velocity: 100 });
            events.push({ ticks: tick + 480, type: 'noteOff', channel: 0, key: 60 });
        }
        this.send({
            cmd: 'alphasynth.loadMidi',
            events: events,
            tempoMap: [{ ticks: 0, microsecondsPerBeat: 500000 }],
            timeSigMap: [{ ticks: 0, numerator: 4, denominatorPow: 2 }],
            ticksPerBeat: 960,
            durationTicks: beats * 960
        });
    }

    public send(msg: AlphaSynthWorkerMessage): void {
        this.timeline.handleMessage(msg);
    }

    public filterNoteOns(): void {
        const mask = new Int32Array(MidiEventTypeCode.NoteOn + 1);
        mask[MidiEventTypeCodes.fromTag('noteOn')] = 1;
        this.send({ cmd: 'alphasynth.setMidiEventsFilter', mask: mask });
    }

    /** Advances the clock `wallMs` and lets the media report `mediaMs` more. */
    public step(wallMs: number, mediaMs: number): void {
        this.output.advance(wallMs);
        this.media += mediaMs;
        this.send({ cmd: 'alphasynth.externalTimeUpdate', timeMs: this.media });
    }

    public get lastPosition(): TimelineTestPosition {
        return this.output.positions[this.output.positions.length - 1];
    }
}

/**
 * @internal
 */
class TimelineTestHelpers {
    public static syncPoint(
        syncTime: number,
        synthTime: number,
        synthTick: number,
        syncBpm: number
    ): BackingTrackSyncPoint {
        return {
            synthTick: synthTick,
            synthTime: synthTime,
            synthBpm: 120,
            syncTime: syncTime,
            syncBpm: syncBpm,
            masterBarIndex: 0,
            masterBarOccurence: 0
        };
    }

    /** The note-on ticks of the beats in `[fromMs, toMs)` of song time. */
    public static beatTicks(fromMs: number, toMs: number): Array<number> {
        const ticks: Array<number> = [];
        for (let ms = Math.ceil(fromMs / 500) * 500; ms < toMs; ms += 500) {
            ticks.push((ms * 1920) / 1000);
        }
        return ticks;
    }
}

describe('PlaybackTimelineTests', () => {
    it('reports-ready-and-the-loaded-song', () => {
        const rig = new TimelineTestRig(16);
        const loaded = rig.output.messages.filter((m: AlphaSynthWorkerMessage) => m.cmd === 'alphasynth.midiLoaded');
        expect(rig.output.messages[0].cmd).toBe('alphasynth.ready');
        expect(loaded.length).toBe(1);
        const m = loaded[0];
        if (m.cmd === 'alphasynth.midiLoaded') {
            expect(m.endTick).toBe(15360);
            expect(m.endTime).toBeCloseTo(8000, 6);
            expect(m.originalTempo).toBeCloseTo(120, 6);
        }
    });

    it('on-time-updates-place-the-position-at-the-media-time', () => {
        const rig = new TimelineTestRig(16);
        rig.send({ cmd: 'alphasynth.play' });
        for (let i = 0; i < 20; i++) {
            rig.step(250, 250);
            expect(rig.lastPosition.time).toBe(rig.media);
            expect(rig.lastPosition.tick).toBe((rig.media * 1920) / 1000);
            expect(rig.lastPosition.moment).toBe(rig.output.moment);
        }
        // between the updates the position moved every 50 ms, never as a seek
        const positions = rig.output.positions.slice(1);
        for (let i = 1; i < positions.length; i++) {
            expect(positions[i].moment - positions[i - 1].moment).toBeLessThanOrEqual(50);
            expect(positions[i].time).toBeGreaterThan(positions[i - 1].time);
            expect(positions[i].isSeek).toBe(false);
        }
    });

    it('positions-never-move-back-after-an-unannounced-stall', () => {
        const rig = new TimelineTestRig(32);
        rig.send({ cmd: 'alphasynth.play' });
        for (let i = 0; i < 40; i++) {
            rig.step(50, 50);
        }
        // the media stands still for 400 ms without telling, polled every 50 ms
        const stalledAt = rig.media;
        for (let i = 0; i < 8; i++) {
            rig.step(50, 0);
        }
        // the position ran on for at most the horizon (250 ms), then waited
        const lead = rig.lastPosition.time - stalledAt;
        expect(lead).toBeGreaterThan(0);
        expect(lead).toBeLessThanOrEqual(250);
        // the media plays on: the position waits until it has caught up, then follows exactly
        for (let i = 0; i < 20; i++) {
            rig.step(50, 50);
        }
        expect(rig.lastPosition.time).toBe(rig.media);
        const positions = rig.output.positions.slice(1);
        for (let i = 1; i < positions.length; i++) {
            expect(positions[i].time).toBeGreaterThanOrEqual(positions[i - 1].time);
            expect(positions[i].isSeek).toBe(false);
        }
    });

    it('sync-points-map-the-media-time-with-the-segment-tempo', () => {
        const rig = new TimelineTestRig(16);
        // the media plays the first 8 s of the song in 4 s: 240 BPM of media for 120 BPM of song
        rig.send({ cmd: 'alphasynth.setBackingTrackDuration', durationMs: 4000 });
        rig.send({
            cmd: 'alphasynth.updateSyncPoints',
            syncPoints: [
                TimelineTestHelpers.syncPoint(0, 0, 0, 240),
                TimelineTestHelpers.syncPoint(4000, 8000, 15360, 240)
            ]
        });
        rig.send({ cmd: 'alphasynth.play' });
        rig.step(250, 250);
        rig.step(250, 250);
        const p = rig.lastPosition;
        expect(p.time).toBeCloseTo(1000, 6);
        expect(p.tick).toBe(1920);
        expect(p.originalTempo).toBeCloseTo(120, 6);
        expect(p.modifiedTempo).toBeCloseTo(240, 6);
    });

    /** The media plays the first 8 s of the song in 4 s. */
    function sendDoubleSpeedSyncPoints(rig: TimelineTestRig): void {
        rig.send({ cmd: 'alphasynth.setBackingTrackDuration', durationMs: 4000 });
        rig.send({
            cmd: 'alphasynth.updateSyncPoints',
            syncPoints: [
                TimelineTestHelpers.syncPoint(0, 0, 0, 240),
                TimelineTestHelpers.syncPoint(4000, 8000, 15360, 240)
            ]
        });
    }

    it('new-sync-points-while-playing-keep-the-media-time', () => {
        const rig = new TimelineTestRig(16);
        rig.send({ cmd: 'alphasynth.play' });
        rig.step(250, 1000);
        const before = rig.output.positions.length;
        const seeks = rig.output.count('alphasynth.externalSeek');
        sendDoubleSpeedSyncPoints(rig);
        // media 1000 ms is song 2000 ms on the new axis: the position jumps there, the media stays
        expect(rig.output.positions.length).toBe(before + 1);
        expect(rig.lastPosition.isSeek).toBe(true);
        expect(rig.lastPosition.time).toBeCloseTo(2000, 6);
        expect(rig.lastPosition.tick).toBe(3840);
        expect(rig.output.count('alphasynth.externalSeek')).toBe(seeks);
        expect(rig.timeline.positionSyncMs).toBeCloseTo(1000, 6);
        rig.step(250, 250);
        expect(rig.lastPosition.isSeek).toBe(false);
        expect(rig.lastPosition.tick).toBe(4800);
    });

    it('new-sync-points-while-paused-keep-the-tick', () => {
        const rig = new TimelineTestRig(16);
        rig.send({ cmd: 'alphasynth.play' });
        rig.step(250, 1000);
        rig.send({ cmd: 'alphasynth.pause' });
        const before = rig.output.positions.length;
        sendDoubleSpeedSyncPoints(rig);
        // tick 1920 (song 1000 ms) stays and lies at media 500 ms on the new axis
        expect(rig.output.positions.length).toBe(before + 1);
        expect(rig.lastPosition.isSeek).toBe(true);
        expect(rig.lastPosition.tick).toBe(1920);
        expect(rig.lastPosition.time).toBeCloseTo(1000, 6);
        const last = rig.output.messages.filter((m: AlphaSynthWorkerMessage) => m.cmd === 'alphasynth.externalSeek');
        const seek = last[last.length - 1];
        if (seek.cmd === 'alphasynth.externalSeek') {
            expect(seek.timeMs).toBeCloseTo(500, 6);
        }
        expect(rig.timeline.positionSyncMs).toBeCloseTo(500, 6);
    });

    it('playback-speed-scales-the-reported-times', () => {
        const rig = new TimelineTestRig(16);
        rig.send({ cmd: 'alphasynth.play' });
        rig.step(100, 1000);
        rig.send({ cmd: 'alphasynth.setPlaybackSpeed', speed: 2 });
        // reported anew at once: song time divided by the speed
        expect(rig.lastPosition.isSeek).toBe(true);
        expect(rig.lastPosition.time).toBeCloseTo(500, 6);
        expect(rig.lastPosition.endTime).toBeCloseTo(4000, 6);
        expect(rig.lastPosition.modifiedTempo).toBeCloseTo(240, 6);
        // the media plays at twice the rate
        rig.step(100, 200);
        expect(rig.lastPosition.isSeek).toBe(false);
        expect(rig.lastPosition.time).toBeCloseTo(600, 6);
        expect(rig.lastPosition.tick).toBe((1200 * 1920) / 1000);
    });

    it('a-loop-restarts-at-the-range-start-and-seeks-the-media', () => {
        const rig = new TimelineTestRig(16);
        rig.send({ cmd: 'alphasynth.setLoopEnabled', enabled: true });
        rig.send({ cmd: 'alphasynth.setPlaybackRange', startTick: 1920, endTick: 3840 });
        rig.media = 1000;
        rig.send({ cmd: 'alphasynth.play' });
        const from = rig.output.messages.length;
        while (
            rig.output.messages.filter((m: AlphaSynthWorkerMessage) => m.cmd === 'alphasynth.finished').length === 0
        ) {
            rig.step(300, 300);
        }
        // the range ends 1000 ms after play, before the update at 1200 ms
        const finishedAt = rig.output.positions.filter((p: TimelineTestPosition) => p.tick >= 3840)[0].moment;
        expect(finishedAt).toBe(1000);
        const commands = rig.output.commandsFrom(from);
        const end = commands.indexOf('alphasynth.finished');
        expect(commands.slice(end - 1, end + 3)).toEqual([
            'alphasynth.positionUpdate',
            'alphasynth.finished',
            'alphasynth.positionUpdate',
            'alphasynth.externalSeek'
        ]);
        const seek = rig.output.messages[from + end + 2];
        if (seek.cmd === 'alphasynth.externalSeek') {
            expect(seek.timeMs).toBeCloseTo(1000, 6);
        }
        expect(rig.lastPosition.isSeek).toBe(true);
        expect(rig.lastPosition.tick).toBe(1920);
        expect(rig.timeline.isPlaying).toBe(true);
    });

    it('a-stop-rewinds-to-the-range-start', () => {
        const rig = new TimelineTestRig(16);
        rig.send({ cmd: 'alphasynth.setPlaybackRange', startTick: 1920, endTick: 7680 });
        rig.media = 1000;
        rig.send({ cmd: 'alphasynth.play' });
        rig.step(250, 250);
        rig.step(250, 250);
        const from = rig.output.messages.length;
        rig.send({ cmd: 'alphasynth.stop' });
        expect(rig.output.commandsFrom(from)).toEqual([
            'alphasynth.positionUpdate',
            'alphasynth.stateChanged',
            'alphasynth.externalSeek'
        ]);
        const state = rig.output.messages[from + 1];
        if (state.cmd === 'alphasynth.stateChanged') {
            expect(state.isPlaying).toBe(false);
            expect(state.stopped).toBe(true);
        }
        expect(rig.lastPosition.tick).toBe(1920);
        expect(rig.lastPosition.isSeek).toBe(true);
        expect(rig.output.ticking).toBe(false);
    });

    it('the-song-end-finishes-and-stops', () => {
        const rig = new TimelineTestRig(4);
        rig.send({ cmd: 'alphasynth.play' });
        const from = rig.output.messages.length;
        for (let i = 0; i < 10 && rig.timeline.isPlaying; i++) {
            rig.step(300, 300);
        }
        const commands = rig.output.commandsFrom(from);
        const end = commands.indexOf('alphasynth.finished');
        expect(end).toBeGreaterThan(0);
        expect(commands.slice(end, end + 4)).toEqual([
            'alphasynth.finished',
            'alphasynth.positionUpdate',
            'alphasynth.stateChanged',
            'alphasynth.externalSeek'
        ]);
        // 4 beats end at 2000 ms
        expect(rig.output.positions.filter((p: TimelineTestPosition) => p.tick >= 3840)[0].moment).toBe(2000);
        expect(rig.timeline.isPlaying).toBe(false);
        const rewind = rig.output.messages[from + end + 1];
        if (rewind.cmd === 'alphasynth.positionUpdate') {
            expect(rewind.currentTick).toBe(0);
            expect(rewind.isSeek).toBe(true);
        }
        const state = rig.output.messages[from + end + 2];
        if (state.cmd === 'alphasynth.stateChanged') {
            expect(state.isPlaying).toBe(false);
            expect(state.stopped).toBe(true);
        }
        const seek = rig.output.messages[from + end + 3];
        if (seek.cmd === 'alphasynth.externalSeek') {
            expect(seek.timeMs).toBe(0);
        }
    });

    it('played-events-pass-the-filter-in-order', () => {
        const rig = new TimelineTestRig(16);
        rig.filterNoteOns();
        rig.send({ cmd: 'alphasynth.play' });
        for (let i = 0; i < 8; i++) {
            rig.step(250, 250);
        }
        expect(rig.output.playedNoteTicks()).toEqual(TimelineTestHelpers.beatTicks(0, 2000));
        const noteOffs = rig.output.messages.filter(
            (m: AlphaSynthWorkerMessage) =>
                m.cmd === 'alphasynth.midiEventsPlayed' && m.events.some((e: MidiEvent) => e.type !== 'noteOn')
        );
        expect(noteOffs.length).toBe(0);

        rig.send({ cmd: 'alphasynth.setMidiEventsFilter', mask: new Int32Array(0) });
        const before = rig.output.playedNoteTicks().length;
        for (let i = 0; i < 4; i++) {
            rig.step(250, 250);
        }
        expect(rig.output.playedNoteTicks().length).toBe(before);
    });

    it('a-paused-timeline-places-each-media-time-without-events', () => {
        const rig = new TimelineTestRig(16);
        rig.filterNoteOns();
        rig.send({ cmd: 'alphasynth.play' });
        rig.step(250, 250);
        rig.send({ cmd: 'alphasynth.pause' });
        const notes = rig.output.playedNoteTicks().length;
        rig.output.advance(500);
        expect(rig.output.ticking).toBe(false);
        rig.media = 3000;
        rig.step(50, 0);
        expect(rig.lastPosition.time).toBe(3000);
        expect(rig.lastPosition.isSeek).toBe(true);
        rig.step(50, 100);
        expect(rig.lastPosition.time).toBe(3100);
        expect(rig.lastPosition.isSeek).toBe(false);
        expect(rig.output.playedNoteTicks().length).toBe(notes);
    });

    it('sound-fonts-are-validated-and-kept-without-a-synthesizer', () => {
        const rig = new TimelineTestRig(16);
        // a band-like song: 14 programs and 10 drum keys
        const events: Array<MidiEvent> = [];
        const programs = [0, 4, 25, 27, 29, 30, 33, 48, 52, 56, 61, 65, 73, 81];
        for (let i = 0; i < programs.length; i++) {
            const channel = i >= 9 ? i + 1 : i;
            events.push({ ticks: 0, type: 'programChange', channel: channel, program: programs[i] });
            for (let k = 40; k < 76; k += 3) {
                const key: number = k;
                events.push({ ticks: key * 10, type: 'noteOn', channel: channel, key: key, velocity: 100 });
            }
        }
        for (const key of [35, 36, 38, 40, 42, 44, 46, 49, 51, 57]) {
            events.push({ ticks: 100, type: 'noteOn', channel: 9, key: key, velocity: 100 });
        }
        events.sort((a: MidiEvent, b: MidiEvent) => a.ticks - b.ticks);
        rig.send({
            cmd: 'alphasynth.loadMidi',
            events: events,
            tempoMap: [{ ticks: 0, microsecondsPerBeat: 500000 }],
            timeSigMap: [{ ticks: 0, numerator: 4, denominatorPow: 2 }],
            ticksPerBeat: 960,
            durationTicks: 3840
        });
        const from = rig.output.messages.length;
        rig.send({ cmd: 'alphasynth.loadBank', buffer: TestData.loadArrayBuffer('test-data/core/FluidR3Mono_GM.sf3') });
        rig.send({ cmd: 'alphasynth.loadBank', buffer: TestData.loadArrayBuffer('test-data/core/sonivox.sf2') });
        rig.send({ cmd: 'alphasynth.loadBank', buffer: new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]).buffer });

        expect(rig.output.commandsFrom(from)).toEqual([
            'alphasynth.bankInfo',
            'alphasynth.bankLoaded',
            'alphasynth.bankInfo',
            'alphasynth.bankLoaded',
            'alphasynth.soundFontLoadFailed'
        ]);
        const names: Array<string> = [];
        const ids: Array<number> = [];
        for (const m of rig.output.messages) {
            if (m.cmd === 'alphasynth.bankInfo') {
                names.push(m.name);
                ids.push(m.bankId);
            }
        }
        // the INAM chunks of the files
        expect(names).toEqual(['FluidR3Mono_GM2-312.SF2', 'SONiVOX EAS GM Wavetable']);
        expect(ids[0]).not.toBe(ids[1]);
        expect(rig.timeline.loadedBankBuffers.length).toBe(2);
        expect(rig.timeline.loadedBankBuffers[0].byteLength).toBe(14563174);
        // nothing is decoded: no work was scheduled
        expect(rig.output.scheduled).toBe(0);

        rig.send({ cmd: 'alphasynth.removeBank', bankId: ids[0] });
        expect(rig.output.messages[rig.output.messages.length - 1].cmd).toBe('alphasynth.bankRemoved');
        expect(rig.timeline.loadedBankBuffers.length).toBe(1);
        expect(rig.timeline.loadedBankBuffers[0].byteLength).toBe(1351896);
    });

    it('audio-exports-are-refused', () => {
        const rig = new TimelineTestRig(4);
        const from = rig.output.messages.length;
        rig.send({
            cmd: 'alphasynth.exporter.create',
            exporterId: 7,
            options: {
                sampleRate: 44100,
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
                reverbType: 0,
                chorusType: 0,
                masterTuning: 0,
                bankSelectMode: BankSelectMode.Gs,
                syncPoints: []
            },
            inheritBanks: true,
            events: [],
            tempoMap: [{ ticks: 0, microsecondsPerBeat: 500000 }],
            timeSigMap: [],
            ticksPerBeat: 960,
            durationTicks: 960
        });
        rig.send({ cmd: 'alphasynth.exporter.render', exporterId: 7, milliseconds: 500 });
        expect(rig.output.commandsFrom(from)).toEqual(['alphasynth.exporter.error', 'alphasynth.exporter.error']);
    });

    it('a-media-jumping-ahead-is-one-seek-without-the-skipped-events', () => {
        const rig = new TimelineTestRig(16);
        rig.filterNoteOns();
        rig.send({ cmd: 'alphasynth.play' });
        for (let i = 0; i < 8; i++) {
            rig.step(50, 50);
        }
        const from = rig.output.messages.length;
        rig.step(50, 3050);
        expect(rig.lastPosition.isSeek).toBe(true);
        expect(rig.lastPosition.time).toBeCloseTo(3450, 6);
        expect(rig.lastPosition.tick).toBe(6624);
        // the media jumped by itself: it is not asked to seek
        expect(rig.output.commandsFrom(from).indexOf('alphasynth.externalSeek')).toBe(-1);
        for (let i = 0; i < 10; i++) {
            rig.step(50, 50);
        }
        // the beats between 500 and 3000 ms are skipped, the one at 3500 ms is reported
        expect(rig.output.playedNoteTicks()).toEqual([0, 6720]);
    });

    it('the-backing-track-duration-bounds-the-last-sync-segment', () => {
        const rig = new TimelineTestRig(16);
        rig.send({ cmd: 'alphasynth.setBackingTrackDuration', durationMs: 10000 });
        rig.send({
            cmd: 'alphasynth.updateSyncPoints',
            syncPoints: [
                TimelineTestHelpers.syncPoint(0, 0, 0, 120),
                TimelineTestHelpers.syncPoint(2000, 2000, 3840, 90)
            ]
        });
        rig.send({ cmd: 'alphasynth.play' });
        for (let i = 0; i < 24; i++) {
            rig.step(250, 250);
        }
        // media 2000..10000 maps to song 2000..8000: media 6000 is song 5000 ms
        const p = rig.lastPosition;
        expect(p.time).toBeCloseTo(5000, 6);
        expect(p.tick).toBe(9600);
        expect(p.originalTempo).toBeCloseTo(120, 6);
        expect(p.modifiedTempo).toBeCloseTo(90, 6);
    });

    it('the-sync-point-segment-tempo-follows-the-position-and-the-speed', () => {
        const rig = new TimelineTestRig(16);
        rig.send({ cmd: 'alphasynth.setBackingTrackDuration', durationMs: 10000 });
        rig.send({
            cmd: 'alphasynth.updateSyncPoints',
            syncPoints: [
                TimelineTestHelpers.syncPoint(0, 0, 0, 240),
                TimelineTestHelpers.syncPoint(2000, 4000, 7680, 60)
            ]
        });
        rig.send({ cmd: 'alphasynth.play' });
        for (let i = 0; i < 4; i++) {
            rig.step(250, 250);
        }
        expect(rig.lastPosition.time).toBeCloseTo(2000, 6);
        expect(rig.lastPosition.tick).toBe(3840);
        expect(rig.lastPosition.originalTempo).toBeCloseTo(120, 6);
        expect(rig.lastPosition.modifiedTempo).toBeCloseTo(240, 6);

        rig.send({ cmd: 'alphasynth.setPlaybackSpeed', speed: 3 });
        expect(rig.lastPosition.isSeek).toBe(true);
        expect(rig.lastPosition.time).toBeCloseTo(2000 / 3, 6);
        expect(rig.lastPosition.modifiedTempo).toBeCloseTo(720, 6);

        for (let i = 0; i < 4; i++) {
            rig.step(250, 750);
        }
        // media 4000 lies in the tail 2000..10000 -> song 4000..8000: song 5000 ms
        expect(rig.lastPosition.tick).toBe(9600);
        expect(rig.lastPosition.time).toBeCloseTo(5000 / 3, 6);
        expect(rig.lastPosition.originalTempo).toBeCloseTo(120, 6);
        expect(rig.lastPosition.modifiedTempo).toBeCloseTo(180, 6);
    });

    it('a-loop-without-a-range-restarts-at-the-song-start', () => {
        const rig = new TimelineTestRig(4);
        rig.send({ cmd: 'alphasynth.setLoopEnabled', enabled: true });
        rig.send({ cmd: 'alphasynth.play' });
        const from = rig.output.messages.length;
        while (rig.output.count('alphasynth.finished') === 0) {
            rig.step(50, 50);
        }
        expect(rig.output.moment).toBe(2000);
        const commands = rig.output.commandsFrom(from);
        const end = commands.indexOf('alphasynth.finished');
        expect(commands.slice(end - 1, end + 3)).toEqual([
            'alphasynth.positionUpdate',
            'alphasynth.finished',
            'alphasynth.positionUpdate',
            'alphasynth.externalSeek'
        ]);
        const seek = rig.output.messages[from + end + 2];
        if (seek.cmd === 'alphasynth.externalSeek') {
            expect(seek.timeMs).toBe(0);
        }
        expect(rig.lastPosition.tick).toBe(0);
        expect(rig.lastPosition.isSeek).toBe(true);
        expect(rig.timeline.isPlaying).toBe(true);

        // the media follows the seek and plays on
        rig.media = 0;
        rig.step(50, 50);
        expect(rig.lastPosition.isSeek).toBe(false);
        expect(rig.lastPosition.time).toBeCloseTo(50, 6);
        expect(rig.lastPosition.tick).toBe(96);
        expect(rig.output.count('alphasynth.finished')).toBe(1);
    });

    it('seeks-of-the-timeline-reach-the-media-in-sync-time', () => {
        const rig = new TimelineTestRig(16);
        rig.send({
            cmd: 'alphasynth.updateSyncPoints',
            syncPoints: [
                TimelineTestHelpers.syncPoint(500, 0, 0, 120),
                TimelineTestHelpers.syncPoint(4500, 8000, 15360, 240)
            ]
        });
        // the paused timeline keeps tick 0 and sends the media to its media time on the new axis
        // song 4000 ms (tick 7680) lies halfway between the sync points: media 2500 ms
        rig.send({ cmd: 'alphasynth.setPlaybackRange', startTick: 7680, endTick: 15360 });
        const seeks = rig.output.messages.filter((m: AlphaSynthWorkerMessage) => m.cmd === 'alphasynth.externalSeek');
        expect(seeks.length).toBe(2);
        if (seeks[0].cmd === 'alphasynth.externalSeek') {
            expect(seeks[0].timeMs).toBeCloseTo(500, 6);
        }
        if (seeks[1].cmd === 'alphasynth.externalSeek') {
            expect(seeks[1].timeMs).toBeCloseTo(2500, 6);
        }
        rig.media = 2500;
        rig.send({ cmd: 'alphasynth.play' });
        while (rig.output.count('alphasynth.finished') === 0) {
            rig.step(300, 300);
        }
        const all = rig.output.messages.filter((m: AlphaSynthWorkerMessage) => m.cmd === 'alphasynth.externalSeek');
        const rewind = all[2];
        if (rewind.cmd === 'alphasynth.externalSeek') {
            expect(rewind.timeMs).toBeCloseTo(2500, 6);
        }
        const stop = rig.output.positions.filter((p: TimelineTestPosition) => p.isSeek && p.tick === 7680);
        expect(stop.length).toBe(2);
    });

    it('a-paused-timeline-does-not-finish-past-the-end', () => {
        const rig = new TimelineTestRig(4);
        rig.send({ cmd: 'alphasynth.play' });
        rig.step(250, 250);
        rig.send({ cmd: 'alphasynth.pause' });
        const from = rig.output.messages.length;
        rig.media = 5000;
        rig.step(50, 0);
        const commands = rig.output.commandsFrom(from);
        expect(commands.indexOf('alphasynth.finished')).toBe(-1);
        expect(commands.indexOf('alphasynth.stateChanged')).toBe(-1);
        expect(rig.timeline.isPlaying).toBe(false);
        expect(rig.lastPosition.tick).toBe(3840);
    });

    it('positions-report-whole-ticks', () => {
        const rig = new TimelineTestRig(16);
        rig.send({ cmd: 'alphasynth.play' });
        rig.step(50, 50.3);
        // round(0.0503 s * 44100) = 2218 samples = 96.57 ticks at 22.96875 samples per tick
        expect(rig.lastPosition.tick).toBe(96);
        expect(rig.lastPosition.time).toBeCloseTo(50.3, 6);
    });

    it('the-media-line-follows-play-updates-seeks-speed-and-pause', () => {
        const rig = new TimelineTestRig(16);
        rig.send({ cmd: 'alphasynth.play' });
        const armed = rig.output.lastLine;
        expect(armed.playing).toBe(true);
        expect(armed.moving).toBe(false);
        expect(armed.mediaTimeMs).toBe(0);

        rig.step(50, 50);
        let line = rig.output.lastLine;
        expect(line.lineId).toBe(armed.lineId);
        expect(line.moving).toBe(true);
        expect(line.mediaTimeMs).toBeCloseTo(50, 6);
        expect(line.observedAtMs).toBe(50);
        expect(line.rate).toBeCloseTo(1, 6);
        for (let i = 0; i < 9; i++) {
            rig.step(50, 50);
        }
        line = rig.output.lastLine;
        expect(line.mediaTimeMs).toBeCloseTo(500, 6);
        expect(line.observedAtMs).toBe(500);
        expect(line.rate).toBeCloseTo(1, 6);

        // an update repeating the media time changes nothing
        const published = rig.output.lines.length;
        rig.step(10, 0);
        expect(rig.output.lines.length).toBe(published);

        // a seek of the user: a new line at the target that waits for the media
        rig.send({ cmd: 'alphasynth.seek', tick: 7680 });
        line = rig.output.lastLine;
        expect(line.lineId).toBeGreaterThan(armed.lineId);
        expect(line.mediaTimeMs).toBeCloseTo(4000, 6);
        expect(line.moving).toBe(false);
        expect(line.playing).toBe(true);
        const seekLine = line.lineId;
        rig.media = 4000;
        rig.step(50, 50);
        line = rig.output.lastLine;
        expect(line.lineId).toBe(seekLine);
        expect(line.moving).toBe(true);
        expect(line.mediaTimeMs).toBeCloseTo(4050, 6);

        rig.send({ cmd: 'alphasynth.setPlaybackSpeed', speed: 2 });
        line = rig.output.lastLine;
        expect(line.lineId).toBeGreaterThan(seekLine);
        expect(line.rate).toBeCloseTo(2, 6);

        rig.send({ cmd: 'alphasynth.pause' });
        expect(rig.output.lastLine.playing).toBe(false);
        expect(rig.output.lastLine.moving).toBe(false);
    });

    it('a-stalled-media-is-published-as-not-moving-within-a-tick-of-the-horizon', () => {
        const rig = new TimelineTestRig(16);
        rig.send({ cmd: 'alphasynth.play' });
        for (let i = 0; i < 10; i++) {
            rig.step(50, 50);
        }
        expect(rig.output.lastLine.moving).toBe(true);
        // the media stops reporting at 500 ms; the horizon is 250 ms, twice the 50 ms interval at least
        rig.output.advance(500);
        const line = rig.output.lastLine;
        expect(line.moving).toBe(false);
        expect(line.playing).toBe(true);
        const moment = rig.output.lineMoments[rig.output.lineMoments.length - 1];
        expect(moment).toBeGreaterThan(750);
        expect(moment).toBeLessThanOrEqual(800);
    });
});

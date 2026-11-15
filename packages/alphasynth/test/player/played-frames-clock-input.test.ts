import type { ISynthClock } from '@coderline/alphasynth/player/ISynthClock';
import type { MediaLine } from '@coderline/alphasynth/player/MediaClock';
import { MidiEventTypeCode, MidiEventTypeCodes } from '@coderline/alphasynth/player/MidiEventTypeCode';
import type { MidiEvent, MidiTempoEvent } from '@coderline/alphasynth/player/MidiTypes';
import { PlaybackTimeline, type PlaybackTimelineOutput } from '@coderline/alphasynth/player/PlaybackTimeline';
import { PlayedFramesClockInput } from '@coderline/alphasynth/player/PlayedFramesClockInput';
import { PlayedPart } from '@coderline/alphasynth/player/PlayedPart';
import type { AlphaSynthWorkerMessage } from '@coderline/alphasynth/player/SynthWorkerProtocol';
import { TransportAction } from '@coderline/alphasynth/player/TransportAction';
import { describe, expect, it } from 'vitest';

/**
 * A transport command the timeline sent to its renderer.
 *
 * @record
 * @internal
 */
interface FramesInputCommand {
    action: TransportAction;
    tick: number;
    generation: number;
}

/**
 * The host of a timeline moved by played-frame reports: records the replies to the player and the
 * commands to the renderer; it has no clock.
 *
 * @internal
 */
class FramesInputTestOutput implements PlaybackTimelineOutput {
    public readonly messages: Array<AlphaSynthWorkerMessage> = [];
    public readonly commands: Array<FramesInputCommand> = [];
    public readonly speeds: Array<number> = [];

    public get clock(): ISynthClock | null {
        return null;
    }

    public sendToMain(msg: AlphaSynthWorkerMessage): void {
        this.messages.push(msg);
    }

    public sendToRenderer(msg: AlphaSynthWorkerMessage): void {
        if (msg.cmd === 'alphasynth.transport') {
            this.commands.push({ action: msg.action, tick: msg.tick, generation: msg.generation });
        } else if (msg.cmd === 'alphasynth.setPlaybackSpeed') {
            this.speeds.push(msg.speed);
        }
    }

    public scheduleMicrotask(_callback: () => void): void {}

    public scheduleTimeout(_callback: () => void): void {}

    public startTicking(_intervalMs: number): void {}

    public stopTicking(): void {}

    public publishMediaLine(_line: MediaLine): void {}

    public clear(): void {
        this.messages.splice(0, this.messages.length);
    }

    /** The commands of the replies from index `from` on. */
    public commandsFrom(from: number): Array<string> {
        return this.messages.slice(from).map((m: AlphaSynthWorkerMessage) => m.cmd);
    }

    /** The ticks of the positions reported, with `S` appended for seeks. */
    public positions(): Array<string> {
        const result: Array<string> = [];
        for (const m of this.messages) {
            if (m.cmd === 'alphasynth.positionUpdate') {
                result.push(m.isSeek ? `${m.currentTick}S` : `${m.currentTick}`);
            }
        }
        return result;
    }

    public lastPosition(): AlphaSynthWorkerMessage | null {
        for (let i = this.messages.length - 1; i >= 0; i--) {
            if (this.messages[i].cmd === 'alphasynth.positionUpdate') {
                return this.messages[i];
            }
        }
        return null;
    }

    /** The ticks of the note-ons reported in `midiEventsPlayed`, in order. */
    public playedTicks(): Array<number> {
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

    /** The ticks of the metronome clicks reported in `midiEventsPlayed`, in order. */
    public clickTicks(): Array<number> {
        const ticks: Array<number> = [];
        for (const m of this.messages) {
            if (m.cmd === 'alphasynth.midiEventsPlayed') {
                for (const ev of m.events) {
                    if (ev.type === 'metronomeClick') {
                        ticks.push(ev.ticks);
                    }
                }
            }
        }
        return ticks;
    }

    public count(cmd: string): number {
        return this.messages.filter((m: AlphaSynthWorkerMessage) => m.cmd === cmd).length;
    }
}

/**
 * A timeline with a {@link PlayedFramesClockInput}, driven by scripted `played` reports. The song
 * has 1 tick = 1 sample (44100 ticks per beat at 60 BPM, 44.1 kHz) and a note-on every 4410 ticks.
 *
 * @internal
 */
class FramesInputRig {
    public readonly timeline: PlaybackTimeline = new PlaybackTimeline();
    public readonly output: FramesInputTestOutput = new FramesInputTestOutput();
    public readonly input: PlayedFramesClockInput;

    public constructor(durationTicks: number, tempoMap: Array<MidiTempoEvent>) {
        this.input = new PlayedFramesClockInput(this.timeline, this.output);
        this.timeline.init(44100, this.output, this.input);
        const events: Array<MidiEvent> = [];
        for (let tick = 0; tick < durationTicks; tick += 4410) {
            const at: number = tick;
            events.push({ ticks: at, type: 'noteOn', channel: 0, key: 60, velocity: 100 });
        }
        this.timeline.handleMessage({
            cmd: 'alphasynth.loadMidi',
            events: events,
            tempoMap: tempoMap,
            timeSigMap: [{ ticks: 0, numerator: 4, denominatorPow: 2 }],
            ticksPerBeat: 44100,
            durationTicks: durationTicks
        });
        const mask = new Int32Array(MidiEventTypeCodes.Count);
        mask[MidiEventTypeCode.NoteOn] = 1;
        mask[MidiEventTypeCode.MetronomeClick] = 1;
        this.timeline.handleMessage({ cmd: 'alphasynth.setMidiEventsFilter', mask: mask });
        this.output.clear();
    }

    public static slowTempo(): Array<MidiTempoEvent> {
        return [{ ticks: 0, microsecondsPerBeat: 1_000_000 }];
    }

    /** A report of the current generation. */
    public report(part: PlayedPart, sample: number, periodic: boolean): void {
        this.reportOf(this.input.generation, part, sample, 0, 0, periodic);
    }

    public reportOf(
        generation: number,
        part: PlayedPart,
        sample: number,
        seams: number,
        seamEndSample: number,
        periodic: boolean
    ): void {
        this.timeline.handleMessage({
            cmd: 'alphasynth.played',
            generation: generation,
            part: part,
            frames: 0,
            sample: sample,
            seams: seams,
            seamEndSample: seamEndSample,
            periodic: periodic
        });
    }

    public lastCommand(): FramesInputCommand {
        return this.output.commands[this.output.commands.length - 1];
    }
}

describe('PlaybackTimeline with PlayedFramesClockInput', () => {
    it('reports positions by the renderer formula on periodic reports only', () => {
        const rig = new FramesInputRig(441000, FramesInputRig.slowTempo());
        rig.timeline.handleMessage({ cmd: 'alphasynth.play' });
        expect(rig.lastCommand().action).toBe(TransportAction.Play);
        rig.output.clear();
        rig.report(PlayedPart.Song, 2205, true);
        rig.report(PlayedPart.Song, 3000, false);
        rig.report(PlayedPart.Song, 4410, false);
        rig.report(PlayedPart.Song, 4500, true);
        expect(rig.output.positions()).toEqual(['2205', '4500']);
        const last = rig.output.lastPosition();
        expect(last !== null && last.cmd === 'alphasynth.positionUpdate' ? last.currentTime : -1).toBeCloseTo(
            102.040816,
            5
        );
        // the note-ons at 0 and 4410 were passed by the reports, in order, once each
        expect(rig.output.playedTicks()).toEqual([0, 4410]);
    });

    it('converts samples to ticks through the tempo map and scales the time by the speed', () => {
        // 60 BPM for one beat, then 120 BPM: sample 66150 is one beat plus half a second at 120 BPM
        const tempoMap: Array<MidiTempoEvent> = [
            { ticks: 0, microsecondsPerBeat: 1_000_000 },
            { ticks: 44100, microsecondsPerBeat: 500_000 }
        ];
        const rig = new FramesInputRig(441000, tempoMap);
        rig.timeline.handleMessage({ cmd: 'alphasynth.setPlaybackSpeed', speed: 2 });
        expect(rig.output.speeds).toEqual([2]);
        rig.timeline.handleMessage({ cmd: 'alphasynth.play' });
        rig.output.clear();
        rig.report(PlayedPart.Song, 66150, true);
        const pos = rig.output.lastPosition();
        expect(pos !== null && pos.cmd === 'alphasynth.positionUpdate' ? pos.currentTick : -1).toBe(88200);
        // 1.5 s of song time at speed 2
        expect(pos !== null && pos.cmd === 'alphasynth.positionUpdate' ? pos.currentTime : -1).toBeCloseTo(750, 6);
    });

    it('drops reports of an older generation after a seek, a pause, a stop and a play', () => {
        const rig = new FramesInputRig(441000, FramesInputRig.slowTempo());
        rig.timeline.handleMessage({ cmd: 'alphasynth.play' });
        rig.report(PlayedPart.Song, 44100, true);
        const playGeneration = rig.input.generation;

        rig.timeline.handleMessage({ cmd: 'alphasynth.seek', tick: 300000 });
        expect(rig.lastCommand().action).toBe(TransportAction.Seek);
        expect(rig.lastCommand().tick).toBe(300000);
        expect(rig.lastCommand().generation).toBe(playGeneration + 1);
        rig.output.clear();
        rig.reportOf(playGeneration, PlayedPart.Song, 46305, 0, 0, true);
        expect(rig.output.messages.length).toBe(0);
        rig.report(PlayedPart.Song, 300128, true);
        expect(rig.output.positions()).toEqual(['300128']);

        const seekGeneration = rig.input.generation;
        rig.timeline.handleMessage({ cmd: 'alphasynth.pause' });
        rig.output.clear();
        rig.reportOf(seekGeneration, PlayedPart.Song, 302333, 0, 0, true);
        expect(rig.output.messages.length).toBe(0);

        const pauseGeneration = rig.input.generation;
        rig.timeline.handleMessage({ cmd: 'alphasynth.stop' });
        expect(rig.lastCommand().action).toBe(TransportAction.Stop);
        expect(rig.lastCommand().tick).toBe(0);
        rig.output.clear();
        rig.reportOf(pauseGeneration, PlayedPart.Settled, 303861, 0, 0, false);
        expect(rig.output.messages.length).toBe(0);

        const stopGeneration = rig.input.generation;
        rig.timeline.handleMessage({ cmd: 'alphasynth.play' });
        rig.output.clear();
        rig.reportOf(stopGeneration, PlayedPart.Song, 500, 0, 0, true);
        expect(rig.output.messages.length).toBe(0);
        rig.report(PlayedPart.Song, 128, true);
        expect(rig.output.positions()).toEqual(['128']);
        expect(rig.output.commands.map((c: FramesInputCommand) => c.generation)).toEqual([1, 2, 3, 4, 5]);
    });

    it('passes a loop seam: the old pass ends, finished, then the new pass without a seek', () => {
        const rig = new FramesInputRig(441000, FramesInputRig.slowTempo());
        rig.timeline.handleMessage({ cmd: 'alphasynth.setPlaybackRange', startTick: 0, endTick: 20000 });
        rig.timeline.handleMessage({ cmd: 'alphasynth.setLoopEnabled', enabled: true });
        rig.timeline.handleMessage({ cmd: 'alphasynth.play' });
        rig.report(PlayedPart.Song, 10000, true);
        rig.output.clear();
        rig.reportOf(rig.input.generation, PlayedPart.Song, 9000, 1, 20096, true);
        expect(rig.output.commandsFrom(0)).toEqual([
            'alphasynth.midiEventsPlayed',
            'alphasynth.finished',
            'alphasynth.midiEventsPlayed',
            'alphasynth.positionUpdate'
        ]);
        // the old pass from 10000 to its end, then the new pass from the loop start to 9000
        expect(rig.output.playedTicks()).toEqual([13230, 17640, 0, 4410, 8820]);
        expect(rig.output.positions()).toEqual(['9000']);
        // the same seam count again names no new seam
        rig.output.clear();
        rig.reportOf(rig.input.generation, PlayedPart.Song, 12000, 1, 20096, false);
        expect(rig.output.count('alphasynth.finished')).toBe(0);
        expect(rig.output.playedTicks().length).toBe(0);
        expect(rig.output.count('alphasynth.positionUpdate')).toBe(0);
    });

    it('does not finish at the song end until the end report, then stops at the range start', () => {
        const rig = new FramesInputRig(44100, FramesInputRig.slowTempo());
        rig.timeline.handleMessage({ cmd: 'alphasynth.play' });
        rig.output.clear();
        rig.report(PlayedPart.Song, 44100, true);
        expect(rig.output.count('alphasynth.finished')).toBe(0);
        expect(rig.timeline.isPlaying).toBe(true);
        expect(rig.output.positions()).toEqual(['44100']);
        rig.output.clear();
        rig.report(PlayedPart.End, 44100, false);
        expect(rig.output.commandsFrom(0)).toEqual([
            'alphasynth.finished',
            'alphasynth.positionUpdate',
            'alphasynth.stateChanged'
        ]);
        expect(rig.output.positions()).toEqual(['0S']);
        expect(rig.timeline.isPlaying).toBe(false);
        expect(rig.lastCommand().action).toBe(TransportAction.Stop);
        expect(rig.lastCommand().tick).toBe(0);
    });

    it('reports count-in clicks without song positions, the count-in end, then the song from the resume tick', () => {
        const rig = new FramesInputRig(441000, FramesInputRig.slowTempo());
        rig.timeline.handleMessage({ cmd: 'alphasynth.setCountIn', volume: 1 });
        rig.timeline.handleMessage({ cmd: 'alphasynth.seek', tick: 176400 });
        rig.timeline.handleMessage({ cmd: 'alphasynth.play' });
        expect(rig.lastCommand().action).toBe(TransportAction.PlayWithCountIn);
        expect(rig.timeline.isInCountIn).toBe(true);
        rig.output.clear();
        // the clicks of the count-in bar are at 0, 44100, 88200 and 132300 of the count-in
        rig.report(PlayedPart.CountIn, 50000, false);
        rig.report(PlayedPart.CountIn, 100000, false);
        expect(rig.output.clickTicks()).toEqual([0, 44100, 88200]);
        expect(rig.output.playedTicks().length).toBe(0);
        expect(rig.output.count('alphasynth.positionUpdate')).toBe(0);
        rig.timeline.handleMessage({ cmd: 'alphasynth.countInRendered', generation: rig.input.generation });
        expect(rig.output.count('alphasynth.countInFinished')).toBe(1);
        rig.output.clear();
        rig.report(PlayedPart.Song, 176400 + 1000, true);
        // the last click of the count-in, then the song's click and note-on at the resume tick
        expect(rig.output.clickTicks()).toEqual([132300, 176400]);
        expect(rig.output.playedTicks()).toEqual([176400]);
        expect(rig.output.positions()).toEqual(['177400']);
        expect(rig.timeline.isInCountIn).toBe(false);
    });

    it('restarts a count-in not yet rendered towards the tick of a seek', () => {
        const rig = new FramesInputRig(441000, FramesInputRig.slowTempo());
        rig.timeline.handleMessage({ cmd: 'alphasynth.setCountIn', volume: 1 });
        rig.timeline.handleMessage({ cmd: 'alphasynth.play' });
        rig.report(PlayedPart.CountIn, 50000, false);
        rig.timeline.handleMessage({ cmd: 'alphasynth.seek', tick: 264600 });
        expect(rig.lastCommand().action).toBe(TransportAction.Seek);
        expect(rig.timeline.isInCountIn).toBe(true);
        rig.output.clear();
        // bar 2, beat 3: the count-in is one bar plus two beats, six clicks
        rig.report(PlayedPart.CountIn, 6 * 44100, false);
        expect(rig.output.clickTicks()).toEqual([0, 44100, 88200, 132300, 176400, 220500]);
        expect(rig.output.count('alphasynth.positionUpdate')).toBe(0);
    });

    it('settles a pause at the reported sample as a seek', () => {
        const rig = new FramesInputRig(441000, FramesInputRig.slowTempo());
        rig.timeline.handleMessage({ cmd: 'alphasynth.play' });
        rig.report(PlayedPart.Song, 22050, true);
        rig.output.clear();
        rig.timeline.handleMessage({ cmd: 'alphasynth.pause' });
        expect(rig.output.commandsFrom(0)).toEqual(['alphasynth.stateChanged']);
        expect(rig.lastCommand().action).toBe(TransportAction.Pause);
        rig.report(PlayedPart.Settled, 25578, false);
        expect(rig.output.positions()).toEqual(['25578S']);
        expect(rig.timeline.currentTick).toBe(25578);
    });

    it('reports the last position again with a new speed, as a seek', () => {
        const rig = new FramesInputRig(441000, FramesInputRig.slowTempo());
        rig.timeline.handleMessage({ cmd: 'alphasynth.play' });
        rig.report(PlayedPart.Song, 44100, true);
        rig.output.clear();
        rig.timeline.handleMessage({ cmd: 'alphasynth.setPlaybackSpeed', speed: 0.5 });
        const pos = rig.output.lastPosition();
        expect(rig.output.positions()).toEqual(['44100S']);
        expect(pos !== null && pos.cmd === 'alphasynth.positionUpdate' ? pos.currentTime : -1).toBeCloseTo(2000, 6);
        expect(rig.output.speeds).toEqual([0.5]);
    });

    it('never moves the position backward outside seeks', () => {
        const rig = new FramesInputRig(441000, FramesInputRig.slowTempo());
        rig.timeline.handleMessage({ cmd: 'alphasynth.play' });
        rig.report(PlayedPart.Song, 10000, true);
        rig.report(PlayedPart.Song, 9000, true);
        rig.report(PlayedPart.Song, 12000, true);
        expect(rig.output.positions()).toEqual(['10000', '10000', '12000']);
    });
});

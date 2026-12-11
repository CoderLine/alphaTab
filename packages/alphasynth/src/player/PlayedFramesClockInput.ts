import type { ITimelineClockInput } from '@coderline/alphasynth/player/ITimelineClockInput';
import type { PlaybackTimeline, PlaybackTimelineOutput } from '@coderline/alphasynth/player/PlaybackTimeline';
import { PlayedPart } from '@coderline/alphasynth/player/PlayedPart';
import type { AlphaSynthWorkerMessage } from '@coderline/alphasynth/player/SynthWorkerProtocol';
import { TransportAction } from '@coderline/alphasynth/player/TransportAction';

/**
 * A renderer report waiting for the listener to hear it.
 *
 * @internal
 */
export class PlayedFramesHeardReport {
    /** Whether this is a `countInRendered` report; otherwise a `played` report. */
    public countInRendered: boolean = false;
    public part: PlayedPart = PlayedPart.Song;
    public sample: number = 0;
    public seams: number = 0;
    public seamEndSample: number = 0;
    public periodic: boolean = false;
    /** The moment of the host clock the listener hears what the report describes. */
    public heardAtMs: number = 0;
}

/**
 * The clock input of a {@link PlaybackTimeline} whose time is the audio its renderer, a
 * {@link SynthWorkerHandler} on the synthesis thread, has played: synthesized playback.
 *
 * Every transport change of the timeline becomes one `alphasynth.transport` command to the
 * renderer ({@link PlaybackTimelineOutput.sendToRenderer}), numbered by a generation that grows
 * with each command; speed changes go to the renderer as `alphasynth.setPlaybackSpeed`. The
 * renderer answers with `alphasynth.played` reports stamped with the generation of the last
 * command it carried out, and this input drops every report of an older generation: such a report
 * was under way while the timeline already moved on, and following it would move the position
 * back. A report moves the timeline by its part: count-in samples play the timeline's count-in,
 * song samples play the song (after the loop seams the report names), a settled pause places the
 * paused timeline, and the end finishes it. `alphasynth.countInRendered` reports `countInFinished`.
 *
 * The renderer renders ahead and decides loop seams, range end and song end itself, so
 * {@link rendersAhead} is set and the timeline does not check them.
 *
 * The renderer counts samples on the time axis at its own sample rate ({@link rendererSampleRate}):
 * song samples without sync points, media samples along them. Reports are converted to the
 * timeline's song samples at the timeline's rate, through the timeline's sync points.
 *
 * The renderer counts frames when its output takes them. Where the listener hears them later, the
 * output reports that delay ({@link outputLatencyMs}, on the web the audio context's output
 * latency), and each report of the renderer moves the timeline only once the listener hears what it
 * describes: song positions, events, loop seams, the song end, the count-in and the settled pause
 * position. Reports are applied in their order, so a growing latency holds the position until the
 * listener catches up and never moves it backward. Transport changes of the timeline report their
 * target at once and drop the reports still waiting. Outputs whose frames are reported when they
 * are heard (the .NET and Android sinks) report no latency, and a host without a clock applies
 * every report at once.
 *
 * @internal
 */
export class PlayedFramesClockInput implements ITimelineClockInput {
    private readonly _timeline: PlaybackTimeline;
    private readonly _output: PlaybackTimelineOutput;
    private _generation: number = 0;
    /** Loop seams of the current generation the timeline has passed. */
    private _seams: number = 0;
    private _outputLatencyMs: number = 0;
    /** Reports of the current generation the listener has not heard yet, in arrival order. */
    private readonly _waiting: PlayedFramesHeardReport[] = [];
    private _ticking: boolean = false;
    private _rendererSampleRate: number = 0;

    /** The interval of the ticks applying waiting reports, in milliseconds. */
    public static readonly HeardTickIntervalMs: number = 10;

    public constructor(timeline: PlaybackTimeline, output: PlaybackTimelineOutput) {
        this._timeline = timeline;
        this._output = output;
    }

    public get rendersAhead(): boolean {
        return true;
    }

    /** The generation of the last command sent; reports of other generations are dropped. */
    public get generation(): number {
        return this._generation;
    }

    public play(countIn: boolean): void {
        this._send(countIn ? TransportAction.PlayWithCountIn : TransportAction.Play, 0);
    }

    public pause(): void {
        this._send(TransportAction.Pause, 0);
    }

    public seek(tick: number, _syncTimeMs: number): void {
        this._send(TransportAction.Seek, tick);
    }

    public stop(tick: number, _syncTimeMs: number): void {
        this._send(TransportAction.Stop, tick);
    }

    public setPlaybackSpeed(speed: number): void {
        this._output.sendToRenderer({ cmd: 'alphasynth.setPlaybackSpeed', speed: speed });
    }

    /**
     * The sample rate the renderer reports its samples in; 0 (the default) or the timeline's
     * own rate means its samples are the timeline's.
     */
    public get rendererSampleRate(): number {
        return this._rendererSampleRate;
    }

    public set rendererSampleRate(value: number) {
        this._rendererSampleRate = value;
    }

    /**
     * The delay in milliseconds between the renderer counting frames as played and the listener
     * hearing them; 0 where the output counts the frames heard.
     */
    public get outputLatencyMs(): number {
        return this._outputLatencyMs;
    }

    public set outputLatencyMs(value: number) {
        this._outputLatencyMs = Math.max(value, 0);
    }

    public tick(): void {
        this._applyHeard();
    }

    public handleMessage(msg: AlphaSynthWorkerMessage): boolean {
        if (msg.cmd === 'alphasynth.played') {
            if (msg.generation === this._generation) {
                const report = new PlayedFramesHeardReport();
                report.part = msg.part;
                if (msg.part === PlayedPart.CountIn) {
                    report.sample = this._timelineSample(msg.sample);
                } else {
                    report.sample = this._songSample(msg.sample);
                }
                report.seams = msg.seams;
                report.seamEndSample = this._songSample(msg.seamEndSample);
                report.periodic = msg.periodic;
                this._receive(report);
            }
            return true;
        }
        if (msg.cmd === 'alphasynth.countInRendered') {
            if (msg.generation === this._generation) {
                const report = new PlayedFramesHeardReport();
                report.countInRendered = true;
                this._receive(report);
            }
            return true;
        }
        return false;
    }

    public destroy(): void {
        this._dropWaiting();
    }

    /** A sample of the renderer in the timeline's sample rate. */
    private _timelineSample(sample: number): number {
        const rate = this._rendererSampleRate;
        const timelineRate = this._timeline.sampleRate;
        return rate <= 0 || rate === timelineRate ? sample : (sample * timelineRate) / rate;
    }

    /**
     * The song sample of the timeline at a time-axis sample of the renderer: the renderer renders
     * along the sync points and counts its samples on their time axis.
     */
    private _songSample(sample: number): number {
        const timeline = this._timeline;
        if (!timeline.hasSyncPoints) {
            return this._timelineSample(sample);
        }
        const rate = this._rendererSampleRate > 0 ? this._rendererSampleRate : timeline.sampleRate;
        return timeline.songSampleAtSyncTime((sample / rate) * 1000);
    }

    /** Applies `report` now, or once the listener hears it. */
    private _receive(report: PlayedFramesHeardReport): void {
        const clock = this._output.clock;
        if (clock === null || (this._outputLatencyMs === 0 && this._waiting.length === 0)) {
            this._apply(report);
            return;
        }
        report.heardAtMs = clock.now() + this._outputLatencyMs;
        const waiting = this._waiting;
        if (waiting.length > 0 && waiting[waiting.length - 1].heardAtMs > report.heardAtMs) {
            report.heardAtMs = waiting[waiting.length - 1].heardAtMs;
        }
        waiting.push(report);
        this._applyHeard();
        if (waiting.length > 0 && !this._ticking) {
            this._ticking = true;
            this._output.startTicking(PlayedFramesClockInput.HeardTickIntervalMs);
        }
    }

    /** Applies the waiting reports the listener has heard by now. */
    private _applyHeard(): void {
        const clock = this._output.clock;
        const waiting = this._waiting;
        const generation = this._generation;
        while (waiting.length > 0 && (clock === null || waiting[0].heardAtMs <= clock.now())) {
            this._apply(waiting.shift()!);
            if (this._generation !== generation) {
                // the timeline moved on while applying (an end, a loop restart): the rest is stale
                return;
            }
        }
        if (waiting.length === 0) {
            this._stopTicking();
        }
    }

    private _apply(report: PlayedFramesHeardReport): void {
        if (report.countInRendered) {
            this._timeline.countInRendered();
        } else {
            this._onPlayed(report.part, report.sample, report.seams, report.seamEndSample, report.periodic);
        }
    }

    private _dropWaiting(): void {
        this._waiting.splice(0, this._waiting.length);
        this._stopTicking();
    }

    private _stopTicking(): void {
        if (this._ticking) {
            this._ticking = false;
            this._output.stopTicking();
        }
    }

    private _send(action: TransportAction, tick: number): void {
        this._generation++;
        this._seams = 0;
        this._dropWaiting();
        this._output.sendToRenderer({
            cmd: 'alphasynth.transport',
            action: action,
            tick: tick,
            generation: this._generation
        });
    }

    private _onPlayed(part: PlayedPart, sample: number, seams: number, seamEndSample: number, periodic: boolean): void {
        const timeline = this._timeline;
        switch (part) {
            case PlayedPart.CountIn:
                timeline.playCountInTo(sample);
                break;
            case PlayedPart.Song:
                this._passSeams(seams, seamEndSample);
                timeline.followSample(sample, periodic);
                break;
            case PlayedPart.Settled:
                timeline.settleAt(sample);
                break;
            case PlayedPart.End:
                this._passSeams(seams, seamEndSample);
                timeline.endAt(sample, periodic);
                break;
        }
    }

    private _passSeams(seams: number, seamEndSample: number): void {
        if (seams > this._seams) {
            this._timeline.passLoopSeams(seams - this._seams, seamEndSample);
            this._seams = seams;
        }
    }
}

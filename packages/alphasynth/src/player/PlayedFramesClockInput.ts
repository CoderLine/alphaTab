import type { ITimelineClockInput } from '@coderline/alphasynth/player/ITimelineClockInput';
import type { PlaybackTimeline, PlaybackTimelineOutput } from '@coderline/alphasynth/player/PlaybackTimeline';
import { PlayedPart } from '@coderline/alphasynth/player/PlayedPart';
import type { AlphaSynthWorkerMessage } from '@coderline/alphasynth/player/SynthWorkerProtocol';
import { TransportAction } from '@coderline/alphasynth/player/TransportAction';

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
 * @public
 */
export class PlayedFramesClockInput implements ITimelineClockInput {
    private readonly _timeline: PlaybackTimeline;
    private readonly _output: PlaybackTimelineOutput;
    private _generation: number = 0;
    /** Loop seams of the current generation the timeline has passed. */
    private _seams: number = 0;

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

    /**
     * Makes the renderer follow transport commands from now on: a stop at tick 0 in the current
     * generation, before any other message reaches it.
     */
    public attach(): void {
        this._output.sendToRenderer({
            cmd: 'alphasynth.transport',
            action: TransportAction.Stop,
            tick: 0,
            generation: this._generation
        });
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

    public tick(): void {}

    public handleMessage(msg: AlphaSynthWorkerMessage): boolean {
        if (msg.cmd === 'alphasynth.played') {
            if (msg.generation === this._generation) {
                this._onPlayed(msg.part, msg.sample, msg.seams, msg.seamEndSample, msg.periodic);
            }
            return true;
        }
        if (msg.cmd === 'alphasynth.countInRendered') {
            if (msg.generation === this._generation) {
                this._timeline.countInRendered();
            }
            return true;
        }
        return false;
    }

    public destroy(): void {}

    private _send(action: TransportAction, tick: number): void {
        this._generation++;
        this._seams = 0;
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

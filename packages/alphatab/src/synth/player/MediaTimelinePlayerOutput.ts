import type { ISynthClock } from '@coderline/alphasynth/player/ISynthClock';
import { PlaybackTimeline, type PlaybackTimelineOutput } from '@coderline/alphasynth/player/PlaybackTimeline';
import type { SynthOutputDevice } from '@coderline/alphasynth/player/SynthOutputDevice';
import type { AlphaSynthWorkerMessage } from '@coderline/alphasynth/player/SynthWorkerProtocol';
import { InProcessWorkQueue } from '@coderline/alphatab/synth/player/InProcessWorkQueue';
import type { ISynthPlayerOutput } from '@coderline/alphatab/synth/player/SynthPlayerAdapter';
import type { IPlayerClock } from '@coderline/alphatab/synth/player/SynthPlayerFactory';

/**
 * The {@link ISynthPlayerOutput} of the players following a media (backing track, external
 * media): it hosts alphasynth's {@link PlaybackTimeline} in the calling thread, so no synthesis
 * thread, audio device or decoded sound font exists for them.
 *
 * Delivery is synchronous in both directions and runs to completion on an
 * {@link InProcessWorkQueue}: the timeline's replies reach {@link onMessage} at once, and a
 * message arriving while the timeline is busy (from a callback it triggered) is handled after
 * the current work, before the outermost call returns. The ticks of the {@link IPlayerClock}
 * are queued as work as well. The timeline starts and reports `ready` when a callback is first
 * assigned to {@link onMessage}.
 * @internal
 */
export class MediaTimelinePlayerOutput implements ISynthPlayerOutput, PlaybackTimelineOutput {
    public readonly sampleRate: number;

    private readonly _timeline: PlaybackTimeline = new PlaybackTimeline();
    private readonly _clock: IPlayerClock;
    private readonly _queue: InProcessWorkQueue = new InProcessWorkQueue();
    private readonly _onTick: () => void;
    private readonly _tickWork: () => void;
    private _onMessage: ((msg: AlphaSynthWorkerMessage) => void) | null = null;
    private _destroyed: boolean = false;

    /**
     * @param sampleRate The sample rate of the timeline's tick↔sample conversion.
     * @param clock The clock of this player; it ticks on the calling thread.
     */
    public constructor(sampleRate: number, clock: IPlayerClock) {
        this.sampleRate = sampleRate;
        this._clock = clock;
        this._tickWork = () => {
            this._timeline.tick();
        };
        this._onTick = () => {
            this._queue.enqueue(this._tickWork);
        };
    }

    /**
     * The bytes of the sound fonts the timeline keeps, in load order. They stay owned by the
     * timeline; callers copy them before transferring.
     */
    public get loadedBankBuffers(): ArrayBuffer[] {
        return this._timeline.loadedBankBuffers;
    }

    /** The timeline hosted by this output. */
    public get timeline(): PlaybackTimeline {
        return this._timeline;
    }

    public get clock(): ISynthClock {
        return this._clock;
    }

    public get onMessage(): ((msg: AlphaSynthWorkerMessage) => void) | null {
        return this._onMessage;
    }

    public set onMessage(value: ((msg: AlphaSynthWorkerMessage) => void) | null) {
        this._onMessage = value;
        if (value !== null && !this._queue.isStarted && !this._destroyed) {
            this._queue.start(() => {
                this._timeline.init(this.sampleRate, this);
            });
        }
    }

    public sendMessage(msg: AlphaSynthWorkerMessage, _transfer: ArrayBuffer[]): void {
        this._queue.enqueue(() => {
            this._timeline.handleMessage(msg);
        });
    }

    public startTicking(intervalMs: number): void {
        if (!this._destroyed) {
            this._clock.startTicking(intervalMs, this._onTick);
        }
    }

    public stopTicking(): void {
        this._clock.stopTicking();
    }

    public activate(): void {}

    public async enumerateOutputDevices(): Promise<SynthOutputDevice[]> {
        const empty: SynthOutputDevice[] = [];
        return empty;
    }

    public async setOutputDevice(_device: SynthOutputDevice | null): Promise<void> {}

    public async getOutputDevice(): Promise<SynthOutputDevice | null> {
        return null;
    }

    public destroy(): void {
        this._destroyed = true;
        this._onMessage = null;
        this._clock.stopTicking();
        this._timeline.destroy();
        this._queue.destroy();
    }

    public sendToMain(msg: AlphaSynthWorkerMessage): void {
        const onMessage = this._onMessage;
        if (onMessage !== null) {
            onMessage(msg);
        }
    }

    public scheduleMicrotask(callback: () => void): void {
        this._queue.schedule(callback);
    }

    public scheduleTimeout(callback: () => void): void {
        this._queue.schedule(callback);
    }
}

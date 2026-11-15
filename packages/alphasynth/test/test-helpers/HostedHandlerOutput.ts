import type { ISynthOutput } from '@coderline/alphasynth/player/ISynthOutput';
import type { ISynthRendererOutput } from '@coderline/alphasynth/player/ISynthRendererOutput';
import type { SynthOutputDevice } from '@coderline/alphasynth/player/SynthOutputDevice';
import type { SynthWorkerHandler, SynthWorkerOutput } from '@coderline/alphasynth/player/SynthWorkerHandler';
import type { AlphaSynthWorkerMessage } from '@coderline/alphasynth/player/SynthWorkerProtocol';
import { TimelineClockSource } from '@coderline/alphasynth/player/TimelineClockSource';
import { TimelinePlayerOutput } from '@coderline/alphasynth/player/TimelinePlayerOutput';

/**
 * A {@link SynthWorkerHandler} as the renderer of a {@link TimelinePlayerOutput} with the renderer
 * as clock, all in the calling thread: what a player observes (positions, events, state, ends) is
 * reported by the host's timeline and collected in {@link messages}.
 *
 * The test initialises the handler with this object as its output (`handler.init(sink, rate,
 * output)`); the timeline starts when the handler reports `ready`, at {@link sampleRate}. Player
 * messages go to the host through {@link send}; the host's messages to the handler reach it at
 * once, and the handler's replies reach the host at once. The microtasks and timeouts the handler
 * and its sink schedule run only when the test calls {@link drain}, or go to {@link scheduler}
 * when one is set. A {@link SynthPlayer} connects to {@link playerOutput}.
 *
 * @internal
 */
export class HostedHandlerOutput implements ISynthRendererOutput, SynthWorkerOutput {
    readonly sampleRate: number;
    onMessage: ((msg: AlphaSynthWorkerMessage) => void) | null = null;
    readonly handler: SynthWorkerHandler;
    readonly host: TimelinePlayerOutput;
    /** The messages the host sent towards the player, in order. */
    readonly messages: Array<AlphaSynthWorkerMessage> = [];
    /** The messages the host sent to the handler, in order. */
    readonly sent: Array<AlphaSynthWorkerMessage> = [];
    /** The handler's replies to the host, in order. */
    readonly replies: Array<AlphaSynthWorkerMessage> = [];
    /** Takes the handler's microtasks and timeouts instead of {@link drain}, when set. */
    scheduler: SynthWorkerOutput | null = null;
    /** The output a {@link SynthPlayer} connects to: the host, with its messages collected. */
    readonly playerOutput: HostedPlayerView;
    private readonly _pending: Array<() => void> = [];

    constructor(handler: SynthWorkerHandler, sampleRate: number = 44100) {
        this.handler = handler;
        this.sampleRate = sampleRate;
        const view = new HostedPlayerView(this);
        this.playerOutput = view;
        this.host = new TimelinePlayerOutput(TimelineClockSource.Renderer, sampleRate, null, () => this, true);
        this.host.onMessage = (msg: AlphaSynthWorkerMessage) => {
            this.messages.push(msg);
            const onMessage = view.onMessage;
            if (onMessage !== null) {
                onMessage(msg);
            }
        };
    }

    /** Sends a message of the player to the host. */
    send(msg: AlphaSynthWorkerMessage): void {
        this.host.sendMessage(msg, []);
    }

    sendMessage(msg: AlphaSynthWorkerMessage, _transfer: Array<ArrayBuffer>): void {
        this.sent.push(msg);
        this.handler.handleMessage(msg);
    }

    activate(): void {}

    async enumerateOutputDevices(): Promise<Array<SynthOutputDevice>> {
        const none: Array<SynthOutputDevice> = [];
        return none;
    }

    async setOutputDevice(_device: SynthOutputDevice | null): Promise<void> {}

    async getOutputDevice(): Promise<SynthOutputDevice | null> {
        return null;
    }

    destroy(): void {}

    sendToMain(msg: AlphaSynthWorkerMessage): void {
        this.replies.push(msg);
        const onMessage = this.onMessage;
        if (onMessage !== null) {
            onMessage(msg);
        }
    }

    scheduleMicrotask(callback: () => void): void {
        const scheduler = this.scheduler;
        if (scheduler !== null) {
            scheduler.scheduleMicrotask(callback);
        } else {
            this._pending.push(callback);
        }
    }

    scheduleTimeout(callback: () => void): void {
        const scheduler = this.scheduler;
        if (scheduler !== null) {
            scheduler.scheduleTimeout(callback);
        } else {
            this._pending.push(callback);
        }
    }

    /** Runs the scheduled callbacks, including those they schedule, at most `maxIterations`. */
    drain(maxIterations: number = 1000): void {
        let iterations = 0;
        while (this._pending.length > 0 && iterations < maxIterations) {
            const callback = this._pending.shift()!;
            callback();
            iterations++;
        }
    }

    /** Runs the oldest scheduled callback, if any. */
    runOne(): void {
        if (this._pending.length > 0) {
            this._pending.shift()!();
        }
    }

    /** Number of scheduled callbacks. */
    get pendingCount(): number {
        return this._pending.length;
    }

    /** The messages towards the player with command `cmd`. */
    ofType(cmd: string): Array<AlphaSynthWorkerMessage> {
        return this.messages.filter((m: AlphaSynthWorkerMessage) => m.cmd === cmd);
    }

    /** The messages to the handler with command `cmd`. */
    sentOf(cmd: string): Array<AlphaSynthWorkerMessage> {
        return this.sent.filter((m: AlphaSynthWorkerMessage) => m.cmd === cmd);
    }

    /** Forgets the collected messages towards the player. */
    clear(): void {
        this.messages.splice(0, this.messages.length);
    }
}

/**
 * The {@link ISynthOutput} of a {@link SynthPlayer} on the host of a {@link HostedHandlerOutput}.
 *
 * @internal
 */
export class HostedPlayerView implements ISynthOutput {
    onMessage: ((msg: AlphaSynthWorkerMessage) => void) | null = null;
    private readonly _hosted: HostedHandlerOutput;

    constructor(hosted: HostedHandlerOutput) {
        this._hosted = hosted;
    }

    get sampleRate(): number {
        return this._hosted.sampleRate;
    }

    sendMessage(msg: AlphaSynthWorkerMessage, _transfer: Array<ArrayBuffer>): void {
        this._hosted.send(msg);
    }

    activate(): void {
        this._hosted.host.activate();
    }
}

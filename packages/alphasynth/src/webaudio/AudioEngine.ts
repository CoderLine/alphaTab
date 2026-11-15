import { SynthPlayer } from '@coderline/alphasynth/player/SynthPlayer';
import { TimelineClockSource } from '@coderline/alphasynth/player/TimelineClockSource';
import { TimelinePlayerOutput } from '@coderline/alphasynth/player/TimelinePlayerOutput';
import { WebAudioOutput, type WebAudioOutputOptions } from '@coderline/alphasynth/webaudio/WebAudioOutput';
import { WebPlayerClock } from '@coderline/alphasynth/webaudio/WebPlayerClock';

/**
 * Web Audio entry point. Creates a {@link SynthPlayer} on a {@link TimelinePlayerOutput} whose
 * renderer is a {@link WebAudioOutput} (AudioContext + AudioWorklet or ScriptProcessor + Worker):
 * the player's timeline runs on the page and follows the frames the audio output played.
 */
export class AudioEngine {
    private readonly _output: WebAudioOutput;
    private readonly _host: TimelinePlayerOutput;

    /** The platform-independent player controller. Subscribe to its event emitters
     * (`player.ready`, `player.positionChanged`, etc.) for engine notifications. */
    readonly player: SynthPlayer;

    /**
     * Creates the output, its host and the player and connects them; commands issued on
     * {@link player} before {@link init} has finished are delivered once it has.
     *
     * @param options How to create the worker, load the worklet and which context to use.
     */
    constructor(options: WebAudioOutputOptions) {
        const output = new WebAudioOutput(options);
        this._output = output;
        this._host = new TimelinePlayerOutput(
            TimelineClockSource.Renderer,
            output.sampleRate,
            new WebPlayerClock(),
            () => output,
            true
        );
        this.player = new SynthPlayer();
        this.player.connect(this._host);
    }

    /** The web output (context, output device selection, transport counters). */
    get output(): WebAudioOutput {
        return this._output;
    }

    /**
     * Starts the Web Audio backend (context, consumer node, worker). The
     * player's `ready` event fires once the worker is up; a rejection leaves
     * the queued commands undelivered.
     */
    async init(): Promise<void> {
        await this._output.init();
    }

    /**
     * Stops playback and releases the player and its host, which releases the worker, the audio
     * node and an owned context.
     */
    destroy(): void {
        this.player.destroy();
        this._host.destroy();
    }
}

import { SynthPlayer } from '@coderline/alphasynth/player/SynthPlayer';
import { WebAudioOutput, type WebAudioOutputOptions } from '@coderline/alphasynth/webaudio/WebAudioOutput';

/**
 * Web Audio entry point. Creates a {@link SynthPlayer} backed by a
 * {@link WebAudioOutput} (AudioContext + AudioWorklet or ScriptProcessor + Worker).
 */
export class AudioEngine {
    private readonly _output: WebAudioOutput;

    /** The platform-independent player controller. Subscribe to its event emitters
     * (`player.ready`, `player.positionChanged`, etc.) for engine notifications. */
    readonly player: SynthPlayer;

    /**
     * Creates the output and the player and connects them; commands issued on
     * {@link player} before {@link init} has finished are delivered once it has.
     *
     * @param options How to create the worker, load the worklet and which context to use.
     */
    constructor(options: WebAudioOutputOptions) {
        this._output = new WebAudioOutput(options);
        this.player = new SynthPlayer();
        this.player.connect(this._output);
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

    /** Stops playback and releases the player, the worker, the audio node and an owned context. */
    destroy(): void {
        this.player.destroy();
        this._output.destroy();
    }
}

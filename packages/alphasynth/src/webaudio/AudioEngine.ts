import { PlaybackMode } from '@coderline/alphasynth/player/PlaybackMode';
import { SynthPlayer } from '@coderline/alphasynth/player/SynthPlayer';
import { ExternalMediaBridge } from '@coderline/alphasynth/webaudio/ExternalMediaBridge';
import type { IExternalMediaHandler } from '@coderline/alphasynth/webaudio/IExternalMediaHandler';
import { WebAudioOutput, type WebAudioOutputOptions } from '@coderline/alphasynth/webaudio/WebAudioOutput';

/**
 * Web Audio entry point. Creates a {@link SynthPlayer} backed by a
 * {@link WebAudioOutput} (AudioContext + AudioWorklet or ScriptProcessor + Worker).
 */
export class AudioEngine {
    private readonly _output: WebAudioOutput;
    private _externalBridge: ExternalMediaBridge | null = null;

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

    /**
     * Switches to external-clock mode. Pass a handler wrapping
     * the target `HTMLAudioElement` / `HTMLVideoElement`. The player flips
     * to {@link PlaybackMode.ExternalClockOnly} and an internal bridge
     * forwards `timeupdate`/rate/ended/duration changes to the worker.
     * Pass `null` (or call {@link clearExternalMediaHandler}) to revert
     * to synthesized playback.
     *
     * The audio node remains connected — the worker just stops rendering
     * while external mode is active, so the output plays silence.
     * Reverting to synthesized mode works without a teardown.
     *
     * @param handler The external media handler, or `null` to detach.
     * @param media   Optional `HTMLMediaElement` whose events should be
     *                  relayed to the player; omit to manage events
     *                  manually.
     */
    setExternalMediaHandler(handler: IExternalMediaHandler | null, media: HTMLMediaElement | null = null): void {
        if (this._externalBridge !== null) {
            this._externalBridge.dispose();
            this._externalBridge = null;
        }
        if (handler === null) {
            this.player.setPlaybackMode(PlaybackMode.Synthesized);
            return;
        }
        this.player.setPlaybackMode(PlaybackMode.ExternalClockOnly);
        if (media !== null) {
            this._externalBridge = new ExternalMediaBridge(this.player, handler, media);
        }
    }

    /** Convenience — same as `setExternalMediaHandler(null)`. */
    clearExternalMediaHandler(): void {
        this.setExternalMediaHandler(null);
    }

    /** Stops playback and releases the player, the worker, the audio node and an owned context. */
    destroy(): void {
        if (this._externalBridge !== null) {
            this._externalBridge.dispose();
            this._externalBridge = null;
        }
        this.player.destroy();
        this._output.destroy();
    }
}

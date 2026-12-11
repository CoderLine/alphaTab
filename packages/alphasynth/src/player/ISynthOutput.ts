import type { AlphaSynthWorkerMessage } from '@coderline/alphasynth/player/SynthWorkerProtocol';

/**
 * Platform abstraction for audio output and synthesis thread management.
 *
 * Implementations create the synthesis thread (Web Worker, OS thread, etc.),
 * wire the synthesis thread to the audio device (an {@link ISynthAudioSink}
 * on the synthesis side), and relay control messages between
 * the main thread and the synthesis thread.
 *
 * The {@link SynthPlayer} consumes this interface — it never touches
 * platform APIs directly, making it fully transpilable to C#/Kotlin.
 *
 * @internal
 */
export interface ISynthOutput {
    /** Host audio sample rate (e.g. 44100). */
    readonly sampleRate: number;

    /**
     * Sends a control message to the synthesis thread. An output whose
     * synthesis thread starts asynchronously accepts messages before it has
     * started and delivers them in order once it has, so
     * {@link SynthPlayer.connect} may be called right after constructing it.
     *
     * @param msg       The control message.
     * @param transfer  ArrayBuffers to transfer (zero-copy). Platform implementations
     *                  that don't support transfers may ignore this parameter.
     */
    sendMessage(msg: AlphaSynthWorkerMessage, transfer: ArrayBuffer[]): void;

    /**
     * Called by the platform implementation when a message arrives from the
     * synthesis thread. Must be wired by the implementation during initialization.
     */
    onMessage: ((msg: AlphaSynthWorkerMessage) => void) | null;

    /** Requests the platform to resume audio output (e.g. after user gesture). */
    activate(): void;
}

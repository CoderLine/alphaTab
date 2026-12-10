import type { ISynthOutput } from '@coderline/alphasynth/player/ISynthOutput';
import type { ISynthOutputDevices } from '@coderline/alphasynth/player/SynthOutputDevice';

/**
 * A synthesis output a {@link TimelinePlayerOutput} owns as its renderer: the transport to a
 * {@link SynthWorkerHandler} on the platform's synthesis thread, the device selection (empty
 * where the platform has none) and the release of the thread and the audio device. Implemented
 * per platform (web: `WebAudioOutput`; .NET and Android: the thread hosts of alphaTab).
 *
 * @internal
 */
export interface ISynthRendererOutput extends ISynthOutput, ISynthOutputDevices {
    /** Releases the synthesis thread and any audio resources. */
    destroy(): void;
}

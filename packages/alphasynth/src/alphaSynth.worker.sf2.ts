/**
 * SF2-only Web Worker entry: no OGG/Vorbis decoder is bundled, loading an SF3
 * sound font fails with `soundFontLoadFailed`.
 */
import { SynthWorkerHost } from '@coderline/alphasynth/webaudio/SynthWorkerHost';
import type { ISynthWorkerScope } from '@coderline/alphasynth/webaudio/WebTransportProtocol';

SynthWorkerHost.install(self as unknown as ISynthWorkerScope);

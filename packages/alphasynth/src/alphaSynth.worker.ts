/**
 * Standalone Web Worker entry: hosts the synthesis engine, with SF2 and SF3
 * (OGG/Vorbis) sound font support, in this worker.
 * Hosts with their own worker script call {@link SynthWorkerHost.install} instead.
 */
import { VorbisDecoder } from '@coderline/alphasynth/core/audio/ogg/VorbisDecoder';
import { SynthWorkerHost } from '@coderline/alphasynth/webaudio/SynthWorkerHost';
import type { ISynthWorkerScope } from '@coderline/alphasynth/webaudio/WebTransportProtocol';

SynthWorkerHost.install(self as unknown as ISynthWorkerScope, new VorbisDecoder());

// Core synthesizer

export type { IOggVorbisDecodeJob } from '@coderline/alphasynth/core/audio/IOggVorbisDecodeJob';
export type { IOggVorbisDecoder } from '@coderline/alphasynth/core/audio/IOggVorbisDecoder';
export { OggVorbisOneShotJob } from '@coderline/alphasynth/core/audio/OggVorbisOneShotJob';
export { VorbisDecoder } from '@coderline/alphasynth/core/audio/ogg/VorbisDecoder';
export { SampleDecodeRequest } from '@coderline/alphasynth/core/audio/SampleDecodeRequest';
// Offline rendering utility
export { WavWriter } from '@coderline/alphasynth/core/audio/WavWriter';
export type { IPreset } from '@coderline/alphasynth/core/bank/IPreset';
export type { IModulator, IRegion } from '@coderline/alphasynth/core/bank/IRegion';
export type { ISampleData } from '@coderline/alphasynth/core/bank/ISampleData';
// Sound bank interfaces
export type { ISoundBank } from '@coderline/alphasynth/core/bank/ISoundBank';
export { SynthHelper } from '@coderline/alphasynth/core/core/SynthHelper';
// Public enums and utilities
export {
    BankSelectMode,
    GeneratorType,
    InterpolationMode,
    LoopMode,
    SoundBankFormat
} from '@coderline/alphasynth/core/core/SynthTypes';
// Metronome
export { MetronomeConfig } from '@coderline/alphasynth/core/metronome/MetronomeConfig';
export type { ISynthesizer } from '@coderline/alphasynth/core/playback/ISynthesizer';
export { SynthConstants } from '@coderline/alphasynth/core/SynthConstants';
// SF2/SF3 loading
export { Sf2SoundBank } from '@coderline/alphasynth/core/soundfont/Sf2SoundBank';
// Synthesis engine
export { Synthesizer } from '@coderline/alphasynth/core/synthesis/Synthesizer';

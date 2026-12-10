// Widest consumer: the consumer-facing classes, interfaces and enums of core, player and webaudio, each from its defining module.

export type { IOggVorbisDecodeJob } from '@coderline/alphasynth/core/audio/IOggVorbisDecodeJob';
export type { IOggVorbisDecoder } from '@coderline/alphasynth/core/audio/IOggVorbisDecoder';
export { OggVorbisOneShotJob } from '@coderline/alphasynth/core/audio/OggVorbisOneShotJob';
export { VorbisDecoder } from '@coderline/alphasynth/core/audio/ogg/VorbisDecoder';
export { SampleDecodeRequest } from '@coderline/alphasynth/core/audio/SampleDecodeRequest';
export { WavWriter } from '@coderline/alphasynth/core/audio/WavWriter';
export type { IPreset } from '@coderline/alphasynth/core/bank/IPreset';
export type { IModulator, IRegion } from '@coderline/alphasynth/core/bank/IRegion';
export type { ISampleData } from '@coderline/alphasynth/core/bank/ISampleData';
export type { ISoundBank } from '@coderline/alphasynth/core/bank/ISoundBank';
export { SynthHelper } from '@coderline/alphasynth/core/core/SynthHelper';
export {
    BankSelectMode,
    GeneratorType,
    InterpolationMode,
    LoopMode,
    SoundBankFormat
} from '@coderline/alphasynth/core/core/SynthTypes';
export { MetronomeConfig } from '@coderline/alphasynth/core/metronome/MetronomeConfig';
export type { ISynthesizer } from '@coderline/alphasynth/core/playback/ISynthesizer';
export { SynthConstants } from '@coderline/alphasynth/core/SynthConstants';
export { Sf2SoundBank } from '@coderline/alphasynth/core/soundfont/Sf2SoundBank';
export { Synthesizer } from '@coderline/alphasynth/core/synthesis/Synthesizer';
export type { AudioExportChunk } from '@coderline/alphasynth/player/AudioExportChunk';
export { AudioExporter, type AudioExporterTransport } from '@coderline/alphasynth/player/AudioExporter';
export { AudioExporterCore } from '@coderline/alphasynth/player/AudioExporterCore';
export type { AudioExportOptions } from '@coderline/alphasynth/player/AudioExportOptions';
export type { BackingTrackSyncPoint } from '@coderline/alphasynth/player/BackingTrackSyncPoint';
export { type CountInPlan, CountInPlanner } from '@coderline/alphasynth/player/CountInPlanner';
export { DecodeRequestPlanner } from '@coderline/alphasynth/player/DecodeRequestPlanner';
export {
    EventEmitter,
    EventEmitterOfT,
    type IEventEmitter,
    type IEventEmitterOfT
} from '@coderline/alphasynth/player/EventEmitter';
export { BankInfoEventArgs } from '@coderline/alphasynth/player/events/BankInfoEventArgs';
export { ExternalSeekEventArgs } from '@coderline/alphasynth/player/events/ExternalSeekEventArgs';
export { LoadFailedEventArgs } from '@coderline/alphasynth/player/events/LoadFailedEventArgs';
export { PlayerStateChangedEventArgs } from '@coderline/alphasynth/player/events/PlayerStateChangedEventArgs';
export { GmProgramNames } from '@coderline/alphasynth/player/GmProgramNames';
export type { ISynthAudioSink } from '@coderline/alphasynth/player/ISynthAudioSink';
export type { ISynthClock } from '@coderline/alphasynth/player/ISynthClock';
export type { ISynthOutput } from '@coderline/alphasynth/player/ISynthOutput';
export type { ISynthRendererOutput } from '@coderline/alphasynth/player/ISynthRendererOutput';
export type { ITickingClock } from '@coderline/alphasynth/player/ITickingClock';
export type { ITimelineClockInput } from '@coderline/alphasynth/player/ITimelineClockInput';
export { type ILogger, Logger } from '@coderline/alphasynth/player/Logger';
export { LogLevel } from '@coderline/alphasynth/player/LogLevel';
export { MediaClock, type MediaLine, MediaObservation } from '@coderline/alphasynth/player/MediaClock';
export { MediaClockInput } from '@coderline/alphasynth/player/MediaClockInput';
export { MediaLineAction, MediaLineFollower } from '@coderline/alphasynth/player/MediaLineFollower';
export type { MidiEventsListener } from '@coderline/alphasynth/player/MidiEventsListener';
export type { SerializedDecodeRequest } from '@coderline/alphasynth/player/MidiEventType';
export { MidiEventTypeCode, MidiEventTypeCodes } from '@coderline/alphasynth/player/MidiEventTypeCode';
export { MidiParser } from '@coderline/alphasynth/player/MidiParser';
export { MidiSequencer } from '@coderline/alphasynth/player/MidiSequencer';
export type { MidiEvent, MidiFile, MidiTempoEvent, MidiTimeSigEvent } from '@coderline/alphasynth/player/MidiTypes';
export { PlaybackTimeline, type PlaybackTimelineOutput } from '@coderline/alphasynth/player/PlaybackTimeline';
export { PlayedFramesClockInput } from '@coderline/alphasynth/player/PlayedFramesClockInput';
export { PlayedPart } from '@coderline/alphasynth/player/PlayedPart';
export { PlayerState } from '@coderline/alphasynth/player/PlayerState';
export { SyncPointMath } from '@coderline/alphasynth/player/SyncPointMath';
export type { SynthEvent } from '@coderline/alphasynth/player/SynthEvent';
export type { PlaybackPosition, PlaybackRange } from '@coderline/alphasynth/player/SynthPlayer';
export { SynthPlayer } from '@coderline/alphasynth/player/SynthPlayer';
export type { SynthWorkerOutput } from '@coderline/alphasynth/player/SynthWorkerHandler';
export { SynthWorkerHandler } from '@coderline/alphasynth/player/SynthWorkerHandler';
export type { AlphaSynthWorkerMessage } from '@coderline/alphasynth/player/SynthWorkerProtocol';
export { TickSampleConverter } from '@coderline/alphasynth/player/TickSampleConverter';
export { TimelinePlayerOutput } from '@coderline/alphasynth/player/TimelinePlayerOutput';
export { TransportAction } from '@coderline/alphasynth/player/TransportAction';
export { WallClockInput } from '@coderline/alphasynth/player/WallClockInput';
export type { WavExportConfigurator } from '@coderline/alphasynth/player/WavExporter';
export { WavExporter } from '@coderline/alphasynth/player/WavExporter';
export { AudioEngine } from '@coderline/alphasynth/webaudio/AudioEngine';
export { ConsoleLogger } from '@coderline/alphasynth/webaudio/ConsoleLogger';
export { PortAudioConsumer, type PortAudioConsumerStats } from '@coderline/alphasynth/webaudio/PortAudioConsumer';
export { type IChunkPort, PortAudioSink } from '@coderline/alphasynth/webaudio/PortAudioSink';
export { SynthProcessor } from '@coderline/alphasynth/webaudio/SynthProcessor';
export { SynthWorkerHost } from '@coderline/alphasynth/webaudio/SynthWorkerHost';
export {
    WebAudioOutput,
    type WebAudioOutputOptions,
    WebOutputMode,
    type WebTransportStats
} from '@coderline/alphasynth/webaudio/WebAudioOutput';
export { WebPlayerClock } from '@coderline/alphasynth/webaudio/WebPlayerClock';
export type {
    ISynthWorkerScope,
    WebTransportPortMessage,
    WebTransportSetupMessage,
    WebTransportStatsReply,
    WebWorkerInboundMessage,
    WebWorkerOutboundMessage
} from '@coderline/alphasynth/webaudio/WebTransportProtocol';

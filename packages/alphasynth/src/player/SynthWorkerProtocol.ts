import type { BankSelectMode, InterpolationMode } from '@coderline/alphasynth/core/core/SynthTypes';
import type { AudioExportChunk } from '@coderline/alphasynth/player/AudioExportChunk';
import type { AudioExportOptions } from '@coderline/alphasynth/player/AudioExportOptions';
import type { BackingTrackSyncPoint } from '@coderline/alphasynth/player/BackingTrackSyncPoint';
import type { LogLevel } from '@coderline/alphasynth/player/LogLevel';
import type { MediaLine } from '@coderline/alphasynth/player/MediaClock';
import type { SerializedDecodeRequest } from '@coderline/alphasynth/player/MidiEventType';
import type { MidiEvent, MidiTempoEvent, MidiTimeSigEvent } from '@coderline/alphasynth/player/MidiTypes';
import type { OneShotOptions } from '@coderline/alphasynth/player/OneShotOptions';
import type { PlayedPart } from '@coderline/alphasynth/player/PlayedPart';
import type { TransportAction } from '@coderline/alphasynth/player/TransportAction';

/**
 * The messages between a {@link SynthPlayer}, its {@link PlaybackTimeline} and the timeline's
 * renderer, a {@link SynthWorkerHandler} on the synthesis thread. Four directions use it: the
 * player's commands go to the timeline's host, which hands them to the timeline and, where they
 * concern rendering (mixer, sound fonts, one-shots, exports, the song and what is rendered
 * ahead), to the renderer; the host moves the renderer by transport commands or media lines;
 * the renderer reports what the output played and replies to sound-font, one-shot and export
 * messages; the timeline reports positions, events, state and ends to the player.
 *
 * Follows the alphaTab discriminated union pattern — all messages are
 * variants of a single type discriminated by the `cmd` field. Setting up
 * the audio transport is platform-specific and not part of this protocol
 * (web: `WebTransportProtocol`).
 *
 * @discriminated cmd alphasynth.
 *
 * @internal
 */
export type AlphaSynthWorkerMessage =
    // ─── player → host (control; the host routes to timeline and renderer) ──
    | { cmd: 'alphasynth.loadBank'; buffer: ArrayBuffer }
    | {
          cmd: 'alphasynth.loadMidi';
          events: MidiEvent[];
          tempoMap: MidiTempoEvent[];
          timeSigMap: MidiTimeSigEvent[];
          ticksPerBeat: number;
          durationTicks: number;
      }
    | { cmd: 'alphasynth.play' }
    | { cmd: 'alphasynth.pause' }
    | { cmd: 'alphasynth.stop' }
    | { cmd: 'alphasynth.seek'; tick: number }
    | { cmd: 'alphasynth.seekTime'; timeMs: number }
    | { cmd: 'alphasynth.setPlaybackRange'; startTick: number; endTick: number }
    | { cmd: 'alphasynth.setLoopEnabled'; enabled: boolean }
    | { cmd: 'alphasynth.setVolume'; channel: number; volume: number }
    // -1 = as in the song
    | { cmd: 'alphasynth.setProgram'; channel: number; program: number }
    | { cmd: 'alphasynth.setPan'; channel: number; pan: number }
    | { cmd: 'alphasynth.setMute'; channel: number; muted: boolean }
    | { cmd: 'alphasynth.setSolo'; channel: number; solo: boolean }
    | { cmd: 'alphasynth.setMetronome'; volume: number }
    | { cmd: 'alphasynth.setCountIn'; volume: number }
    | { cmd: 'alphasynth.setPortCount'; count: number }
    | { cmd: 'alphasynth.decodeSamples'; requests: SerializedDecodeRequest[] }
    | { cmd: 'alphasynth.setMasterVolume'; volume: number }
    | { cmd: 'alphasynth.setReverbType'; type: number }
    | { cmd: 'alphasynth.setChorusType'; type: number }
    | { cmd: 'alphasynth.setInterpolationMode'; mode: InterpolationMode }
    | { cmd: 'alphasynth.setBankSelectMode'; mode: BankSelectMode }
    | { cmd: 'alphasynth.setMasterTuning'; cents: number }
    | { cmd: 'alphasynth.applyTranspositionPitches'; pitches: Map<number, number> }
    | { cmd: 'alphasynth.setChannelTranspositionPitch'; channel: number; semitones: number }
    | { cmd: 'alphasynth.removeBank'; bankId: number }
    | { cmd: 'alphasynth.setPlaybackSpeed'; speed: number }
    | { cmd: 'alphasynth.resetChannelStates' }
    | { cmd: 'alphasynth.setLogLevel'; level: LogLevel }
    | { cmd: 'alphasynth.setMidiEventsFilter'; mask: Int32Array }
    | { cmd: 'alphasynth.destroy' }
    | {
          cmd: 'alphasynth.playOneShot';
          events: MidiEvent[];
          tempoMap: MidiTempoEvent[];
          timeSigMap: MidiTimeSigEvent[];
          ticksPerBeat: number;
          durationTicks: number;
          portCount: number;
          options: OneShotOptions;
      }
    | { cmd: 'alphasynth.releaseOneShot' }

    // ─── player → renderer (audio exporter) ──────────────────────────
    | {
          cmd: 'alphasynth.exporter.create';
          exporterId: number;
          options: AudioExportOptions;
          inheritBanks: boolean;
          events: MidiEvent[];
          tempoMap: MidiTempoEvent[];
          timeSigMap: MidiTimeSigEvent[];
          ticksPerBeat: number;
          durationTicks: number;
      }
    | { cmd: 'alphasynth.exporter.render'; exporterId: number; milliseconds: number }
    | { cmd: 'alphasynth.exporter.dispose'; exporterId: number }

    // ─── player → timeline (external-media sync) ────────────────────
    | { cmd: 'alphasynth.externalTimeUpdate'; timeMs: number }
    | { cmd: 'alphasynth.setBackingTrackDuration'; durationMs: number }
    | { cmd: 'alphasynth.updateSyncPoints'; syncPoints: BackingTrackSyncPoint[] }
    // ─── timeline's host → renderer (media line) ────────────────────
    // the line of the media the renderer plays the song with; the first one makes it follow
    // lines instead of transport commands
    | { cmd: 'alphasynth.mediaLine'; line: MediaLine }
    // stops following lines: the renderer fades out, idles at its position and takes transport
    // commands again
    | { cmd: 'alphasynth.followTransport' }
    // milliseconds between the output reporting frames as played and the listener hearing them
    | { cmd: 'alphasynth.setOutputLatency'; latencyMs: number }

    // ─── timeline's host → renderer (transport) ─────────────────────
    // a transport change of the timeline; `generation` counts the commands of the sender
    | { cmd: 'alphasynth.transport'; action: TransportAction; tick: number; generation: number }

    // ─── renderer → timeline's host (played frames) ─────────────────
    // `generation` is the one of the last transport command carried out; `frames` the frames
    // played since the last flush; `sample` the sample of the last played frame (see `part`);
    // `seams` the loop seams played since the command, `seamEndSample` the song sample the pass
    // before the last of them ended at; `periodic` whether the report carries a periodic position
    | {
          cmd: 'alphasynth.played';
          generation: number;
          part: PlayedPart;
          frames: number;
          sample: number;
          seams: number;
          seamEndSample: number;
          periodic: boolean;
      }
    // the count-in of the last play command is rendered; the song follows it seamlessly
    | { cmd: 'alphasynth.countInRendered'; generation: number }

    // ─── renderer → host and timeline → player ──────────────────────
    // `ready`, `destroyed` and `stateChanged` come from both; the sound-font replies from the
    // owner of the sound fonts (the renderer, or the timeline when it follows a media); the rest
    // from the timeline, except `oneShotStarted` from the renderer
    | { cmd: 'alphasynth.ready' }
    | { cmd: 'alphasynth.destroyed' }
    | { cmd: 'alphasynth.bankLoaded' }
    | { cmd: 'alphasynth.bankRemoved'; bankId: number }
    | { cmd: 'alphasynth.bankInfo'; bankId: number; name: string }
    | { cmd: 'alphasynth.soundFontLoadFailed'; message: string }
    | {
          cmd: 'alphasynth.midiLoaded';
          endTick: number;
          endTime: number;
          originalTempo: number;
          modifiedTempo: number;
      }
    | { cmd: 'alphasynth.midiLoadFailed'; message: string }
    | {
          cmd: 'alphasynth.positionUpdate';
          currentTick: number;
          currentTime: number;
          endTick: number;
          endTime: number;
          isSeek: boolean;
          originalTempo: number;
          modifiedTempo: number;
      }
    | { cmd: 'alphasynth.stateChanged'; isPlaying: boolean; stopped: boolean }
    | { cmd: 'alphasynth.finished' }
    | { cmd: 'alphasynth.externalSeek'; timeMs: number }
    | { cmd: 'alphasynth.countInFinished' }
    | { cmd: 'alphasynth.oneShotStarted'; durationMs: number }
    | { cmd: 'alphasynth.midiEventsPlayed'; events: MidiEvent[] }
    | { cmd: 'alphasynth.playbackRangeChanged'; startTick: number; endTick: number }

    // ─── renderer → player (audio exporter) ──────────────────────────
    | { cmd: 'alphasynth.exporter.created'; exporterId: number }
    | { cmd: 'alphasynth.exporter.rendered'; exporterId: number; chunk: AudioExportChunk | null }
    | { cmd: 'alphasynth.exporter.error'; exporterId: number; message: string };

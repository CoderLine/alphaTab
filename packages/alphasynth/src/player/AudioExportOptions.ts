import type { BankSelectMode } from '@coderline/alphasynth/core/core/SynthTypes';
import type { BackingTrackSyncPoint } from '@coderline/alphasynth/player/BackingTrackSyncPoint';
import type { PlaybackRange } from '@coderline/alphasynth/player/SynthPlayer';

/**
 * Options controlling offline audio export.
 *
 * Round-trips across the worker protocol, so every field uses a type allowed
 * in transpiled packages. All fields are required (no optional properties) to
 * keep the record shape stable across platforms. Callers that do not want a
 * given feature use the documented "off" value (empty maps, zero volumes,
 * `null` playback range, empty `soundFontBuffers`).
 *
 * @record
 *
 * @internal
 */
export interface AudioExportOptions {
    /** Output sample rate in Hz (e.g. 44100). */
    sampleRate: number;

    /**
     * Master volume multiplier applied via `Synthesizer.setMasterVolume` (14-bit
     * value in [0, 16383]).
     */
    masterVolume: number;

    /**
     * Metronome channel volume (linear; 0 = silent, 1 = unity). Applied via
     * `Synthesizer.setMetronomeVolume`.
     */
    metronomeVolume: number;

    /**
     * Per-channel mix volume overrides (linear; 1 = unity). Only entries present
     * in the map are applied; other channels keep their synthesizer default.
     */
    channelVolume: Map<number, number>;

    /** Per-channel program (0–127) played instead of the bank and program of the song. */
    channelProgram: Map<number, number>;

    /** Per-channel pan (CC10, 0–127) played instead of the pan of the song. */
    channelPan: Map<number, number>;

    /**
     * Per-channel key shift in semitones (the song layer of
     * `SynthPlayer.applyTranspositionPitches`). Only entries present in the
     * map are applied; other channels keep zero transposition.
     */
    channelTransposition: Map<number, number>;

    /**
     * Tick-based subset of the song to render. `null` renders the entire song.
     */
    playbackRange: PlaybackRange | null;

    /**
     * Number of MIDI ports (each port = 16 channels). `portCount = 1` matches
     * `Synthesizer`'s default.
     */
    portCount: number;

    /**
     * Sound bank buffers supplied by the caller. When non-empty, the worker
     * transfers the buffers across `postMessage` (caller loses references) and
     * loads them into the exporter's isolated `Synthesizer`. When empty, the
     * worker attempts to inherit banks from the live synth (see
     * `SynthWorkerHandler` "inherit path"). Supplied buffers always win.
     */
    soundFontBuffers: Array<ArrayBuffer>;

    /**
     * Playback speed multiplier applied to the isolated exporter's sequencer.
     * `1.0` renders at the MIDI's native tempo; values greater than 1.0
     * compress song-time into less real-time (faster render, shorter output);
     * values less than 1.0 stretch song-time (slower render, longer output).
     *
     * Clamped to `[SynthConstants.MinPlaybackSpeed, MaxPlaybackSpeed]` by
     * `MidiSequencer.setPlaybackSpeed`. Speed scales event timing only; the
     * pitch of sustained notes is unchanged at every speed.
     */
    playbackSpeed: number;

    /**
     * Global reverb preset index forwarded via `Synthesizer.setReverbType` so
     * the isolated exporter matches the live-synth setting. Integer GS reverb
     * type (-1 = off, 0–7 = named type). Callers that mirror the live synth
     * should pass the live value so exported audio carries the same reverb
     * character as playback.
     */
    reverbType: number;

    /**
     * Global chorus preset index forwarded via `Synthesizer.setChorusType` so
     * the isolated exporter matches the live-synth setting. Integer GS chorus
     * type (-1 = off, 0–7 = named type). Callers that mirror the live synth
     * should pass the live value so exported audio carries the same chorus
     * character as playback.
     */
    chorusType: number;

    /**
     * Global tuning offset in cents forwarded via
     * `Synthesizer.setMasterTuning`. GS SysEx Master Tuning semantic: `0` =
     * no offset, positive = tune up, negative = tune down. Applied to every
     * voice at synthesis time so exported audio inherits the same pitch
     * offset as the live synth.
     */
    masterTuning: number;

    /**
     * How the isolated exporter's synthesizer combines CC0 and CC32 into SF2 banks
     * (`Synthesizer.setBankSelectMode`); callers mirroring the live synth pass its mode.
     */
    bankSelectMode: BankSelectMode;

    /**
     * Backing-track sync points. When non-empty the export follows the backing
     * track's timeline (alphaTab `AudioExportOptions.useSyncPoints`): the song
     * speed is recomputed per render block so the song position tracks the
     * sync-point map, chunk times are backing-track times, and the total
     * duration ends at the last sync point plus the remaining ticks at its
     * `syncBpm`. Combined with `playbackSpeed`, the export clock runs
     * `playbackSpeed` times faster than the backing-track clock. Empty = the
     * export follows the sheet's own timing.
     */
    syncPoints: Array<BackingTrackSyncPoint>;
}

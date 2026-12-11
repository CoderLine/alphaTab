import type { IOggVorbisDecoder } from '@coderline/alphasynth/core/audio/IOggVorbisDecoder';
import type { SampleDecodeRequest } from '@coderline/alphasynth/core/audio/SampleDecodeRequest';
import type { BankSelectMode, InterpolationMode } from '@coderline/alphasynth/core/core/SynthTypes';
import type { SoundBankInfo } from '@coderline/alphasynth/core/playback/SoundBankInfo';

/**
 * Public API for the SF2 synthesizer engine.
 *
 * `ISynthesizer` is the single entry point callers use to load sound banks,
 * send MIDI events, and pull rendered audio. The engine is synchronous and
 * pull-based: call `synthesize` to fill an interleaved stereo `Float32Array`
 * with the next N frames of audio.
 *
 * Typical lifecycle:
 * 1. Construct a `Synthesizer` at the desired sample rate.
 * 2. Call `loadSoundBank` with a parsed SF2/SF3 `ArrayBuffer`.
 * 3. Send MIDI events via `noteOn` / `noteOff` / `controlChange` etc.
 * 4. Call `synthesize` in a tight loop to generate audio frames.
 * 5. Call `destroy` when done to release bank fresources.
 *
 * @internal
 */
export interface ISynthesizer {
    /** Host audio engine sample rate in Hz. Set at construction; never changes. */
    readonly sampleRate: number;

    /** Number of voices currently sounding. Useful for monitoring engine load. */
    readonly activeVoiceCount: number;

    /** Current capacity of the voice pool (free + active). Grows dynamically from DefaultVoicePoolSize up to VoicePoolHardMax. */
    readonly voicePoolSize: number;

    /**
     * Current number of MIDI ports; each port provides 16 channels
     * (channel indices 0–portCount×16−1). Channel 9 within each port
     * (indices 9, 25, 41, …) is always the GM percussion channel.
     *
     * Assigning a new value kills all active voices, resets the effects chain,
     * and rebuilds the channel and program arrays. Safe to call between
     * `synthesize` calls; never assign during a render call. Clamped to ≥ 1.
     */
    portCount: number;

    /**
     * Parses an SF2 or SF3 `ArrayBuffer` and registers it as the active sound
     * bank. Multiple banks may be loaded; the most-recently-loaded bank takes
     * preset-lookup precedence inside `SoundBankManager`.
     *
     * @param buffer Raw bytes of the `.sf2` or `.sf3` file.
     * @returns Metadata (bankId + name) of the loaded bank.
     * @throws Error if the buffer is not a valid RIFF/sfbk file.
     */
    loadSoundBank(buffer: ArrayBuffer): SoundBankInfo;

    /**
     * Removes a previously loaded sound bank by its ID.
     * Does not affect voices already sounding; they will continue using their
     * cached sample data until they naturally release.
     *
     * @param bankId The `ISoundBank.bankId` of the bank to remove.
     */
    removeSoundBank(bankId: number): void;

    /**
     * Triggers a note on the given MIDI channel.
     *
     * Resolves the current bank/program to a preset, finds all key/velocity
     * matching regions, and allocates one voice per region. A velocity of 0 is
     * treated as a note-off per the MIDI specification. Voices for any exclusive
     * class matching regions on the same channel are killed before the new
     * voices start (SF2 §8.1.3 gen 57).
     *
     * @param channel MIDI channel index (0–portCount×16−1; channel 9 per port = percussion).
     * @param key     MIDI key number (0–127).
     * @param velocity MIDI velocity (1–127; 0 = note-off).
     */
    noteOn(channel: number, key: number, velocity: number): void;

    /**
     * Releases a sounding note.
     *
     * If the sustain pedal (CC64 ≥ 64) is active on the channel, voices are
     * marked `sustained` instead of being released immediately. They will be
     * released when CC64 drops below 64.
     *
     * @param channel MIDI channel index (0–portCount×16−1).
     * @param key     MIDI key number (0–127).
     */
    noteOff(channel: number, key: number): void;

    /**
     * Delivers a MIDI Control Change message to the specified channel.
     *
     * Special cases handled by the synthesizer layer (beyond what `Channel`
     * tracks internally):
     * - CC64 fall (sustain off): releases all sustained voices on the channel.
     * - CC120 (All Sound Off): kills all voices on the channel immediately.
     * - CC123 (All Notes Off): releases all voices on the channel.
     *
     * @param channel MIDI channel index (0–portCount×16−1).
     * @param cc      CC number (0–127).
     * @param value   CC value (0–127).
     */
    controlChange(channel: number, cc: number, value: number): void;

    /**
     * Sends a pitch-bend wheel event to the specified channel.
     *
     * Updates `Channel.pitchBend` and immediately propagates `perNoteBendCents`
     * to all active voices on the channel so that the change takes effect in the
     * next render block.
     *
     * @param channel MIDI channel index (0–portCount×16−1).
     * @param value   14-bit bend value (0–16383; 8192 = centre, no bend).
     */
    pitchBend(channel: number, value: number): void;

    /**
     * Sets the per-note pitch bend of one key on a channel. It adds to the channel pitch bend for every
     * voice of that key, including releasing ones, and for later `noteOn`s of the key until that key
     * receives a `noteOff`, All Sound Off, All Notes Off or a controller reset.
     *
     * @param channel MIDI channel index (0–portCount×16−1).
     * @param key     MIDI key (0–127).
     * @param value   Bend in 14-bit wheel units, fractions allowed (0–16384; 8192 = centre, no bend). Scaled by the channel bend range.
     */
    noteBend(channel: number, key: number, value: number): void;

    /**
     * Selects a MIDI program (instrument patch) for the channel.
     *
     * The new program takes effect on the next `noteOn` call. Does not affect
     * voices that are already sounding.
     *
     * @param channel MIDI channel index (0–portCount×16−1).
     * @param program MIDI program number (0–127).
     */
    programChange(channel: number, program: number): void;

    /**
     * Delivers a MIDI channel pressure (aftertouch) message.
     *
     * Updates `Channel.channelPressure`; read by `ModulatorProcessor` for
     * default modulator #3 (channel pressure → VibLfoToPitch depth).
     *
     * @param channel MIDI channel index (0–portCount×16−1).
     * @param pressure Pressure value (0–127).
     */
    channelPressure(channel: number, pressure: number): void;

    /**
     * Sets or clears percussion mode for a channel. When percussion mode is
     * active, the channel routes to bank 128 regardless of CC0.
     *
     * Triggered by GS SysEx "Use for Rhythm Part" (F0 41 10 42 12 40 1X 15 YY).
     *
     * @param channel       MIDI channel index (0–portCount×16−1).
     * @param isPercussion  True to route to percussion bank 128; false for melodic.
     */
    setPercussionMode(channel: number, isPercussion: boolean): void;

    /**
     * Resets the synthesizer to GM (General MIDI) defaults.
     *
     * Kills all voices, resets all channels to GM CC defaults, sets channel 9
     * (per port) to percussion and all others to melodic.
     * Triggered by GM System On SysEx (F0 7E 7F 09 01 F7).
     */
    resetGm(): void;

    /**
     * Resets the synthesizer to GS (General Standard) defaults.
     *
     * Same as GM reset — channel 9 percussion, all others melodic.
     * Triggered by GS Reset SysEx (F0 41 10 42 12 40 00 7F 00 41 F7).
     */
    resetGs(): void;

    /**
     * Sets the global master volume.
     *
     * Input is in the same 14-bit units as SysEx Universal Real-Time Master
     * Volume (F0 7F 7F 04 01 LL MM F7): 16383 = unity gain (1.0×). Unlike
     * the strict SysEx specification, the setter accepts values above 16383
     * to provide a boost path — the final gain is clamped to `[0, 3.0]`
     * (matching alphaTab's `masterVolume` range). 32766 ≈ 2.0× gain,
     * 49149 ≈ 3.0× gain. Values above 49149 saturate at 3.0×.
     *
     * @param volume 0–49149. Maps linearly to gain 0–3.0; clamped at both ends.
     */
    setMasterVolume(volume: number): void;

    /**
     * Sets the global master tuning offset in cents from GS SysEx.
     *
     * Triggered by GS Master Tuning SysEx (address 40 00 00/01).
     * The offset is added to every voice's pitch each render block.
     *
     * @param cents Tuning offset in cents (±100).
     */
    setMasterTuning(cents: number): void;

    /**
     * Sets the global master key shift (transposition) from GS SysEx.
     *
     * Triggered by GS Master Key Shift SysEx (address 40 00 05).
     * The shift is added to every voice's pitch each render block.
     *
     * @param semitones Transposition in semitones (−24 to +24).
     */
    setMasterKeyShift(semitones: number): void;

    /**
     * Selects the sample interpolation quality for notes started after the call; sounding voices
     * keep their mode. The cost of `Cubic` over `Linear` is a per-sample 4-tap read.
     *
     * @param mode The interpolation mode.
     */
    setInterpolationMode(mode: InterpolationMode): void;

    /**
     * Selects how CC0 and CC32 of melodic channels combine into the SF2 bank number for notes started
     * after the call; sounding voices keep their preset. The mode survives GM/GS resets. Default `Gs`.
     *
     * @param mode The bank select mode.
     */
    setBankSelectMode(mode: BankSelectMode): void;

    /**
     * Host-level reverb selection (0–7 = GS reverb type, -1 = off).
     *
     * -1 bypasses the reverb until the host selects a type again; the bypass
     * survives GM/GS resets and {@link applyReverbTypeSysEx}. With reverb and
     * chorus both off the delay send bus is bypassed as well.
     *
     * @param type GS reverb type (-1 = off, 0–7).
     */
    setReverbType(type: number): void;

    /**
     * Host-level chorus selection (0–7 = GS chorus type, -1 = off); see
     * {@link setReverbType} for the bypass semantics.
     *
     * @param type GS chorus type (-1 = off, 0–7).
     */
    setChorusType(type: number): void;

    /**
     * Applies a reverb type carried by MIDI content (GS SysEx address
     * `40 01 30`). Ignored while the host has the reverb off.
     *
     * @param type GS reverb type (0–7).
     */
    applyReverbTypeSysEx(type: number): void;

    /**
     * Applies a chorus type carried by MIDI content (GS SysEx address
     * `40 01 38`). Ignored while the host has the chorus off.
     *
     * @param type GS chorus type (0–7).
     */
    applyChorusTypeSysEx(type: number): void;

    /**
     * Renders the next audio frames into an interleaved stereo `Float32Array`.
     *
     * The buffer length must be an even number (2 samples per frame: left then
     * right). Processing occurs in `SynthConstants.ControlBlockSize` (64-sample)
     * blocks: scratch L/R buffers are zeroed, active voices write into them, and
     * the result is interleaved into `output`. Voices whose envelopes or
     * oscillators have finished are released back to the pool automatically.
     *
     * @param output Pre-allocated interleaved stereo buffer (`length = frames × 2`).
     */
    synthesize(output: Float32Array): void;

    /**
     * Kills all active voices and resets all MIDI channels to GM defaults.
     * Loaded sound banks are not affected; call `destroy` to unload them.
     */
    reset(): void;

    /**
     * Decodes OGG/Vorbis sample data for the preset identified by `request`
     * across all loaded sound banks. No-op for SF2 banks.
     *
     * Call this after `loadSoundBank` for SF3 files before playing any notes.
     * Decoding is synchronous; samples are available immediately after return.
     *
     * @param request Identifies the preset and optionally which MIDI keys to decode.
     * @param decoder OGG/Vorbis decoder implementation supplied by the host.
     */
    decodeSamples(request: SampleDecodeRequest, decoder: IOggVorbisDecoder): void;

    /**
     * Sets the DAW-level output gain for a channel, applied on top of MIDI CC7
     * and CC11. A value of 1.0 is unity gain; 0.0 is silence. Clamped to [0, ∞).
     *
     * @param channel MIDI channel index (0–portCount×16−1).
     * @param volume  Linear gain factor.
     */
    setMixVolume(channel: number, volume: number): void;

    /**
     * Mutes or un-mutes a channel. When muted, voices advance their DSP state
     * but produce no audio (seamless unmute, no discontinuity).
     *
     * @param channel MIDI channel index (0–portCount×16−1).
     * @param muted   True to mute; false to un-mute.
     */
    setMute(channel: number, muted: boolean): void;

    /**
     * Enables or disables solo for a channel. When any channel is soloed only
     * soloed channels are audible. Solo is independent of mute.
     *
     * @param channel MIDI channel index (0–portCount×16−1).
     * @param solo    True to solo; false to un-solo.
     */
    setSolo(channel: number, solo: boolean): void;

    /**
     * Sets the DAW-level transposition for a channel in semitones. Added to
     * the pitch bend calculation alongside RPN coarse/fine tuning. Preserved
     * across `resetControllers()`, like `setMixVolume` and `setMute`.
     *
     * @param channel    MIDI channel index (0–portCount×16−1).
     * @param semitones  Transposition in semitones (typically −24 to +24).
     */
    setTranspose(channel: number, semitones: number): void;

    /**
     * Immediately kills all active voices and resets channel CC state to GM
     * defaults. Intended for sequencer seek: use before restarting playback from
     * a new position. Unlike `reset`, loaded program numbers are preserved.
     */
    resetForSeek(): void;

    /**
     * Kills all voices, resets channels, and destroys all loaded sound banks.
     * The synthesizer must not be used after this call.
     */
    destroy(): void;

    /**
     * Begin a linear gain ramp from the current master-gain level to `target`
     * over `durationSamples` samples. The ramp is applied sample-by-sample inside
     * each `synthesize` call. If a ramp is already in progress it is overridden
     * immediately, starting from the current instantaneous gain value.
     * Pass `durationSamples = 0` to snap to `target` immediately.
     *
     * @param target          Linear gain to ramp towards (0.0 = silence, 1.0 = unity).
     * @param durationSamples Number of samples over which to complete the ramp.
     */
    startMasterRamp(target: number, durationSamples: number): void;

    /**
     * True when no gain ramp is in progress or the most recent ramp has reached
     * its target. Use this from the audio loop to detect when a fade-out is
     * complete and it is safe to pause the sequencer.
     */
    readonly isMasterRampComplete: boolean;

    // ─── Metronome API ────────────────────────────────────────────────────────

    /**
     * Set tempo directly from a MIDI meta event FF 51 value.
     *
     * Called at startup and whenever a tempo meta event is encountered in the
     * MIDI stream. Does not reset the beat-clock accumulator, so mid-song tempo
     * changes remain phase-continuous.
     *
     * @param microsecondsPerQuarterNote MIDI tempo. 500 000 = 120 BPM.
     */
    setTempo(microsecondsPerQuarterNote: number): void;

    /**
     * Set time signature directly from MIDI meta event FF 58 values.
     *
     * The synth derives metronome beat spacing from `numerator` and
     * `denominatorExp`. Resets the beat-in-bar counter to 0 and refreshes
     * the default accent pattern when `numerator` changes.
     *
     * @param numerator                     Beats per bar (e.g. 4, 3, 6).
     * @param denominatorExp                Power-of-2 denominator exponent from
     *                                      MIDI: 0=whole, 1=half, 2=quarter,
     *                                      3=eighth. Actual denominator = 2^exp.
     * @param clocksPerClick                MIDI clocks per metronome click
     *                                      (from FF 58). Standard: 24 = quarter.
     * @param thirtySecondNotesPerQuarter   From FF 58, usually 8.
     */
    setTimeSignature(
        numerator: number,
        denominatorExp: number,
        clocksPerClick: number,
        thirtySecondNotesPerQuarter: number
    ): void;

    /**
     * Set the metronome accent pattern. Called separately from `setTimeSignature`
     * because accent patterns are a UI/host concern, not part of MIDI.
     *
     * Length must match the current time-signature numerator.
     * Values: 3 = strong, 2 = medium, 1 = weak.
     * If not called, a default pattern is used (strong on beat 1, weak on rest).
     *
     * @param accentPattern Per-beat accent levels; length = current `beatsPerBar`.
     */
    setMetronomeAccentPattern(accentPattern: Int32Array): void;

    /**
     * Set metronome output volume. 0.0 = disabled (metronome channel silent).
     * 1.0 = unity gain.
     *
     * @param volume Linear gain factor (0.0–∞).
     */
    setMetronomeVolume(volume: number): void;

    /**
     * Fire a single metronome beat on the virtual percussion channel.
     *
     * Called by the sequencer when a pre-computed `MetronomeClick` event is
     * dispatched during playback. Looks up percussion bank 128 / program 0
     * and allocates one voice per matching region on the metronome channel.
     * No-op when the metronome channel volume is 0 or no bank is loaded.
     *
     * @param key      MIDI percussion key (default: 33 = Metronome Click).
     * @param velocity MIDI velocity (0–127).
     */
    triggerMetronomeBeat(key: number, velocity: number): void;

    /**
     * Set the count-in click volume. Stored for use by the worker handler's
     * playlist-style count-in; the synthesizer itself no longer runs an
     * autonomous count-in beat clock.
     *
     * @param volume Linear gain factor (0.0–∞). 0.0 = disabled.
     */
    setCountInVolume(volume: number): void;

    /**
     * Reset the metronome beat position to beat 1 of bar 1.
     *
     * Call when playback starts or after a sequencer seek so that the first
     * metronome click aligns with the new playback position.
     */
    resetMetronomePosition(): void;
}

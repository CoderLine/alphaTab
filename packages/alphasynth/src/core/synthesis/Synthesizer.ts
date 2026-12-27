import type { IOggVorbisDecoder } from '@coderline/alphasynth/core/audio/IOggVorbisDecoder';
import { SampleDecodeRequest } from '@coderline/alphasynth/core/audio/SampleDecodeRequest';
import type { IRegion } from '@coderline/alphasynth/core/bank/IRegion';
import { SoundBankManager } from '@coderline/alphasynth/core/bank/SoundBankManager';
import { BankSelectMode, GeneratorType, InterpolationMode } from '@coderline/alphasynth/core/core/SynthTypes';
import { EffectsChain } from '@coderline/alphasynth/core/effects/EffectsChain';
import { CountInController } from '@coderline/alphasynth/core/metronome/CountInController';
import { MetronomeGenerator } from '@coderline/alphasynth/core/metronome/MetronomeGenerator';
import type { ISynthesizer } from '@coderline/alphasynth/core/playback/ISynthesizer';
import type { SoundBankInfo } from '@coderline/alphasynth/core/playback/SoundBankInfo';
import { SynthConstants } from '@coderline/alphasynth/core/SynthConstants';
import { Sf2SoundBank } from '@coderline/alphasynth/core/soundfont/Sf2SoundBank';
import { Channel } from '@coderline/alphasynth/core/synthesis/Channel';
import type { Voice } from '@coderline/alphasynth/core/synthesis/Voice';
import { VoicePool } from '@coderline/alphasynth/core/synthesis/VoicePool';

/**
 * Main SF2/GM synthesizer engine implementing `ISynthesizer`.
 *
 * Manages `portCount × 16` MIDI `Channel` objects, a `VoicePool`, and a
 * `SoundBankManager`. MIDI events are routed to channels and voices; audio is
 * rendered in `SynthConstants.ControlBlockSize` (64-sample) blocks into
 * interleaved stereo `Float32Array` output via `synthesize`.
 *
 * All DSP state is pre-allocated at construction time; the hot-path methods
 * (`synthesize`) perform zero heap allocations.
 *
 * @internal
 */
export class Synthesizer implements ISynthesizer {
    /** Host audio sample rate in Hz; set at construction and never mutated. */
    readonly sampleRate: number;

    /** Number of voices currently sounding. Delegates to the voice pool's active count. */
    get activeVoiceCount(): number {
        return this._pool.activeCount;
    }

    /** Current capacity of the voice pool (free + active). Delegates to the voice pool's total count. */
    get voicePoolSize(): number {
        return this._pool.totalCount;
    }

    private _portCount: number = 1;
    private _channelCount: number = SynthConstants.MidiChannelsPerPort;
    /**
     * Channel index reserved for metronome voices; always one beyond the last MIDI channel
     * (`_channelCount`). Updated whenever `portCount` is set.
     */
    private _metronomeChannelIndex: number = SynthConstants.MidiChannelsPerPort;

    /**
     * Current number of MIDI ports; each port provides 16 channels.
     *
     * Assigning a new value kills all active voices, resets the effects chain,
     * and rebuilds the channel and program arrays so that the total channel range
     * becomes `0 … portCount×16−1`. The channels in both ranges keep their mix
     * controls (`mixVolume`, `muted`, `solo`, `transposeSemitones`), as a
     * controller reset does. Safe to call between `synthesize` calls; never
     * assign during a render call.
     *
     * The value is clamped to ≥ 1.
     */
    get portCount(): number {
        return this._portCount;
    }

    set portCount(count: number) {
        const n = count < 1 ? 1 : count;
        const previous = this._channels;
        const previousCount = this._channelCount;
        this._portCount = n;
        this._channelCount = n * SynthConstants.MidiChannelsPerPort;
        this._metronomeChannelIndex = this._channelCount;

        this._pool.forEachActive((v: Voice) => {
            this._pool.release(v);
        });
        this._effectsChain.reset();
        this._countInController.reset();
        this._metronomeGenerator.resetPosition();
        this._countInGenerator.resetPosition();

        this._channels = new Array<Channel>(this._channelCount + 1);
        for (let i = 0; i <= this._channelCount; i++) {
            const channel = new Channel(i);
            if (i < this._channelCount && i < previousCount) {
                const kept = previous[i];
                channel.mixVolume = kept.mixVolume;
                channel.programOverride = kept.programOverride;
                channel.panOverride = kept.panOverride;
                channel.muted = kept.muted;
                channel.solo = kept.solo;
                channel.transposeSemitones = kept.transposeSemitones;
            }
            this._channels[i] = channel;
        }
        this._initPercussionDefaults();
        // Metronome channel starts silent; the host calls setMetronomeVolume to enable.
        this._channels[this._metronomeChannelIndex].mixVolume = 0;
        this._programs = new Int32Array(this._channelCount);
    }

    /** @internal */
    public _channels: Array<Channel>;
    /**
     * Current MIDI program number (0–127) for each channel.
     * Updated by `programChange`; read during `noteOn` for preset lookup.
     */
    private _programs: Int32Array;
    private readonly _pool: VoicePool;
    /** Interpolation applied to voices started from now on. */
    private _interpolationMode: InterpolationMode = InterpolationMode.Linear;
    private _bankSelectMode: BankSelectMode = BankSelectMode.Gs;
    private _bankManager: SoundBankManager;
    /** False once {@link shareSoundBanks} made this synthesizer use the banks of another one. */
    private _ownsBanks: boolean = true;
    /**
     * Scratch array reused by `noteOn` for `IPreset.findRegions` output.
     * Cleared (length reset to 0) before each call; no allocation in steady state.
     */
    private readonly _tempRegions: Array<IRegion>;
    private static readonly _undecodedNoteCapacity: number = 64;
    /**
     * Distinct notes dropped because a zone's sample was not decoded, as pairs of
     * (preset bank × 128 + program, key × 128 + velocity); filled on the render path without allocation.
     */
    private readonly _undecodedNotes: Int32Array = new Int32Array(Synthesizer._undecodedNoteCapacity * 2);
    private _undecodedNoteCount: number = 0;
    /** Per-block left-channel scratch buffer of length `ControlBlockSize`. */
    private readonly _scratchLeft: Float32Array;
    /** Per-block right-channel scratch buffer of length `ControlBlockSize`. */
    private readonly _scratchRight: Float32Array;
    /** Per-block reverb send accumulation buffer (left channel). Zeroed at the start of each block. */
    private readonly _reverbLeft: Float32Array;
    /** Per-block reverb send accumulation buffer (right channel). */
    private readonly _reverbRight: Float32Array;
    /** Per-block chorus send accumulation buffer (left channel). Zeroed at the start of each block. */
    private readonly _chorusLeft: Float32Array;
    /** Per-block chorus send accumulation buffer (right channel). */
    private readonly _chorusRight: Float32Array;
    /** Per-block delay send accumulation buffer (left channel). Zeroed at the start of each block. */
    private readonly _delayLeft: Float32Array;
    /** Per-block delay send accumulation buffer (right channel). */
    private readonly _delayRight: Float32Array;
    /**
     * Reverb, chorus, and delay send-effect processor; mixed into dry output each block.
     * @internal
     */
    public readonly _effectsChain: EffectsChain;
    /**
     * Block size for the current render iteration; written before each
     * `forEachActive` call so `_renderVoiceCallback` can read it without
     * closing over a loop-local variable (zero-alloc requirement).
     */
    private _currentBlockCount: int32 = 0;
    /**
     * Pre-allocated render callback passed to `forEachActive` during `synthesize`.
     * Storing it as a field avoids creating a new closure object per block.
     */
    private readonly _renderVoiceCallback: (v: Voice) => void;

    /**
     * True when at least one channel has `solo = true`. Recomputed once per
     * `synthesize` call by `_updateSoloState` so that all voices in the same
     * block see the same solo snapshot.
     */
    private _anySolo: boolean = false;

    // ─── Master-gain ramp state ───────────────────────────────────────────────
    /** Current instantaneous master output gain (linear, 0.0–1.0). */
    /**
     * Global master volume applied on top of `_masterGain` during the
     * interleave step in `synthesize`. Driven by {@link setMasterVolume};
     * clamped to `[0, 3.0]`. 1.0 = SysEx-spec unity, values above 1.0 are a
     * boost path matching alphaTab's `masterVolume` range.
     */
    private _sysexMasterVolume: number = 1.0;
    /** Master volume at the end of the last rendered block; negative when the next block starts without a glide. */
    private _renderedMasterVolume: number = -1;
    /**
     * Global master tuning offset in cents from GS SysEx (address 40 00 00/01).
     * Added to every voice's pitch via `perNoteBendCents` each render block.
     * @internal
     */
    public _masterTuningCents: number = 0;
    /**
     * Global master key shift in cents from GS SysEx (address 40 00 05).
     * Added to every voice's pitch via `perNoteBendCents` each render block.
     * @internal
     */
    public _masterKeyShiftCents: number = 0;
    private _masterGain: number = 1.0;
    /** Target gain that the ramp is heading towards. */
    private _masterGainTarget: number = 1.0;
    /** Per-sample delta added to `_masterGain` each sample while ramping. */
    private _masterGainStep: number = 0.0;
    /** Remaining samples in the current ramp; 0 when no ramp is active. */
    private _masterGainSamplesLeft: number = 0;

    /** Beat-clock that tracks sample position and accent pattern for the regular metronome. */
    private readonly _metronomeGenerator: MetronomeGenerator;
    /** Dedicated beat-clock for count-in clicks, independent of the regular metronome. */
    private readonly _countInGenerator: MetronomeGenerator;
    /** State machine that counts down the requested number of count-in beats. */
    private readonly _countInController: CountInController;
    /** Stored metronome volume; applied to the metronome channel when count-in is not active. */
    private _metronomeVolume: number = 0;
    /** Stored count-in volume; applied to the metronome channel while count-in is active. */
    private _countInVolume: number = 0;
    /**
     * Pre-allocated beat-trigger callback registered with both metronome generators.
     * Invoked each time a beat fires to allocate a percussion voice on the
     * metronome channel. Stored as a field to avoid closure allocation.
     */
    private readonly _metronomeBeatCallback: (key: number, velocity: number) => void;

    /**
     * @param sampleRate Host audio sample rate in Hz. Defaults to
     *   `SynthConstants.DefaultSampleRate` (44100 Hz).
     */
    constructor(sampleRate: number = SynthConstants.DefaultSampleRate) {
        this.sampleRate = sampleRate;
        // 16 standard MIDI channels (1 port) + 1 virtual metronome channel (index 16).
        this._channels = new Array<Channel>(SynthConstants.MidiChannelsPerPort + 1);
        for (let i = 0; i <= SynthConstants.MidiChannelsPerPort; i++) {
            this._channels[i] = new Channel(i);
        }
        this._metronomeGenerator = new MetronomeGenerator(sampleRate);
        this._countInGenerator = new MetronomeGenerator(sampleRate);
        this._countInController = new CountInController();
        // Pre-allocate the beat callback to avoid closure allocation in the hot path.
        this._metronomeBeatCallback = (key: number, velocity: number) => {
            this.triggerMetronomeBeat(key, velocity);
        };
        // Regular metronome: beats arrive from the sequencer via triggerMetronomeBeat;
        // processBlock is never called on it. No count-in controller needed.
        this._metronomeGenerator.setOnBeat(this._metronomeBeatCallback);
        this._metronomeGenerator.setTempo(500_000, sampleRate);
        this._metronomeGenerator.setTimeSignature(4, 2, sampleRate);
        // Count-in generator: autonomous beat clock with its own volume gate.
        this._countInGenerator.setOnBeat(this._metronomeBeatCallback);
        this._countInGenerator.setCountIn(this._countInController);
        this._countInGenerator.setTempo(500_000, sampleRate);
        this._countInGenerator.setTimeSignature(4, 2, sampleRate);
        this._initPercussionDefaults();
        // Metronome channel starts silent; the host calls setMetronomeVolume to enable.
        this._channels[this._metronomeChannelIndex].mixVolume = 0;

        this._programs = new Int32Array(SynthConstants.MidiChannelsPerPort);
        this._pool = new VoicePool(SynthConstants.DefaultVoicePoolSize);
        this._bankManager = new SoundBankManager();
        this._tempRegions = new Array<IRegion>(64);
        while (this._tempRegions.length > 0) {
            this._tempRegions.pop();
        }
        this._scratchLeft = new Float32Array(SynthConstants.ControlBlockSize);
        this._scratchRight = new Float32Array(SynthConstants.ControlBlockSize);
        this._reverbLeft = new Float32Array(SynthConstants.ControlBlockSize);
        this._reverbRight = new Float32Array(SynthConstants.ControlBlockSize);
        this._chorusLeft = new Float32Array(SynthConstants.ControlBlockSize);
        this._chorusRight = new Float32Array(SynthConstants.ControlBlockSize);
        this._delayLeft = new Float32Array(SynthConstants.ControlBlockSize);
        this._delayRight = new Float32Array(SynthConstants.ControlBlockSize);
        this._effectsChain = new EffectsChain(sampleRate);
        this._renderVoiceCallback = (v: Voice) => {
            v.silentMode = !this._isChannelAudible(v.channel);
            v.reverbBusActive = this._effectsChain.reverbEnabled;
            v.chorusBusActive = this._effectsChain.chorusEnabled;
            v.perNoteBendCents = this._voiceBendCents(v) + this._masterTuningCents + this._masterKeyShiftCents;
            v.processBlock(
                this._scratchLeft,
                this._scratchRight,
                this._reverbLeft,
                this._reverbRight,
                this._chorusLeft,
                this._chorusRight,
                this._delayLeft,
                this._delayRight,
                0,
                this._currentBlockCount
            );
            if (!v.isActive) {
                this._pool.release(v);
            }
        };
    }

    /**
     * Parses an SF2/SF3 `ArrayBuffer` and registers it in the `SoundBankManager`.
     * Multiple banks can be loaded; later banks win preset-lookup precedence.
     *
     * @param buffer Raw bytes of the `.sf2` or `.sf3` file.
     * @throws Error if the buffer is not a valid RIFF/sfbk file.
     */
    loadSoundBank(buffer: ArrayBuffer): SoundBankInfo {
        const bank = Sf2SoundBank.load(buffer);
        this._bankManager.addBank(bank);
        return { bankId: bank.bankId, name: bank.name };
    }

    /** Whether the loaded bank `bankId` is an SF3 bank whose samples need an OGG/Vorbis decoder. */
    isSf3Bank(bankId: number): boolean {
        return this._bankManager.isSf3(bankId);
    }

    removeSoundBank(bankId: number): void {
        this._bankManager.removeBank(bankId);
    }

    /**
     * Makes this synthesizer play from the sound banks of `source`: both use the
     * same bank registry, so banks loaded into or removed from either are visible
     * to both at once, without copying sample data. The banks stay owned by
     * `source`; {@link destroy} on this synthesizer leaves them intact. The banks
     * this synthesizer loaded before are released.
     */
    shareSoundBanks(source: Synthesizer): void {
        if (this._ownsBanks) {
            this._bankManager.destroy();
        }
        this._bankManager = source._bankManager;
        this._ownsBanks = false;
    }

    /**
     * Decodes OGG/Vorbis sample data for the preset identified by `request`
     * across all loaded sound banks. Delegates to `SoundBankManager.decodeSamples`;
     * SF2 banks silently ignore the call.
     *
     * @param request Preset and optional key filter for selective decoding.
     * @param decoder OGG/Vorbis decoder implementation supplied by the host.
     */
    decodeSamples(request: SampleDecodeRequest, decoder: IOggVorbisDecoder): void {
        this._bankManager.decodeSamples(request, decoder);
    }

    /**
     * Triggers a note, resolving the channel's current bank/program (or its program override) to a preset,
     * finding all matching regions, and allocating one voice per region.
     *
     * Velocity 0 is treated as a note-off (MIDI spec §5.2). Exclusive class
     * (SF2 §8.1.3 gen 57): active voices of earlier notes on the same channel
     * that share a non-zero `ExclusiveClass` with a started zone are released with a short
     * release (hi-hat choke etc.); zones of this key-on never terminate each other.
     *
     * @param channel MIDI channel (0–portCount×16−1; channel 9 per port = percussion).
     * @param key     MIDI key (0–127).
     * @param velocity MIDI velocity (0–127; 0 = note-off).
     */
    noteOn(channel: number, key: number, velocity: number): void {
        if (velocity === 0) {
            this.noteOff(channel, key);
            return;
        }

        if (channel < 0 || channel >= this._channelCount) {
            return;
        }
        const chIdx = channel;
        const ch = this._channels[chIdx];
        const program = ch.programOverride >= 0 ? ch.programOverride : this._programs[chIdx];
        const preset = this._bankManager.findPreset(ch.getBank(this._bankSelectMode), program);
        if (preset === null) {
            return;
        }

        while (this._tempRegions.length > 0) {
            this._tempRegions.pop();
        }
        const regionCount = preset.findRegions(key, velocity, this._tempRegions);
        if (regionCount === 0) {
            return;
        }

        // A key that is still held on the channel is released before it starts again: GS ASSIGN MODE
        // LIMITED-MULTI, the default of normal parts, and FluidSynth's default note-cut mode. Drum parts
        // do the same, where GS defaults to SINGLE (see ARCHITECTURE.md, Repeated Keys).
        this._releaseKey(chIdx, key);

        // Exclusive class (SF2 §8.1.3 gen 57): every class started by this key-on terminates the
        // earlier voices of that class on the channel. Sweeping before any voice of this note
        // exists keeps the zones of one key-on from terminating each other.
        for (let i = 0; i < regionCount; i++) {
            const region = this._tempRegions[i];
            if (!region.sampleData.isReady()) {
                continue;
            }
            const excClass = region.generators[GeneratorType.ExclusiveClass];
            if (excClass !== 0) {
                const pool = this._pool;
                for (let j = pool.activeCount - 1; j >= 0; j--) {
                    const v = pool.activeVoiceAt(j);
                    if (
                        v.isActive &&
                        v.channel === chIdx &&
                        v.region.generators[GeneratorType.ExclusiveClass] === excClass
                    ) {
                        v.fastRelease();
                    }
                }
            }
        }

        let undecoded = false;
        for (let i = 0; i < regionCount; i++) {
            const region = this._tempRegions[i];

            // Silently drop notes for SF3 samples that have not been decoded yet.
            if (!region.sampleData.isReady()) {
                undecoded = true;
                continue;
            }

            const voice = this._pool.acquireVoice();

            voice.setInterpolationMode(this._interpolationMode);
            voice.noteOn(chIdx, key, velocity, region, this.sampleRate, ch);
            voice.noteBendOffset = ch.getNoteBendOffset(key);
            voice.perNoteBendCents = this._voiceBendCents(voice);
        }
        if (undecoded) {
            this._recordUndecodedNote(preset.midiBank * 128 + preset.midiProgram, key * 128 + velocity);
        }
    }

    private _recordUndecodedNote(preset: number, note: number): void {
        const notes = this._undecodedNotes;
        const count = this._undecodedNoteCount;
        for (let i = 0; i < count; i++) {
            if (notes[i * 2] === preset && notes[i * 2 + 1] === note) {
                return;
            }
        }
        if (count < Synthesizer._undecodedNoteCapacity) {
            notes[count * 2] = preset;
            notes[count * 2 + 1] = note;
            this._undecodedNoteCount = count + 1;
        }
    }

    /**
     * Moves the notes dropped since the last call because a zone's SF3 sample was not decoded into
     * `out`, one decode request per distinct (preset, key, velocity), keyed to the preset that
     * played the note. Up to 64 distinct notes are kept between two calls; a later note that
     * drops again is reported again.
     *
     * @param out Receives the requests.
     */
    takeUndecodedNotes(out: Array<SampleDecodeRequest>): void {
        const notes = this._undecodedNotes;
        for (let i = 0; i < this._undecodedNoteCount; i++) {
            const request = new SampleDecodeRequest();
            request.midiBank = Math.floor(notes[i * 2] / 128);
            request.midiProgram = notes[i * 2] % 128;
            const keys = new Int32Array(1);
            keys[0] = Math.floor(notes[i * 2 + 1] / 128);
            const velocities = new Int32Array(1);
            velocities[0] = notes[i * 2 + 1] % 128;
            request.keys = keys;
            request.velocities = velocities;
            out.push(request);
        }
        this._undecodedNoteCount = 0;
    }

    /**
     * Releases a sounding note.
     *
     * If the sustain pedal is active (CC64 ≥ 64) the voice is marked
     * `sustained = true` and left sounding; it will be released when the pedal
     * is lifted (CC64 < 64) via `controlChange`.
     *
     * @param channel MIDI channel (0–portCount×16−1).
     * @param key     MIDI key (0–127).
     */
    noteOff(channel: number, key: number): void {
        if (channel < 0 || channel >= this._channelCount) {
            return;
        }
        this._channels[channel].clearNoteBend(key);
        this._releaseKey(channel, key);
    }

    /** Releases every voice of the key on the channel, or holds it while the sustain or sostenuto pedal is down. */
    private _releaseKey(chIdx: number, key: number): void {
        const sustain = this._channels[chIdx].isSustainOn;
        const pool = this._pool;
        for (let i = pool.activeCount - 1; i >= 0; i--) {
            const v = pool.activeVoiceAt(i);
            if (v.isActive && v.channel === chIdx && v.key === key) {
                if (v.sostenuto || sustain) {
                    v.sustained = true;
                } else {
                    v.noteOff();
                }
            }
        }
    }

    /**
     * Delivers a MIDI CC message to the channel and handles synthesizer-level
     * side effects:
     * - CC64 pedal lift: releases all `sustained` voices on the channel.
     * - CC120 All Sound Off: kills all voices on the channel immediately.
     * - CC123 All Notes Off: triggers release on all voices on the channel.
     *
     * @param channel MIDI channel (0–portCount×16−1).
     * @param cc      CC number (0–127).
     * @param value   CC value (0–127).
     */
    controlChange(channel: number, cc: number, value: number): void {
        if (channel < 0 || channel >= this._channelCount) {
            return;
        }
        const chIdx = channel;
        const ch = this._channels[chIdx];
        const wasSustain = ch.isSustainOn;
        const wasSostenuto = ch.ccValues[66] >= 64;
        const pool = this._pool;

        ch.handleControlChange(cc, value);

        if (cc === 64 && wasSustain && !ch.isSustainOn) {
            // Sustain pedal released: trigger note-off for all sustained voices
            // (but not sostenuto-held voices — those stay until CC66 lifts).
            for (let i = pool.activeCount - 1; i >= 0; i--) {
                const v = pool.activeVoiceAt(i);
                if (v.isActive && v.channel === chIdx && v.sustained && !v.sostenuto) {
                    v.sustained = false;
                    v.noteOff();
                }
            }
        }

        if (cc === 66) {
            const isSostenutoNow = ch.ccValues[66] >= 64;
            if (!wasSostenuto && isSostenutoNow) {
                // Sostenuto pedal pressed: mark all currently active (non-released)
                // voices on this channel so they'll be held through note-off.
                for (let i = pool.activeCount - 1; i >= 0; i--) {
                    const v = pool.activeVoiceAt(i);
                    if (v.isActive && v.channel === chIdx) {
                        v.sostenuto = true;
                    }
                }
            } else if (wasSostenuto && !isSostenutoNow) {
                // Sostenuto pedal released: release all sostenuto-held voices
                // (unless sustain CC64 is also holding them).
                const sustainOn = ch.isSustainOn;
                for (let i = pool.activeCount - 1; i >= 0; i--) {
                    const v = pool.activeVoiceAt(i);
                    if (v.isActive && v.channel === chIdx && v.sostenuto) {
                        v.sostenuto = false;
                        if (sustainOn) {
                            v.sustained = true;
                        } else {
                            v.noteOff();
                        }
                    }
                }
            }
        }

        // CC84 (Portamento Control): store the note number as the one-shot
        // glide source for the next noteOn on this channel.
        if (cc === 84) {
            ch.portamentoControlNote = value & 0x7f;
        }

        if (cc === 120 || cc === 123) {
            ch.clearNoteBends();
        }

        if (cc === 120) {
            // All Sound Off: immediate kill, no release tail.
            for (let i = pool.activeCount - 1; i >= 0; i--) {
                const v = pool.activeVoiceAt(i);
                if (v.isActive && v.channel === chIdx) {
                    pool.release(v);
                }
            }
        }

        if (cc === 123) {
            // All Notes Off: normal release so reverb/release tails play out.
            const ch123Sustain = ch.isSustainOn;
            for (let i = pool.activeCount - 1; i >= 0; i--) {
                const v = pool.activeVoiceAt(i);
                if (v.isActive && v.channel === chIdx) {
                    if (ch123Sustain) {
                        v.sustained = true;
                    } else {
                        v.noteOff();
                    }
                }
            }
        }
    }

    /**
     * Sends a pitch-bend event to the channel. Voices read the wheel through default modulator #10
     * (SF2 §8.4.10) when their next block starts.
     *
     * @param channel MIDI channel (0–portCount×16−1).
     * @param value   14-bit bend (0–16383; 8192 = centre).
     */
    pitchBend(channel: number, value: number): void {
        if (channel < 0 || channel >= this._channelCount) {
            return;
        }
        this._channels[channel].setPitchBend(value);
    }

    /**
     * Sets the per-note pitch bend of one key and applies it to every active voice of that key on the channel,
     * releasing ones included.
     *
     * @param channel MIDI channel (0–portCount×16−1).
     * @param key     MIDI key (0–127).
     * @param value   Bend in 14-bit wheel units, fractions allowed (0–16384; 8192 = centre).
     */
    noteBend(channel: number, key: number, value: number): void {
        if (channel < 0 || channel >= this._channelCount) {
            return;
        }
        const chIdx = channel;
        const ch = this._channels[chIdx];
        ch.setNoteBend(key, value);
        const offset = ch.getNoteBendOffset(key);
        const pool = this._pool;
        for (let i = pool.activeCount - 1; i >= 0; i--) {
            const v = pool.activeVoiceAt(i);
            if (v.isActive && v.channel === chIdx && v.key === key) {
                v.noteBendOffset = offset;
                v.perNoteBendCents = this._voiceBendCents(v);
            }
        }
    }

    /** Channel transpose and tuning plus the voice's own per-note bend, in cents; the channel wheel is a modulator. */
    private _voiceBendCents(v: Voice): number {
        const ch = this._channels[v.channel];
        const cents = ch.getTuningCents();
        return v.noteBendOffset === 0 ? cents : cents + ch.noteBendOffsetToCents(v.noteBendOffset);
    }

    /**
     * Selects a MIDI program for the channel, effective on the next `noteOn`.
     *
     * @param channel MIDI channel (0–portCount×16−1).
     * @param program MIDI program number (0–127).
     */
    programChange(channel: number, program: number): void {
        if (channel < 0 || channel >= this._channelCount) {
            return;
        }
        this._programs[channel] = program & 0x7f;
    }

    channelPressure(channel: number, pressure: number): void {
        if (channel < 0 || channel >= this._channelCount) {
            return;
        }
        this._channels[channel].applyChannelPressure(pressure);
    }

    setPercussionMode(channel: number, isPercussion: boolean): void {
        if (channel < 0 || channel >= this._channelCount) {
            return;
        }
        this._channels[channel].isPercussion = isPercussion;
    }

    resetGm(): void {
        this._pool.forEachActive((v: Voice) => {
            this._pool.release(v);
        });
        for (let i = 0; i < this._channelCount; i++) {
            this._channels[i].resetControllers();
            this._channels[i].isPercussion = false;
        }
        this._initPercussionDefaults();
        this._effectsChain.reset();
        // GS spec §1.4 and GM-to-GS reset behaviour: a reset arms the default
        // reverb (Hall 2 = type 4) and chorus (Chorus 1 = type 0), so subsequent
        // voices with non-zero ReverbEffectsSend / ChorusEffectsSend produce
        // audible tails without requiring an explicit Reverb/Chorus Type SysEx.
        // FluidSynth and SpessaSynth both enable these defaults on reset; without
        // this we render no reverb ring between notes.
        this._effectsChain.applyReverbTypeSysEx(4);
        this._effectsChain.applyChorusTypeSysEx(0);
        this._sysexMasterVolume = 1.0;
        this._masterTuningCents = 0;
        this._masterKeyShiftCents = 0;
    }

    resetGs(): void {
        this.resetGm();
    }

    setMasterVolume(volume: number): void {
        // Input semantic matches the SysEx Universal Real-Time Master Volume
        // 14-bit convention (16383 = 1.0 gain) but extends the ceiling from
        // the spec's 1.0× to 3.0× to give consumers a boost path — parity with
        // alphaTab's `masterVolume` property (range 0.0–3.0). Negative inputs
        // are clamped to silence; values above 49149 saturate at 3.0×.
        let gain = volume / 16383.0;
        if (gain < 0.0) {
            gain = 0.0;
        } else if (gain > 3.0) {
            gain = 3.0;
        }
        this._sysexMasterVolume = gain;
    }

    setMasterTuning(cents: number): void {
        this._masterTuningCents = cents;
    }

    setMasterKeyShift(semitones: number): void {
        this._masterKeyShiftCents = semitones * 100;
    }

    setInterpolationMode(mode: InterpolationMode): void {
        this._interpolationMode = mode;
    }

    /** Interpolation applied to voices started from now on. */
    get interpolationMode(): InterpolationMode {
        return this._interpolationMode;
    }

    setBankSelectMode(mode: BankSelectMode): void {
        this._bankSelectMode = mode;
    }

    get bankSelectMode(): BankSelectMode {
        return this._bankSelectMode;
    }

    setReverbType(type: number): void {
        this._effectsChain.setReverbType(type);
    }

    setChorusType(type: number): void {
        this._effectsChain.setChorusType(type);
    }

    applyReverbTypeSysEx(type: number): void {
        this._effectsChain.applyReverbTypeSysEx(type);
    }

    applyChorusTypeSysEx(type: number): void {
        this._effectsChain.applyChorusTypeSysEx(type);
    }

    /**
     * Recomputes `_anySolo` by scanning all channels.
     *
     * Called once at the top of each `synthesize` invocation so that every
     * voice block within the call sees a consistent solo snapshot.
     */
    /**
     * Sets `isPercussion = true` on channel 9 within each port and on the
     * metronome virtual channel. Called after channel arrays are (re)built.
     */
    private _initPercussionDefaults(): void {
        for (let port = 0; port < this._portCount; port++) {
            this._channels[port * SynthConstants.MidiChannelsPerPort + 9].isPercussion = true;
        }
        this._channels[this._metronomeChannelIndex].isPercussion = true;
    }

    private _updateSoloState(): void {
        this._anySolo = false;
        for (let i = 0; i < this._channelCount; i++) {
            if (this._channels[i].solo) {
                this._anySolo = true;
                return;
            }
        }
    }

    /**
     * Returns true when the given channel should contribute audio to the mix.
     *
     * The metronome virtual channel is always audible. Regular MIDI channels
     * follow the normal mute/solo rules.
     *
     * @param chIdx MIDI channel index, or the metronome channel index.
     */
    private _isChannelAudible(chIdx: number): boolean {
        if (chIdx >= this._channelCount) {
            return true; // metronome virtual channel always audible
        }
        const ch = this._channels[chIdx];
        if (ch.muted) {
            return false;
        }
        if (this._anySolo && !ch.solo) {
            return false;
        }
        return true;
    }

    /**
     * Sets the DAW-level output gain for a channel.
     *
     * @param channel MIDI channel index (0–portCount×16−1).
     * @param volume  Linear gain factor (0.0 = silence, 1.0 = unity gain).
     */
    setMixVolume(channel: number, volume: number): void {
        if (channel < 0 || channel >= this._channelCount) {
            return;
        }
        this._channels[channel].mixVolume = volume < 0 ? 0 : volume;
    }

    /**
     * Plays the notes started from now on with `program` instead of the channel's own bank and
     * program: in bank 0, on percussion channels as drum kit in bank 128.
     *
     * @param channel MIDI channel index (0–portCount×16−1).
     * @param program MIDI program number (0–127); negative = the channel's own.
     */
    setProgramOverride(channel: number, program: number): void {
        if (channel < 0 || channel >= this._channelCount) {
            return;
        }
        this._channels[channel].programOverride = program < 0 ? -1 : program & 0x7f;
    }

    /**
     * Pans a channel, sounding notes included, to `pan` instead of its own CC10.
     *
     * @param channel MIDI channel index (0–portCount×16−1).
     * @param pan     CC10 value (0–127); negative = the channel's own.
     */
    setPanOverride(channel: number, pan: number): void {
        if (channel < 0 || channel >= this._channelCount) {
            return;
        }
        this._channels[channel].panOverride = pan < 0 ? -1 : pan & 0x7f;
    }

    /**
     * Mutes or un-mutes a channel.
     *
     * @param channel MIDI channel index (0–portCount×16−1).
     * @param muted   True to mute; false to un-mute.
     */
    setMute(channel: number, muted: boolean): void {
        if (channel < 0 || channel >= this._channelCount) {
            return;
        }
        this._channels[channel].muted = muted;
    }

    /**
     * Enables or disables the solo flag for a channel.
     *
     * @param channel MIDI channel index (0–portCount×16−1).
     * @param solo    True to solo; false to un-solo.
     */
    setSolo(channel: number, solo: boolean): void {
        if (channel < 0 || channel >= this._channelCount) {
            return;
        }
        this._channels[channel].solo = solo;
    }

    /**
     * Moves the sounding voices of a channel (including releasing ones) to
     * `key + semitones`: they re-pitch from the next block on, keep their zone,
     * and later note-offs and per-note bends address them by the moved key.
     * Matches alphaTab's re-pitch of playing voices on a transposition change.
     */
    shiftVoiceKeys(channel: number, semitones: number): void {
        if (semitones === 0) {
            return;
        }
        const pool = this._pool;
        for (let i = pool.activeCount - 1; i >= 0; i--) {
            const v = pool.activeVoiceAt(i);
            if (v.isActive && v.channel === channel) {
                v.key += semitones;
            }
        }
    }

    setTranspose(channel: number, semitones: number): void {
        if (channel < 0 || channel >= this._channelCount) {
            return;
        }
        this._channels[channel].transposeSemitones = semitones;
    }

    /**
     * Kills all active voices and resets channel controllers, the count-in, and
     * the metronome beat position. Loaded programs are preserved.
     */
    resetForSeek(): void {
        this._pool.forEachActive((v: Voice) => {
            this._pool.release(v);
        });
        for (let i = 0; i < this._channelCount; i++) {
            this._channels[i].resetControllers();
        }
        this._channels[this._metronomeChannelIndex].resetControllers();
        this._countInController.reset();
        this._metronomeGenerator.resetPosition();
        this._countInGenerator.resetPosition();
        // Restore metronome channel to the regular metronome volume since count-in is now idle.
        this._channels[this._metronomeChannelIndex].mixVolume = this._metronomeVolume;
        this._effectsChain.reset();
        this._renderedMasterVolume = -1;
    }

    startMasterRamp(target: number, durationSamples: number): void {
        this._masterGainTarget = target;
        if (durationSamples <= 0) {
            this._masterGain = target;
            this._masterGainStep = 0.0;
            this._masterGainSamplesLeft = 0;
        } else {
            this._masterGainStep = (target - this._masterGain) / durationSamples;
            this._masterGainSamplesLeft = durationSamples;
        }
    }

    get isMasterRampComplete(): boolean {
        return this._masterGainSamplesLeft === 0;
    }

    /**
     * Renders audio into an interleaved stereo `Float32Array`.
     *
     * Each `ControlBlockSize` (64-sample) iteration:
     * 1. Scratch L/R buffers are zeroed.
     * 2. Every active voice renders into the scratch buffers (silent-mode voices
     *    fade out within one block, then only advance their state).
     * 3. Effects are processed and mixed into the dry output.
     * 4. Scratch is interleaved into `output` with the master volume, gliding over one
     *    block when it changed, and the master-gain ramp applied.
     *
     * @param output Interleaved stereo output buffer (`length = frames × 2`).
     */
    synthesize(output: Float32Array): void {
        this._updateSoloState();
        const totalFrames: int32 = output.length >> 1;
        const blockSize: int32 = SynthConstants.ControlBlockSize;
        let frameOffset: int32 = 0;

        while (frameOffset < totalFrames) {
            const count: int32 = Math.min(blockSize, totalFrames - frameOffset);

            // Ensure metronome channel uses the current volume. The worker handler
            // manages volume switching (count-in vs regular) via setMetronomeVolume().
            this._channels[this._metronomeChannelIndex].mixVolume = this._metronomeVolume;

            // Zero scratch and send buffers for this block.
            this._scratchLeft.fill(0, 0, count);
            this._scratchRight.fill(0, 0, count);
            this._reverbLeft.fill(0, 0, count);
            this._reverbRight.fill(0, 0, count);
            this._chorusLeft.fill(0, 0, count);
            this._chorusRight.fill(0, 0, count);
            this._delayLeft.fill(0, 0, count);
            this._delayRight.fill(0, 0, count);

            // Render each active voice (accumulates dry + send buses) and release finished ones.
            this._currentBlockCount = count;
            this._pool.forEachActive(this._renderVoiceCallback);
            this._sanitizeSendBuses(count);

            // Process effects and mix wet returns into the dry scratch buffers.
            this._effectsChain.processBlock(
                this._scratchLeft,
                this._scratchRight,
                this._reverbLeft,
                this._reverbRight,
                this._chorusLeft,
                this._chorusRight,
                this._delayLeft,
                this._delayRight,
                count
            );

            // Interleave scratch L/R into the output buffer, applying the output gain, the
            // master volume and the master-gain ramp.
            let outIdx: int32 = frameOffset * 2;
            const targetVolume = this._sysexMasterVolume;
            const lastVolume = this._renderedMasterVolume < 0 ? targetVolume : this._renderedMasterVolume;
            this._renderedMasterVolume = targetVolume;
            let mv = lastVolume * SynthConstants.OutputGain;
            const mvStep = ((targetVolume - lastVolume) * SynthConstants.OutputGain) / count;
            if (this._masterGainSamplesLeft === 0 && mvStep === 0) {
                const g = this._masterGain * mv;
                for (let j = 0; j < count; j++) {
                    output[outIdx++] = this._scratchLeft[j] * g;
                    output[outIdx++] = this._scratchRight[j] * g;
                }
            } else {
                for (let j = 0; j < count; j++) {
                    const g = this._masterGain * mv;
                    output[outIdx++] = this._scratchLeft[j] * g;
                    output[outIdx++] = this._scratchRight[j] * g;
                    mv += mvStep;
                    if (this._masterGainSamplesLeft > 0) {
                        this._masterGain += this._masterGainStep;
                        this._masterGainSamplesLeft--;
                        if (this._masterGainSamplesLeft === 0) {
                            this._masterGain = this._masterGainTarget; // snap to avoid float drift
                        }
                    }
                }
            }

            frameOffset += count;
        }
    }

    /**
     * Zeroes non-finite values in the send buses. The reverb, chorus and delay units feed
     * their output back into their own state, so a single NaN/Inf from any voice would
     * persist in the mix until reset; checking once per block keeps the per-sample voice
     * path free of guards.
     */
    private _sanitizeSendBuses(count: int32): void {
        for (let j = 0; j < count; j++) {
            if (this._reverbLeft[j] - this._reverbLeft[j] !== 0) {
                this._reverbLeft[j] = 0;
            }
            if (this._reverbRight[j] - this._reverbRight[j] !== 0) {
                this._reverbRight[j] = 0;
            }
            if (this._chorusLeft[j] - this._chorusLeft[j] !== 0) {
                this._chorusLeft[j] = 0;
            }
            if (this._chorusRight[j] - this._chorusRight[j] !== 0) {
                this._chorusRight[j] = 0;
            }
            if (this._delayLeft[j] - this._delayLeft[j] !== 0) {
                this._delayLeft[j] = 0;
            }
            if (this._delayRight[j] - this._delayRight[j] !== 0) {
                this._delayRight[j] = 0;
            }
        }
    }

    /**
     * Kills all active voices and resets all MIDI channels to GM defaults.
     * Loaded sound banks are preserved; call `destroy` to unload them.
     */
    reset(): void {
        this._pool.forEachActive((v: Voice) => {
            this._pool.release(v);
        });
        for (let i = 0; i < this._channelCount; i++) {
            this._channels[i].resetControllers();
            this._programs[i] = 0;
        }
        this._effectsChain.reset();
        this._renderedMasterVolume = -1;
    }

    /**
     * Sets the tempo from a MIDI FF 51 meta event value.
     *
     * Does not reset the beat-clock accumulator so mid-song tempo changes are
     * phase-continuous.
     *
     * @param microsecondsPerQuarterNote MIDI tempo. 500 000 = 120 BPM.
     */
    setTempo(microsecondsPerQuarterNote: number): void {
        this._metronomeGenerator.setTempo(microsecondsPerQuarterNote, this.sampleRate);
        this._countInGenerator.setTempo(microsecondsPerQuarterNote, this.sampleRate);
    }

    /**
     * Sets the time signature from MIDI FF 58 meta event values.
     *
     * `clocksPerClick` and `thirtySecondNotesPerQuarter` are accepted for API
     * completeness but are currently unused — metronome timing is derived
     * entirely from `numerator` and `denominatorExp`.
     *
     * @param numerator                   Beats per bar (e.g. 4, 3, 6).
     * @param denominatorExp              Power-of-2 denominator exponent.
     * @param clocksPerClick              Reserved (MIDI FF 58 byte 3).
     * @param thirtySecondNotesPerQuarter Reserved (MIDI FF 58 byte 4).
     */
    setTimeSignature(
        numerator: number,
        denominatorExp: number,
        _clocksPerClick: number,
        _thirtySecondNotesPerQuarter: number
    ): void {
        this._metronomeGenerator.setTimeSignature(numerator, denominatorExp, this.sampleRate);
        this._countInGenerator.setTimeSignature(numerator, denominatorExp, this.sampleRate);
    }

    /**
     * Replaces the per-beat accent pattern.
     *
     * Values: 3 = strong, 2 = medium, 1 = weak. Length must equal the current
     * `beatsPerBar` (set by `setTimeSignature`).
     *
     * @param accentPattern Per-beat accent levels.
     */
    setMetronomeAccentPattern(accentPattern: Int32Array): void {
        this._metronomeGenerator.setAccentPattern(accentPattern);
    }

    /**
     * Sets the metronome output volume.
     *
     * Applied to the virtual metronome channel and to the `MetronomeGenerator`
     * volume gate: when `volume <= 0` no beat clicks are generated.
     *
     * @param volume Linear gain factor (0.0 = silent/disabled, 1.0 = unity).
     */
    setMetronomeVolume(volume: number): void {
        this._metronomeVolume = volume < 0 ? 0 : volume;
        this._metronomeGenerator.setVolume(this._metronomeVolume);
        this._channels[this._metronomeChannelIndex].mixVolume = this._metronomeVolume;
    }

    /**
     * Sets the count-in click volume. Stored for the worker handler's
     * playlist-style count-in; the synthesizer no longer runs an autonomous
     * count-in beat clock.
     *
     * @param volume Linear gain factor (0.0 = disabled, 1.0 = unity).
     */
    setCountInVolume(volume: number): void {
        this._countInVolume = volume < 0 ? 0 : volume;
        this._countInGenerator.setVolume(this._countInVolume);
    }

    /**
     * Resets the metronome beat position to beat 1 of bar 1.
     *
     * Call when playback starts or after a sequencer seek so that the first
     * click aligns to the new playback position.
     */
    resetMetronomePosition(): void {
        this._metronomeGenerator.resetPosition();
        this._countInGenerator.resetPosition();
    }

    /**
     * Fires a single metronome beat note on the virtual percussion channel.
     *
     * Called by the sequencer when a pre-computed `MetronomeClick` event fires
     * during playback, and by the `MetronomeGenerator` beat callback during
     * count-in. Looks up percussion bank 128 / program 0 in the bank manager,
     * finds regions matching `key` and `velocity`, and allocates one voice per
     * region on the metronome channel.
     *
     * No-op when the metronome channel volume is 0, no bank is loaded, or no
     * matching regions exist.
     *
     * @param key      MIDI percussion key (default: 33 = Metronome Click).
     * @param velocity MIDI velocity (0–127).
     */
    triggerMetronomeBeat(key: number, velocity: number): void {
        if (this._channels[this._metronomeChannelIndex].mixVolume <= 0) {
            return;
        }
        const preset = this._bankManager.findPreset(
            MetronomeGenerator.PercussionBank,
            MetronomeGenerator.PercussionProgram
        );
        if (preset === null) {
            return;
        }

        while (this._tempRegions.length > 0) {
            this._tempRegions.pop();
        }
        const regionCount = preset.findRegions(key, velocity, this._tempRegions);
        if (regionCount === 0) {
            return;
        }

        const metronomeChannel = this._channels[this._metronomeChannelIndex];
        for (let i = 0; i < regionCount; i++) {
            const region = this._tempRegions[i];
            if (!region.sampleData.isReady()) {
                continue;
            }
            const voice = this._pool.acquireVoice();
            voice.perNoteBendCents = 0;
            voice.setInterpolationMode(this._interpolationMode);
            voice.noteOn(this._metronomeChannelIndex, key, velocity, region, this.sampleRate, metronomeChannel);
        }
    }

    /**
     * Resets all playback state and destroys all loaded sound banks, unless they
     * are shared from another synthesizer ({@link shareSoundBanks}).
     * The synthesizer must not be used after this call.
     */
    destroy(): void {
        this.reset();
        if (this._ownsBanks) {
            this._bankManager.destroy();
        }
    }
}

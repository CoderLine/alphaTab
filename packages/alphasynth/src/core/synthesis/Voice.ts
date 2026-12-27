import type { IRegion } from '@coderline/alphasynth/core/bank/IRegion';
import type { ISampleData } from '@coderline/alphasynth/core/bank/ISampleData';
import { GeneratorLimits } from '@coderline/alphasynth/core/core/GeneratorLimits';
import { MathTables } from '@coderline/alphasynth/core/core/MathTables';
import { SynthHelper } from '@coderline/alphasynth/core/core/SynthHelper';
import { EnvelopePhase, GeneratorType, InterpolationMode } from '@coderline/alphasynth/core/core/SynthTypes';
import { SynthConstants } from '@coderline/alphasynth/core/SynthConstants';
import { BiQuadFilter } from '@coderline/alphasynth/core/synthesis/BiQuadFilter';
import type { Channel } from '@coderline/alphasynth/core/synthesis/Channel';
import { DrumParameters } from '@coderline/alphasynth/core/synthesis/DrumParameters';
import { Envelope, EnvelopeType } from '@coderline/alphasynth/core/synthesis/Envelope';
import { Lfo } from '@coderline/alphasynth/core/synthesis/Lfo';
import { ModulatorProcessor } from '@coderline/alphasynth/core/synthesis/ModulatorProcessor';
import { Oscillator } from '@coderline/alphasynth/core/synthesis/Oscillator';
import { VoiceRenderBuffers } from '@coderline/alphasynth/core/synthesis/VoiceRenderBuffers';

/**
 * A single synthesizer voice: one sounding note tied to a resolved SF2 region.
 *
 * Wires together an `Oscillator`, two `Envelope`s (volume and modulation),
 * two `Lfo`s (modulation and vibrato), and a `BiQuadFilter`. All DSP objects
 * and scratch buffers are pre-allocated in the constructor so that `noteOn` and
 * `processBlock` perform zero heap allocations.
 *
 * `updateParameters` is called once at `noteOn` and again at the start of every
 * `processBlock` to re-evaluate the SF2 modulator routing table (SF2 §8.2)
 * against the current MIDI channel state, so that CC changes (volume, pan, mod
 * wheel, expression) take effect on the next control block.
 *
 * @internal
 */
export class Voice {
    /** MIDI channel (0–15) this voice is playing on. */
    channel: number = 0;
    /** MIDI key (0–127) that triggered this voice. */
    key: number = 0;
    /** MIDI velocity (0–127) that triggered this voice. */
    velocity: number = 0;
    /** True while the voice is sounding or releasing; cleared when the envelope finishes. */
    isActive: boolean = false;
    /** Slot index of this voice in VoicePool's compact active list; -1 when inactive. */
    activeListSlot: number = -1;
    /**
     * Resolved region that parameterises this voice.
     * Only valid while `isActive` is true; do not read on an idle voice.
     */
    region!: IRegion;
    /**
     * Direct reference to the region's sample pool; convenience alias of `region.sampleData`.
     * Only valid while `isActive` is true.
     */
    sampleData!: ISampleData;
    /** Pitch-bend offset in cents, set by the owning Synthesizer each control tick. */
    perNoteBendCents: number = 0;
    /** Per-key bend offset from centre in 14-bit wheel units; 0 when the key has no per-note bend. */
    noteBendOffset: number = 0;
    /**
     * True when a sustain pedal (CC64 ≥ 64) has been asserted while this voice was
     * sounding. The Synthesizer defers `noteOff` until the pedal is lifted.
     */
    sustained: boolean = false;

    /**
     * True when a sostenuto pedal (CC66 ≥ 64) was pressed while this voice was
     * already sounding. Unlike sustain (which holds all notes), sostenuto only
     * holds notes that were active at the moment the pedal was pressed.
     */
    sostenuto: boolean = false;

    /**
     * When true the voice fades out within one block. From then on it advances all
     * internal state (oscillator, envelopes, LFOs) but skips the filter and does not
     * accumulate output into the L/R buffers.
     *
     * Set by the owning `Synthesizer` each control block based on the channel's
     * mute/solo status so that unmuting resumes seamlessly without a pitch or
     * envelope discontinuity.
     */
    silentMode: boolean = false;

    /**
     * Whether the reverb send bus is consumed by an active reverb unit; when false the voice
     * skips accumulating into it. Set by the owning `Synthesizer` each control block.
     */
    reverbBusActive: boolean = true;
    /** Whether the chorus send bus is consumed by an active chorus unit; see `reverbBusActive`. */
    chorusBusActive: boolean = true;

    // ---- pre-allocated DSP components ----
    private readonly _oscillator: Oscillator;
    private readonly _volEnv: Envelope;
    private readonly _modEnv: Envelope;
    private readonly _modLfo: Lfo;
    private readonly _vibLfo: Lfo;
    private readonly _filter: BiQuadFilter;

    // ---- channel reference and modulator scratch buffer ----
    /**
     * MIDI channel state used to evaluate modulators in `updateParameters`.
     * Set in `noteOn`; held by reference so CC changes are visible immediately.
     */
    private _channelRef!: Channel;
    /**
     * Pre-allocated output buffer for `ModulatorProcessor.evaluate`.
     * Indexed by `GeneratorType`; zeroed and refilled each call to `updateParameters`.
     */
    private readonly _modContrib: Float64Array;
    /** Working storage of `ModulatorProcessor.evaluate`; grown in `noteOn` for longer modulator lists. */
    private _modScratch: Float64Array;
    /**
     * Region generators plus modulator contributions, clamped to the generator ranges
     * (`GeneratorLimits`); indexed by `GeneratorType` and refreshed with every modulator evaluation.
     */
    private readonly _genValues: Float64Array;
    /**
     * Release time applied to voices terminated by an exclusive class: −2000 tc (0.315 s per
     * 96 dB; FluidSynth fluid_voice.c:1404).
     */
    private static readonly _exclusiveReleaseTC: number = -2000;
    /** Reciprocal of 32768 for normalising 16-bit PCM samples to [-1, +1] (as `Oscillator`). */
    private static readonly _inv32768: number = 3.0517578125e-5;
    /** Modulator count the evaluation scratch is sized for at construction. */
    private static readonly _initialModulatorCapacity: number = 32;

    /** Stage buffers shared with the other voices of the pool. */
    private readonly _buffers: VoiceRenderBuffers;

    // ---- stored sample rate (needed for per-block filter coefficient updates) ----
    private _sampleRate: number = 0;

    /** Samples rendered since `noteOn`; saturates at the minimum note length. */
    private _ageSamples: int32 = 0;
    /** A key-off arrived before the minimum note length elapsed and is applied once it has. */
    private _noteOffPending: boolean = false;
    /** Exclusive-class termination has been applied to this voice. */
    private _fastReleased: boolean = false;

    /**
     * DAW-level channel gain [0, 1] read from `_channelRef.mixVolume` each block
     * in `updateParameters`. Applied multiplicatively to the output gain so that
     * mix-volume automation takes effect with one control-block latency.
     */
    private _mixVolume: number = 1.0;

    /**
     * Base linear amplitude at the end of the previous control block:
     * `centibelsToLinear(_initialAttCB) * _mixVolume`. Held across blocks so the
     * next block can lerp from this value to the new target, suppressing zipper
     * noise from rapid CC7/CC11/modulator updates.
     *
     * Matches FluidSynth's `dsp_amp` (`fluid_rvoice.c:91-103`, per-sample
     * `dsp_amp += dsp_amp_incr`) and SpessaSynth's `prevGain` lerp
     * (`render_voice.ts`). Reset to 0 on `noteOn` so a newly-activated voice
     * ramps up from silence over the first block instead of starting at the
     * target gain (prevents block-boundary clicks on voice re-use).
     */
    private _prevGain: number = 0;
    /** Per-sample increment of `_prevGain` during the current `processBlock` call. */
    private _gainInc: number = 0;
    /** Mod-envelope output after the last rendered sample (block-start snapshot for the filter). */
    private _modEnvLevel: number = 0;

    // ---- pre-computed per-note parameters (updated by updateParameters each block) ----
    /**
     * Absolute pitch in cents (SF2 "absolute cents" unit) at which `setPitch` is
     * called, computed from `key`, `ScaleTuning`, `CoarseTune`, and `FineTune`
     * generators. Modulations (LFO, ModEnv, pitch bend) are added in `processBlock`.
     */
    private _basePitchCents: number = 0;
    /**
     * Combined static volume attenuation in centibels: `InitialAttenuation × 0.4`
     * plus all modulator contributions (velocity, CC7, CC11). Clamped ≥ 0.
     * Updated each block; the per-sample LFO tremolo is added on top in `processBlock`.
     */
    private _initialAttCB: number = 0;
    /** Equal-power left channel gain computed from pan generator + modulator pan offset. */
    private _leftGain: number = Math.SQRT1_2;
    /** Equal-power right channel gain. */
    private _rightGain: number = Math.SQRT1_2;
    /** Modulation LFO → pitch depth in cents (gen 5 + modulator contributions). */
    private _modLfoToPitch: number = 0;
    /** Vibrato LFO → pitch depth in cents (gen 6 + CC1/channelPressure modulators). */
    private _vibLfoToPitch: number = 0;
    /** Modulation envelope → pitch depth in cents (gen 7 + modulator contributions). */
    private _modEnvToPitch: number = 0;
    /** Modulation LFO → volume depth in centibels for tremolo (gen 13 + contributions). */
    private _modLfoToVolCB: number = 0;
    /**
     * True when the LFO tremolo depth can push the combined attenuation below 0 cB,
     * requiring a per-sample clamp. Pre-computed in `updateParameters` to avoid
     * evaluating `Math.max(0, …)` on every sample in the common case where
     * `_initialAttCB ≥ |_modLfoToVolCB|`.
     */
    private _lfoVolNeedsClamp: boolean = false;
    /** `Channel.modulationVersion`, key and velocity of the last modulator evaluation; −1 forces one. */
    private _evalVersion: number = -1;
    private _evalKey: number = -1;
    private _evalVelocity: number = -1;
    /** `Channel.isPercussion` the block-rate parameters were last derived with. */
    private _evalPercussion: boolean = false;
    /**
     * Filter cutoff in absolute cents, combining gen[InitialFilterFc] with the
     * velocity modulator's contribution. Used as the base for per-block filter
     * coefficient updates (which additionally fold in modEnv and modLFO).
     */
    private _filterFc: number = 13500;
    /** Filter resonance in centibels from gen[InitialFilterQ]; updated each block. */
    private _filterQ: number = 0;
    /** Modulation envelope → filter cutoff depth in cents (gen 11). */
    private _modEnvToFilterFc: number = 0;
    /** Modulation LFO → filter cutoff depth in cents (gen 10). */
    private _modLfoToFilterFc: number = 0;

    /**
     * Reverb effects send level [0, 1], clamped from
     * `clamp(gen[ReverbEffectsSend] + modContrib, 0, 1000) / 1000`.
     * Updated each block; consumed by the effects routing layer.
     */
    reverbSend: number = 0;
    /**
     * Chorus effects send level [0, 1], clamped from
     * `clamp(gen[ChorusEffectsSend] + modContrib, 0, 1000) / 1000`.
     * Updated each block; consumed by the effects routing layer.
     */
    chorusSend: number = 0;

    /**
     * Delay/variation effects send level [0, 1], derived from CC94.
     * CC94 is not an SF2 default modulator — the value is read directly
     * from channel CC state and normalised to [0, 1].
     * Updated each block; consumed by the effects routing layer.
     */
    delaySend: number = 0;

    // ---- Portamento (pitch glide) state ----

    /**
     * True while this voice is gliding from one pitch to another.
     * Set in `noteOn` when portamento conditions are met; cleared when
     * `_portamentoProgress` reaches 1.0.
     */
    private _portamentoActive: boolean = false;
    /** Starting pitch of the glide in absolute cents. */
    private _portamentoSourceCents: number = 0;
    /** Target pitch of the glide in absolute cents. */
    private _portamentoTargetCents: number = 0;
    /**
     * Glide progress from 0.0 (source pitch) to 1.0 (target pitch).
     * Advances by `_portamentoRate` each sample.
     */
    private _portamentoProgress: number = 0;
    /**
     * Progress increment per sample, pre-computed at noteOn from CC5
     * (Portamento Time) and the pitch interval. Zero allocations per block.
     */
    private _portamentoRate: number = 0;

    /**
     * @param buffers Stage buffers to render with; voices that render one after another
     *                (one `VoicePool`) can share one instance. A private set is created when omitted.
     */
    constructor(buffers?: VoiceRenderBuffers) {
        this._oscillator = new Oscillator();
        this._volEnv = new Envelope(EnvelopeType.Volume);
        this._modEnv = new Envelope(EnvelopeType.Modulation);
        this._modLfo = new Lfo();
        this._vibLfo = new Lfo();
        this._filter = new BiQuadFilter();
        this._modContrib = new Float64Array(GeneratorType.COUNT);
        this._modScratch = new Float64Array(ModulatorProcessor.scratchLength(Voice._initialModulatorCapacity));
        this._genValues = new Float64Array(GeneratorType.COUNT);
        this._buffers = buffers ?? new VoiceRenderBuffers();
    }

    /**
     * Arms all DSP components for a new note and marks the voice active.
     *
     * Stores the MIDI `channelObj` reference so that `updateParameters` can
     * re-evaluate modulators against live CC values each control block.
     * Applies key-number scaling to hold and decay timecents for both envelopes
     * (SF2 §8.1.3 gen 31/32/39/40: `adjustedTC = tc + (60 − key) × scale`).
     *
     * @param channel    MIDI channel index (0–15).
     * @param key        MIDI key number (0–127).
     * @param velocity   MIDI velocity (0–127).
     * @param region     Resolved region to play.
     * @param sampleRate Host audio engine sample rate in Hz.
     * @param channelObj MIDI channel state; callers must always supply a live Channel so that
     *                   CC state (volume, pan, mod wheel, etc.) is correctly reflected.
     */
    noteOn(
        channel: number,
        key: number,
        velocity: number,
        region: IRegion,
        sampleRate: number,
        channelObj: Channel
    ): void {
        this.channel = channel;
        this.key = key;
        this.velocity = velocity;
        this.region = region;
        this.sampleData = region.sampleData;
        this.isActive = true;
        this.sustained = false;
        this.sostenuto = false;
        this._ageSamples = 0;
        this._noteOffPending = false;
        this._fastReleased = false;
        this.perNoteBendCents = 0;
        this.noteBendOffset = 0;
        this._sampleRate = sampleRate;
        this._channelRef = channelObj;
        this._evalVersion = -1;
        const scratchLength = ModulatorProcessor.scratchLength(region.modulators.length);
        if (this._modScratch.length < scratchLength) {
            this._modScratch = new Float64Array(scratchLength);
        }
        // Reset amplitude interpolation state so a reused voice ramps up from
        // silence over its first control block (soft-attack ≈ 1.45 ms @ 44.1 kHz,
        // 64-sample block). Matches FluidSynth (`dsp_amp = 0` at voice start).
        this._prevGain = 0;

        // ---- Portamento: determine glide source ----
        // Priority: CC84 (one-shot) > CC65 (toggle) > no portamento.
        let portamentoSourceKey = -1;
        if (channelObj.portamentoControlNote >= 0) {
            portamentoSourceKey = channelObj.portamentoControlNote;
            channelObj.portamentoControlNote = -1; // consumed
        } else if (channelObj.ccValues[65] >= 64 && channelObj.lastPlayedNote >= 0) {
            portamentoSourceKey = channelObj.lastPlayedNote;
        }

        if (portamentoSourceKey >= 0 && portamentoSourceKey !== key) {
            this._portamentoActive = true;
            // Source and target in absolute cents (key × 100).
            this._portamentoSourceCents = portamentoSourceKey * 100;
            this._portamentoTargetCents = key * 100;
            this._portamentoProgress = 0;
            // Compute glide rate from CC5 (Portamento Time).
            // Exponential mapping: 0 → ~1 ms, 64 → ~250 ms, 127 → ~10 s.
            const cc5 = channelObj.ccValues[5];
            if (cc5 === 0) {
                // CC5=0: instant glide (complete in one sample).
                this._portamentoRate = 1.0;
            } else {
                const glideTimeSec = 0.001 * Math.pow(2, cc5 * 0.062);
                const glideTimeSamples = glideTimeSec * sampleRate;
                this._portamentoRate = 1.0 / glideTimeSamples;
            }
        } else {
            this._portamentoActive = false;
            this._portamentoSourceCents = 0;
            this._portamentoTargetCents = 0;
            this._portamentoProgress = 0;
            this._portamentoRate = 0;
        }

        channelObj.lastPlayedNote = key;

        // Evaluate modulators now so that _filterFc, _vibLfoToPitch, etc. are ready
        // before the DSP components are configured below.
        this.updateParameters();

        const gen = region.generators;
        const genValues = this._genValues;

        // SF2 §8.1.3 Gens 46/47: Keynum/Velocity override the actual note-on key/velocity
        // for pitch and envelope/modulator math (instrument-zone only; preset zones are
        // blocked from setting these via Sf2RegionResolver.PRESET_RESTRICTED). −1 means
        // "no override". The actual `this.key` is still used for routing (exclusive class,
        // noteOff matching) — only internal math uses `effectiveKey`.
        const effectiveKey = gen[GeneratorType.Keynum] >= 0 ? gen[GeneratorType.Keynum] | 0 : key;

        this._oscillator.setup(region, sampleRate);
        const mod = this._modContrib;
        const startOffset = mod[GeneratorType.StartAddrsOffset] + mod[GeneratorType.StartAddrsCoarseOffset] * 32768;
        const endOffset = mod[GeneratorType.EndAddrsOffset] + mod[GeneratorType.EndAddrsCoarseOffset] * 32768;
        const loopStartOffset =
            mod[GeneratorType.StartloopAddrsOffset] + mod[GeneratorType.StartloopAddrsCoarseOffset] * 32768;
        const loopEndOffset =
            mod[GeneratorType.EndloopAddrsOffset] + mod[GeneratorType.EndloopAddrsCoarseOffset] * 32768;
        if (startOffset !== 0 || endOffset !== 0 || loopStartOffset !== 0 || loopEndOffset !== 0) {
            this._oscillator.applyOffsets(startOffset, endOffset, loopStartOffset, loopEndOffset);
        }
        // The oscillator increment and the filter coefficients are derived in `processBlock` from the
        // pitch and cutoff of the block being rendered; the filter state registers start from zero.
        this._filter.reset();

        // CC76/77/78 add bipolar offsets (centered at 64) to mod LFO rate, depth, delay.
        // Envelope and LFO timing generators take their modulator contributions at note-on.
        const ccVals = channelObj.ccValues;
        this._modLfo.setup(
            this._timeGen(GeneratorType.DelayModLFO, (ccVals[78] - 64) * 50, 5000),
            genValues[GeneratorType.FreqModLFO] + (ccVals[76] - 64) * 50,
            sampleRate
        );
        this._vibLfo.setup(
            this._timeGen(GeneratorType.DelayVibLFO, 0, 5000),
            genValues[GeneratorType.FreqVibLFO],
            sampleRate
        );

        // CC73/72/75 add bipolar offsets (centered at 64) to envelope attack/release/decay.
        // Key scaling: adjustedTC = tc + (60 − key) × scale (SF2 §8.1.3). Each time generator is
        // clamped to its §8.1.3 range; −32768 skips the phase (§8.1.2 gen 35 "no hold").
        const ccAttackOffset = (ccVals[73] - 64) * 100;
        const ccDecayOffset = (ccVals[75] - 64) * 100;
        const ccReleaseOffset = (ccVals[72] - 64) * 100;
        const keyOffset = 60 - effectiveKey;
        const volDelayTC = this._timeGen(GeneratorType.DelayVolEnv, 0, 5000);
        const volAttackTC = this._timeGen(GeneratorType.AttackVolEnv, ccAttackOffset, 8000);
        const volHoldTC = this._timeGen(
            GeneratorType.HoldVolEnv,
            keyOffset * genValues[GeneratorType.KeynumToVolEnvHold],
            5000
        );
        const volDecayTC = Voice._clampTC(
            genValues[GeneratorType.DecayVolEnv] +
                keyOffset * genValues[GeneratorType.KeynumToVolEnvDecay] +
                ccDecayOffset,
            8000
        );

        // Releases shorter than ~16 ms (−7200 tc) are lengthened: they cannot fade smoothly and
        // click at key-off (FluidSynth FLUID_MIN_VOLENVRELEASE, fluid_voice.c:37; SpessaSynth).
        const volReleaseTC = Math.max(
            -7200,
            Voice._clampTC(genValues[GeneratorType.ReleaseVolEnv] + ccReleaseOffset, 8000)
        );

        this._volEnv.noteOn(
            volDelayTC,
            volAttackTC,
            volHoldTC,
            volDecayTC,
            genValues[GeneratorType.SustainVolEnv],
            volReleaseTC,
            sampleRate
        );

        const modDelayTC = this._timeGen(GeneratorType.DelayModEnv, 0, 5000);
        const modAttackTC = this._timeGen(GeneratorType.AttackModEnv, 0, 8000);
        const modHoldTC = this._timeGen(
            GeneratorType.HoldModEnv,
            keyOffset * genValues[GeneratorType.KeynumToModEnvHold],
            5000
        );
        const modDecayTC = Voice._clampTC(
            genValues[GeneratorType.DecayModEnv] + keyOffset * genValues[GeneratorType.KeynumToModEnvDecay],
            8000
        );
        const modReleaseTC = Math.max(-7200, Voice._clampTC(genValues[GeneratorType.ReleaseModEnv], 8000));

        this._modEnv.noteOn(
            modDelayTC,
            modAttackTC,
            modHoldTC,
            modDecayTC,
            genValues[GeneratorType.SustainModEnv],
            modReleaseTC,
            sampleRate
        );
        this._modEnvLevel = this._modEnv.value;
    }

    /**
     * Time generator `index` (delay, attack, hold) plus modulators and `extra`, clamped to [−12000, max]
     * timecents; a generator at the −32768 skip sentinel stays skipped.
     */
    private _timeGen(index: number, extra: number, max: number): number {
        const g = this.region.generators[index];
        return g <= -32768 ? -32768 : Voice._clampTC(g + this._modContrib[index] + extra, max);
    }

    /**
     * Selects the oscillator's sample interpolation; applies from the next rendered block.
     *
     * @param mode The interpolation mode.
     */
    setInterpolationMode(mode: InterpolationMode): void {
        this._oscillator.interpolationMode = mode;
    }

    /**
     * Triggers release on both envelopes and signals the oscillator for
     * `LoopUntilRelease` mode (SF2 §8.1.3 gen 54 = 3).
     */
    noteOff(): void {
        if (this._ageSamples < Voice._minNoteSamples(this._sampleRate)) {
            this._noteOffPending = true;
            return;
        }
        this._noteOffPending = false;
        this._volEnv.noteOff();
        this._modEnv.noteOff();
        this._oscillator.release();
    }

    /**
     * Terminates the voice with a short volume-envelope release (exclusive class, SF2 §8.1.3
     * gen 57: "rapidly terminated"). Takes effect immediately, regardless of the minimum note length.
     */
    fastRelease(): void {
        if (this._fastReleased) {
            return;
        }
        this._fastReleased = true;
        this._noteOffPending = false;
        this._volEnv.fastRelease(Voice._exclusiveReleaseTC, this._sampleRate);
        this._modEnv.noteOff();
        this._oscillator.release();
    }

    /** Minimum time between key-on and the start of the release, in samples (10 ms; FluidSynth default). */
    private static _minNoteSamples(sampleRate: number): int32 {
        return Math.round(sampleRate * 0.01) as int32;
    }

    /** Clamps a time generator to [−12000, max] timecents (SF2 §8.1.3). */
    private static _clampTC(tc: number, max: number): number {
        return tc < -12000 ? -12000 : tc > max ? max : tc;
    }

    /** Immediately silences the voice without a release tail. */
    kill(): void {
        this.isActive = false;
    }

    /**
     * Priority score for voice stealing: lower means a better candidate to steal.
     *
     * Releasing voices (score in [0, 1]) are always preferred over non-releasing
     * ones (score in [1, 2]). Within each group the quietest voice wins — a
     * fully-faded releasing voice (score ≈ 0) is the cheapest steal because its
     * contribution to the mix is already negligible.
     */
    get stealScore(): number {
        const amp = this._volEnv.value; // linear amplitude in [0, 1]
        return this._volEnv.currentPhase === EnvelopePhase.Release ? amp : 1.0 + amp;
    }

    /**
     * Re-evaluates the SF2 modulator routing table and recomputes all block-rate
     * parameters: pitch, attenuation, pan, LFO/envelope depths, and filter cutoff.
     *
     * Called once in `noteOn` to initialise, then again at the start of every
     * `processBlock` so that CC changes (e.g. CC7 volume, CC10 pan, CC1 mod wheel)
     * affect the next rendered block without latency beyond one control period.
     *
     * Full calculations (SF2 §8.1.3):
     * - **Pitch base**: `rootKey×100 + (key−rootKey)×scaleTuning + coarseTune×100 + fineTune`
     *   (pitchCorrection is absorbed into `rootCents` in `Oscillator.setup` — not added here)
     * - **Attenuation** (cB): `gen[InitialAttenuation]×0.4 + modContrib[InitialAttenuation]`, clamped ≥ 0
     * - **Pan**: `gen[Pan] + modContrib[Pan]`, clamped [−500, +500], equal-power
     * - **LFO/env depths**: generator value + modContrib for each depth generator
     * - **Filter base**: `gen[InitialFilterFc] + modContrib[InitialFilterFc]`
     */
    updateParameters(): void {
        if (!this.isActive) {
            return;
        }

        const gen = this.region.generators;
        const cc = this._channelRef.ccValues;

        // SF2 §8.1.3 Gens 46/47: Keynum/Velocity override the note-on key/velocity for
        // internal math (instrument zones only; PRESET_RESTRICTED blocks preset zones).
        // Routing state (`this.key`, `this.velocity`) is left untouched so exclusive-class
        // lookup and noteOff matching continue to use the physically-pressed key.
        const effectiveKey = gen[GeneratorType.Keynum] >= 0 ? gen[GeneratorType.Keynum] | 0 : this.key;
        const effectiveVelocity = gen[GeneratorType.Velocity] >= 0 ? gen[GeneratorType.Velocity] | 0 : this.velocity;

        // Evaluate all modulators against live channel state (CC values, pitch wheel, key, velocity);
        // the key and velocity sources see the gen 46/47 overrides. The result only depends on
        // controller state, so it is reused until the channel reports a change. The parameters derived
        // below read nothing else that can change during a note except `isPercussion` and `mixVolume`
        // (the NRPN drum and AWE filter state is written through control changes, which bump the
        // version), so they are kept as well.
        const version = this._channelRef.modulationVersion;
        if (
            version !== this._evalVersion ||
            effectiveKey !== this._evalKey ||
            effectiveVelocity !== this._evalVelocity
        ) {
            ModulatorProcessor.evaluate(
                this.region.modulators,
                this.region.modulators.length,
                this._channelRef,
                effectiveKey,
                effectiveVelocity,
                this._modContrib,
                this._modScratch
            );
            GeneratorLimits.clampAll(gen, this._modContrib, this._genValues);
            this._evalVersion = version;
            this._evalKey = effectiveKey;
            this._evalVelocity = effectiveVelocity;
        } else if (this._evalPercussion === this._channelRef.isPercussion) {
            this._mixVolume = this._channelRef.mixVolume;
            return;
        }

        const genValues = this._genValues;

        // ---- Percussion drum parameter overrides (NRPN) ----
        const drumParams = this._channelRef.drumParameters;
        const isDrumChannel = this._channelRef.isPercussion;
        this._evalPercussion = isDrumChannel;

        // ---- Pitch ----
        // Modulator contributions to pitch-shaping generators are included so
        // that any instrument/preset mod targeting ScaleTuning, CoarseTune, or
        // FineTune takes effect (SF2 §8.1.3 / §8.2).
        const scaleTuning = genValues[GeneratorType.ScaleTuning];
        const coarseTune = genValues[GeneratorType.CoarseTune];
        const fineTune = genValues[GeneratorType.FineTune];
        const rootKey = this.region.rootKey;
        // pitchCorrection is a recording offset already embedded in rootCents (Oscillator.setup).
        // It must NOT be added here — the engine cancels it via deltaCents = _basePitchCents − rootCents.
        // Including it in both would cause notes to play at the sample's recorded pitch instead of
        // the desired MIDI note frequency. SF2 spec §7.10.
        this._basePitchCents = rootKey * 100 + (effectiveKey - rootKey) * scaleTuning + coarseTune * 100 + fineTune;

        // GS drum pitch override: value centered at 64, each unit = 1 semitone = 100 cents.
        if (isDrumChannel) {
            const drumPitch = drumParams.pitch[this.key];
            if (drumPitch !== 64) {
                this._basePitchCents += (drumPitch - 64) * 100;
            }
        }

        // ---- Soft pedal (CC67 Una Corda): +30 cB attenuation and -1200 cents filter cutoff ----
        const softPedalActive = cc[67] >= 64;
        const softPedalAttCB = softPedalActive ? 30 : 0;
        const softPedalFcOffset = softPedalActive ? -1200 : 0;

        // ---- Volume attenuation (cB): static generator + modulator contributions ----
        // Spec-test #11: InitialAttenuation generator is scaled by 0.4 before adding modulators.
        // Spec-test #12: total is clamped to ≥ 0 so negative attenuation cannot boost beyond unity.
        this._initialAttCB = Math.max(
            0,
            gen[GeneratorType.InitialAttenuation] * 0.4 +
                this._modContrib[GeneratorType.InitialAttenuation] +
                softPedalAttCB
        );

        // GS drum level override: 127=max (0 cB), 0=silent (960 cB).
        // Maps linearly: attenuation = (127 - level) * (960 / 127) cB.
        if (isDrumChannel) {
            const drumLevel = drumParams.level[this.key];
            if (drumLevel >= 0) {
                this._initialAttCB = Math.max(0, this._initialAttCB + (127 - drumLevel) * DrumParameters.levelScale);
            }
        }

        // ---- Pan: generator value offset by modulator #6 (CC10 → Pan) ----
        let panRaw = gen[GeneratorType.Pan] + this._modContrib[GeneratorType.Pan];

        // GS drum pan override: 0=random/preset default (no override),
        // 1–127 maps to pan position (1=left, 64=center, 127=right).
        // Override replaces the generator+modulator pan with the NRPN value.
        if (isDrumChannel) {
            const drumPan = drumParams.pan[this.key];
            if (drumPan > 0) {
                // Map [1, 127] → [-500, +500] (SF2 pan units).
                panRaw = ((drumPan - 64) / 63.0) * 500;
            }
        }

        const panNorm = Math.max(-500, Math.min(500, panRaw)) / 1000.0 + 0.5;
        // Equal-power pan via filterSinTable (4096 points).
        // panNorm ∈ [0,1] maps to angle [0, π/2], which is index [0, 1024] in the table.
        // cos(angle) = filterSinTable[(idx + 1024) & 0xFFF], sin(angle) = filterSinTable[idx].
        const panIdx = (panNorm * 1024.0 + 0.5) | 0;
        this._leftGain = MathTables.filterSinTable[(panIdx + 1024) & 0xfff];
        this._rightGain = MathTables.filterSinTable[panIdx & 0xfff];

        // ---- LFO / envelope pitch depths (generator + modulator contributions) ----
        // CC77 (Vibrato Depth) adds a bipolar offset to mod LFO → pitch depth.
        this._modLfoToPitch = genValues[GeneratorType.ModLfoToPitch] + (cc[77] - 64) * 50;
        // Modulator #3 (channelPressure) and #4 (CC1) route to VibLfoToPitch.
        this._vibLfoToPitch = genValues[GeneratorType.VibLfoToPitch];
        this._modEnvToPitch = genValues[GeneratorType.ModEnvToPitch];
        // FluidSynth `fluid_voice.c:873`: `fluid_clip(x, -960.0f, 960.0f)` on
        // `GEN_MODLFOTOVOL`. Authoring range is ±960 cB (±96 dB); mods that sum
        // above this produce unusably deep tremolo and, combined with the
        // _lfoVolNeedsClamp path, can collapse the total attenuation asymmetrically.
        // Spec §10.5 permits nearest-realizable substitution.
        this._modLfoToVolCB = Math.max(
            -960,
            Math.min(960, gen[GeneratorType.ModLfoToVolume] + this._modContrib[GeneratorType.ModLfoToVolume])
        );
        // The tremolo boost never lifts the total attenuation below 0; the clamp is needed only
        // when the depth exceeds the attenuation headroom.
        this._lfoVolNeedsClamp = this._modLfoToVolCB !== 0 && this._initialAttCB < Math.abs(this._modLfoToVolCB);

        // ---- Filter: base cutoff (gen + velocity modulator); mod env/LFO added per block ----
        // Modulator contributions to depth generators and Q are included so that
        // SF2 instrument/preset mods targeting these generators take effect.
        // CC74 (Brightness) and CC71 (Resonance) add bipolar offsets (centered at 64).
        const channel = this._channelRef;
        const baseFc = channel.aweFilterFcActive
            ? GeneratorLimits.clamp(
                  GeneratorType.InitialFilterFc,
                  channel.aweFilterFcCents + this._modContrib[GeneratorType.InitialFilterFc]
              )
            : genValues[GeneratorType.InitialFilterFc];
        this._filterFc = baseFc + (cc[74] - 64) * 100 + softPedalFcOffset;
        // FluidSynth `fluid_iir_filter.c:69`: `fluid_clip(q_dB, 0.0f, 96.0f)`
        // — Q is clamped to the SF2 authoring range [0, 960] cB before the
        // sin(w0)/(2Q) computation. Without the upper cap, summed modulator
        // contributions targeting InitialFilterQ could push Q into runaway
        // territory (e.g. 10^(1200/200) = 1e6) and collapse α toward zero,
        // producing a filter that barely damps at all. Spec §10.5 "Out-of-Range
        // Values" permits substitution of the nearest realizable value.
        this._filterQ = Math.max(
            0,
            Math.min(
                960,
                (channel.aweFilterQActive ? channel.aweFilterQCb : gen[GeneratorType.InitialFilterQ]) +
                    this._modContrib[GeneratorType.InitialFilterQ] +
                    (cc[71] - 64) * 50
            )
        );
        this._modEnvToFilterFc = genValues[GeneratorType.ModEnvToFilterFc];
        this._modLfoToFilterFc = genValues[GeneratorType.ModLfoToFilterFc];

        // ---- DAW-level channel gain (mixVolume from the owning Channel object) ----
        this._mixVolume = this._channelRef.mixVolume;

        // ---- Effects sends: clamp to [0, 1000] then normalise to [0, 1] (SF2 §8.1.3) ----
        this.reverbSend =
            Math.max(
                0,
                Math.min(1000, gen[GeneratorType.ReverbEffectsSend] + this._modContrib[GeneratorType.ReverbEffectsSend])
            ) / 1000;
        this.chorusSend =
            Math.max(
                0,
                Math.min(1000, gen[GeneratorType.ChorusEffectsSend] + this._modContrib[GeneratorType.ChorusEffectsSend])
            ) / 1000;

        // GS drum reverb/chorus send overrides: replace the SF2 send level
        // with the NRPN value when set (>= 0). Maps [0, 127] → [0, 1].
        if (isDrumChannel) {
            const drumReverb = drumParams.reverbSend[this.key];
            if (drumReverb >= 0) {
                this.reverbSend = drumReverb / 127;
            }
            const drumChorus = drumParams.chorusSend[this.key];
            if (drumChorus >= 0) {
                this.chorusSend = drumChorus / 127;
            }
        }

        // ---- Delay send: CC94 (Variation/Delay Send) read directly from channel ----
        // CC94 is not part of the SF2 default modulators. Normalise [0, 127] → [0, 1].
        this.delaySend = cc[94] / 127;
    }

    /**
     * Renders `count` samples into the stereo output buffers starting at `offset`,
     * accumulating onto any existing content.
     *
     * Once per call: re-evaluates modulators (`updateParameters`), updates the filter
     * coefficients from the modulated cutoff (mod-env and mod-LFO snapshots from the end
     * of the previous block) and sets up a linear ramp of the base gain from the previous
     * call's value to the new target (zipper suppression for CC7/CC11/mix volume, as
     * FluidSynth `fluid_rvoice.c:91-103` and SpessaSynth `render_voice.ts`).
     *
     * The samples are then rendered in chunks of at most `SynthConstants.ControlBlockSize`:
     * envelopes and LFOs, pitch (once per call when no pitch modulation is active), then one
     * loop for oscillator, filter, gain, pan and the dry/send bus accumulation (non-linear
     * interpolation modes render the oscillator into a buffer first). Sets `isActive = false`
     * when the volume envelope or oscillator finishes.
     * In `silentMode` the gain ramps to 0; then all state advances but nothing is filtered or written.
     *
     * @param left        Left-channel dry accumulation buffer.
     * @param right       Right-channel dry accumulation buffer.
     * @param reverbLeft  Left reverb send accumulation buffer.
     * @param reverbRight Right reverb send accumulation buffer.
     * @param chorusLeft  Left chorus send accumulation buffer.
     * @param chorusRight Right chorus send accumulation buffer.
     * @param delayLeft   Left delay send accumulation buffer.
     * @param delayRight  Right delay send accumulation buffer.
     * @param offset      Sample index within the buffers to begin writing.
     * @param count       Number of samples to render.
     */
    processBlock(
        left: Float32Array,
        right: Float32Array,
        reverbLeft: Float32Array,
        reverbRight: Float32Array,
        chorusLeft: Float32Array,
        chorusRight: Float32Array,
        delayLeft: Float32Array,
        delayRight: Float32Array,
        offset: int32,
        count: int32
    ): void {
        if (!this.isActive) {
            return;
        }

        this.updateParameters();

        // Floating-point values reach the DSP objects through fields and typed arrays, never
        // as call arguments or return values: on the JS target those are boxed whenever the
        // call is not inlined, which would allocate on every block.
        if (!this.silentMode) {
            const filterCutoffCents =
                this._filterFc +
                this._modEnvLevel * this._modEnvToFilterFc +
                this._modLfo.currentValue * this._modLfoToFilterFc;
            const filter = this._filter;
            if (filterCutoffCents !== filter.cutoffCents || this._filterQ !== filter.resonanceCB) {
                filter.cutoffCents = filterCutoffCents;
                filter.resonanceCB = this._filterQ;
                filter.applyParameters(this._sampleRate);
            }
        }

        // Only the block-rate part (`_initialAttCB × _mixVolume`) is ramped; the envelope
        // and the mod-LFO tremolo multiply in per sample. Sample 0 uses `_prevGain`
        // unchanged (continuous with the previous block), as in FluidSynth.
        const cbTable = MathTables.centibelsToLinear;
        const attCB = this._initialAttCB;
        const targetGain = this.silentMode
            ? 0
            : (attCB <= 0 ? cbTable[0] : attCB >= 1440 ? cbTable[1440] : cbTable[(attCB + 0.5) | 0]) * this._mixVolume;
        this._gainInc = count > 0 ? (targetGain - this._prevGain) / count : 0;

        // Without portamento or LFO/modEnv pitch depth the pitch is constant for the whole
        // call, so the oscillator increment is computed once per chunk.
        const blockPitch =
            !this._portamentoActive &&
            this._vibLfoToPitch === 0 &&
            this._modLfoToPitch === 0 &&
            this._modEnvToPitch === 0;
        if (blockPitch) {
            this._buffers.pitch[0] = this._basePitchCents + this.perNoteBendCents;
        }

        const chunk: int32 = SynthConstants.ControlBlockSize;
        const minNote: int32 = Voice._minNoteSamples(this._sampleRate);
        for (let done = 0; done < count; done += chunk) {
            const n: int32 = count - done < chunk ? count - done : chunk;
            if (this._noteOffPending && this._ageSamples >= minNote) {
                this.noteOff();
            }
            if (this._ageSamples < minNote) {
                this._ageSamples += n;
            }
            this._renderChunk(
                left,
                right,
                reverbLeft,
                reverbRight,
                chorusLeft,
                chorusRight,
                delayLeft,
                delayRight,
                offset + done,
                n,
                blockPitch
            );
        }

        // After an audible call the accumulator reaches `targetGain` up to rounding;
        // snapping prevents drift, and brings a fading voice in silentMode to exactly 0.
        this._prevGain = targetGain;

        if (this._volEnv.finished || this._oscillator.finished) {
            this.isActive = false;
        }
    }

    /**
     * Renders one chunk of at most `ControlBlockSize` samples; see `processBlock`.
     *
     * The volume envelope is rendered per sample (constant stretches as fills). The mod
     * envelope and the LFOs are produced per sample only where a per-sample destination
     * needs them (pitch, tremolo); otherwise they are advanced in one step and only their
     * block-boundary values are read (filter cutoff).
     */
    private _renderChunk(
        left: Float32Array,
        right: Float32Array,
        reverbLeft: Float32Array,
        reverbRight: Float32Array,
        chorusLeft: Float32Array,
        chorusRight: Float32Array,
        delayLeft: Float32Array,
        delayRight: Float32Array,
        offset: int32,
        count: int32,
        blockPitch: boolean
    ): void {
        const buffers = this._buffers;
        const modLfo = buffers.modLfo;
        const samples = buffers.samples;

        const volEnv = buffers.volEnv;
        this._volEnv.renderBlock(volEnv, count);

        const modEnvToPitch = !blockPitch && this._modEnvToPitch !== 0;
        if (modEnvToPitch) {
            this._modEnv.renderBlock(buffers.modEnv, count);
        } else {
            this._modEnv.advance(count);
        }
        this._modEnvLevel = this._modEnv.value;

        const tremolo = this._modLfoToVolCB !== 0;
        const modLfoToPitch = !blockPitch && this._modLfoToPitch !== 0;
        if (tremolo || modLfoToPitch) {
            this._modLfo.renderBlock(modLfo, count);
        } else {
            this._modLfo.advance(count);
        }
        const vibLfoToPitch = !blockPitch && this._vibLfoToPitch !== 0;
        if (vibLfoToPitch) {
            this._vibLfo.renderBlock(buffers.vibLfo, count);
        } else {
            this._vibLfo.advance(count);
        }

        if (!blockPitch) {
            this._renderPitch(count, modEnvToPitch, modLfoToPitch, vibLfoToPitch);
        }
        const osc = this._oscillator;
        const pitchPerSample = !blockPitch;
        if (this.silentMode && this._prevGain === 0) {
            osc.render(samples, buffers.pitch, count, pitchPerSample);
            return;
        }

        const linear = osc.interpolationMode === InterpolationMode.Linear;
        if (!linear) {
            osc.render(samples, buffers.pitch, count, pitchPerSample);
        }
        this._mixChunk(
            left,
            right,
            reverbLeft,
            reverbRight,
            chorusLeft,
            chorusRight,
            delayLeft,
            delayRight,
            offset,
            count,
            pitchPerSample,
            linear
        );
    }

    /**
     * Filters, applies gain and pan to, and accumulates one chunk into the dry and send buses. With
     * `linear` the oscillator's linear interpolation runs in the same loop (on the oscillator's state),
     * otherwise the chunk is read from `VoiceRenderBuffers.samples`. One loop lets the filter's
     * latency-bound recursion overlap the sample reads and the bus writes; the samples equal those of
     * `Oscillator.render` followed by `BiQuadFilter.processBlock`.
     */
    private _mixChunk(
        left: Float32Array,
        right: Float32Array,
        reverbLeft: Float32Array,
        reverbRight: Float32Array,
        chorusLeft: Float32Array,
        chorusRight: Float32Array,
        delayLeft: Float32Array,
        delayRight: Float32Array,
        offset: int32,
        count: int32,
        pitchPerSample: boolean,
        linear: boolean
    ): void {
        const buffers = this._buffers;
        const samples = buffers.samples;
        const volEnv = buffers.volEnv;
        const modLfo = buffers.modLfo;
        const tremolo = this._modLfoToVolCB !== 0;
        const osc = this._oscillator;
        const pitch = buffers.pitch;
        const ratio = osc._sampleRateRatio;
        const rootCents = osc._rootCents;
        let inc = linear ? ratio * SynthHelper.centsToMultiplier(pitch[0] - rootCents) : 0;
        // Per-sample increments are computed ahead of the loop: with the pitch conversion inside,
        // V8 compiles the loop markedly slower.
        const increments = buffers.increment;
        if (linear && pitchPerSample) {
            for (let i = 0; i < count; i++) {
                increments[i] = ratio * SynthHelper.centsToMultiplier(pitch[i] - rootCents);
            }
        }
        const data = osc._sampleData;
        const end: int32 = osc._sampleEnd;
        const looping = osc._isLooping;
        const loopStart: int32 = osc._loopStart;
        const loopEnd: int32 = osc._loopEnd;
        const loopLen: int32 = loopEnd - loopStart;
        // The interpolation partner of the last point before the seam is loopStart (SF2 §6.3 p.20-21;
        // FluidSynth fluid_rvoice_dsp.cpp:235-241).
        const seam: int32 = looping ? loopEnd : end;
        const seamTarget: int32 = looping ? loopStart : end;
        let pos = osc._position;
        let done = osc._done;
        let wrapped = osc._wrapped;

        const filter = this._filter;
        const filtered = !filter._bypassed;
        const inGain = filter._inGain;
        const c1 = filter._c1;
        const c2 = filter._c2;
        const c3 = filter._c3;
        let ic1eq = filter._s1;
        let ic2eq = filter._s2;

        // `_lfoVolNeedsClamp` maps the cB-space clamp `attenuation ≥ 0` into linear
        // space: the tremolo never lifts the gain above `_mixVolume`.
        const cbTable = MathTables.centibelsToLinear;
        const boostTable = MathTables.centibelsToBoost;
        const lfoToVolCB = this._modLfoToVolCB;
        const lfoNeedsClamp = this._lfoVolNeedsClamp;
        const mixVolume = this._mixVolume;
        const leftGain = this._leftGain;
        const rightGain = this._rightGain;
        const reverbSend = this.reverbSend;
        const chorusSend = this.chorusSend;
        const delaySend = this.delaySend;
        const gainInc = this._gainInc;
        const toReverb = this.reverbBusActive && reverbSend !== 0;
        const toChorus = this.chorusBusActive && chorusSend !== 0;
        const toDelay = delaySend !== 0;
        let gain = this._prevGain;
        for (let i = 0; i < count; i++) {
            let x = 0;
            if (linear) {
                if (pitchPerSample) {
                    inc = increments[i];
                }
                if (!done) {
                    const posInt: int32 = pos | 0;
                    const frac = pos - posInt;
                    const s0 = data.getSample(posInt);
                    const s1 = data.getSample(posInt + 1 < seam ? posInt + 1 : seamTarget);
                    x = (s0 + frac * (s1 - s0)) * Voice._inv32768;
                    pos += inc;
                    if (looping) {
                        if (pos >= loopEnd) {
                            pos = loopStart + ((pos - loopStart) % loopLen);
                            wrapped = true;
                        }
                    } else if (pos >= end) {
                        done = true;
                    }
                }
            } else {
                x = samples[i];
            }
            // State-variable filter, as BiQuadFilter.processBlock.
            const v3 = inGain * x - ic2eq;
            const v1 = c1 * ic1eq + c2 * v3;
            const v2 = ic2eq + c2 * ic1eq + c3 * v3;
            ic1eq = 2 * v1 - ic1eq;
            ic2eq = 2 * v2 - ic2eq;
            if (filtered) {
                x = v2;
            }

            let finalGain = gain;
            if (tremolo) {
                // A positive excursion of a positive depth raises the volume (SF2 §8.1.3 gen 13).
                const cb = modLfo[i] * lfoToVolCB;
                if (cb >= 0) {
                    finalGain *= cb >= 1440 ? boostTable[1440] : boostTable[((cb + 0.5) | 0) as int32];
                } else {
                    finalGain *= cb <= -1440 ? cbTable[1440] : cbTable[((0.5 - cb) | 0) as int32];
                }
                if (lfoNeedsClamp && finalGain > mixVolume) {
                    finalGain = mixVolume;
                }
            }
            const sample = x * (volEnv[i] * finalGain);
            gain += gainInc;

            const dryL = sample * leftGain;
            const dryR = sample * rightGain;
            const j: int32 = offset + i;
            left[j] += dryL;
            right[j] += dryR;
            if (toReverb) {
                reverbLeft[j] += dryL * reverbSend;
                reverbRight[j] += dryR * reverbSend;
            }
            if (toChorus) {
                chorusLeft[j] += dryL * chorusSend;
                chorusRight[j] += dryR * chorusSend;
            }
            if (toDelay) {
                delayLeft[j] += dryL * delaySend;
                delayRight[j] += dryR * delaySend;
            }
        }
        this._prevGain = gain;
        if (linear) {
            osc._position = pos;
            osc._done = done;
            osc._wrapped = wrapped;
            osc._increment = inc;
        }
        // On silence the states would stay denormal numbers, which are many times slower to calculate with.
        filter._s1 = Math.abs(ic1eq) < 1e-20 ? 0 : ic1eq;
        filter._s2 = Math.abs(ic2eq) < 1e-20 ? 0 : ic2eq;
    }

    /**
     * Fills the pitch buffer with base + portamento + pitch bend + the per-sample pitch
     * modulators that are active (absolute cents) for `count` samples, advancing the
     * portamento glide.
     */
    private _renderPitch(count: int32, modEnvToPitch: boolean, modLfoToPitch: boolean, vibLfoToPitch: boolean): void {
        const buffers = this._buffers;
        const pitch = buffers.pitch;
        const modEnv = buffers.modEnv;
        const modLfo = buffers.modLfo;
        const vibLfo = buffers.vibLfo;
        const basePitch = this._basePitchCents;
        const bend = this.perNoteBendCents;
        const vibDepth = this._vibLfoToPitch;
        const modLfoDepth = this._modLfoToPitch;
        const modEnvDepth = this._modEnvToPitch;
        for (let i = 0; i < count; i++) {
            // The portamento offset shifts the base pitch toward the glide source.
            let portamentoCents = 0;
            if (this._portamentoActive) {
                const currentCents =
                    this._portamentoSourceCents +
                    (this._portamentoTargetCents - this._portamentoSourceCents) * this._portamentoProgress;
                portamentoCents = currentCents - this._portamentoTargetCents;
                this._portamentoProgress += this._portamentoRate;
                if (this._portamentoProgress >= 1.0) {
                    this._portamentoProgress = 1.0;
                    this._portamentoActive = false;
                    portamentoCents = 0;
                }
            }
            let cents = basePitch + portamentoCents + bend;
            if (vibLfoToPitch) {
                cents += vibLfo[i] * vibDepth;
            }
            if (modLfoToPitch) {
                cents += modLfo[i] * modLfoDepth;
            }
            if (modEnvToPitch) {
                cents += modEnv[i] * modEnvDepth;
            }
            pitch[i] = cents;
        }
    }
}

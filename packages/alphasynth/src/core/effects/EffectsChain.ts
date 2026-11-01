import { ChorusEffect } from '@coderline/alphasynth/core/effects/ChorusEffect';
import { DelayEffect } from '@coderline/alphasynth/core/effects/DelayEffect';
import { ReverbEffect } from '@coderline/alphasynth/core/effects/ReverbEffect';
import { SynthConstants } from '@coderline/alphasynth/core/SynthConstants';

/**
 * GS reverb type parameter set for Freeverb approximation.
 * @record
 *
 * @internal
 */
export interface ReverbParams {
    roomSize: number;
    damping: number;
    width: number;
}

/**
 * GS chorus type parameter set.
 * @record
 *
 * @internal
 */
export interface ChorusParams {
    rate: number;
    depth: number;
    feedback: number;
}

/**
 * Manages the parallel reverb, chorus, and delay send buses for the synthesis
 * pipeline.
 *
 * Each audio block, the synthesizer accumulates per-voice contributions into
 * dedicated reverb, chorus, and delay send buffers (scaled by `voice.reverbSend`,
 * `voice.chorusSend`, and `voice.delaySend`). `processBlock` then drives all
 * three effects with those send buses and mixes the wet returns back into the
 * main dry output buffers.
 *
 * All internal buffers are pre-allocated at construction time so that
 * `processBlock` performs zero heap allocations.
 *
 * GS SysEx reverb/chorus type messages are dispatched here via `setReverbType`
 * and `setChorusType`, which map the GS type number to a parameter set and
 * reconfigure the underlying effect.
 *
 * @internal
 */
export class EffectsChain {
    // ---- GS Reverb Type → Freeverb parameter lookup (address 40 01 30) ----
    // Types 0–5 map to Freeverb parameter sets. Types 6–7 (delay-based) fall
    // back to Hall 1 since the delay effect has its own send bus.
    private static readonly _reverbParams: Array<ReverbParams> = [
        { roomSize: 0.3, damping: 0.7, width: 0.5 }, // 0: Room 1
        { roomSize: 0.4, damping: 0.6, width: 0.6 }, // 1: Room 2
        { roomSize: 0.5, damping: 0.5, width: 0.7 }, // 2: Room 3
        { roomSize: 0.7, damping: 0.4, width: 0.9 }, // 3: Hall 1
        { roomSize: 0.85, damping: 0.3, width: 1.0 }, // 4: Hall 2
        { roomSize: 0.6, damping: 0.8, width: 1.0 }, // 5: Plate
        { roomSize: 0.7, damping: 0.4, width: 0.9 }, // 6: Delay → fallback Hall 1
        { roomSize: 0.7, damping: 0.4, width: 0.9 } // 7: Panning Delay → fallback Hall 1
    ];

    // ---- GS Chorus Type → chorus parameter lookup (address 40 01 38) ----
    // Types 0–5 map to chorus parameter sets. Types 6–7 (short delay) bypass
    // chorus; we fall back to a minimal chorus with no depth.
    private static readonly _chorusParams: Array<ChorusParams> = [
        { rate: 0.5, depth: 0.3, feedback: 0.0 }, // 0: Chorus 1
        { rate: 0.8, depth: 0.5, feedback: 0.1 }, // 1: Chorus 2
        { rate: 1.1, depth: 0.7, feedback: 0.2 }, // 2: Chorus 3
        { rate: 1.5, depth: 0.9, feedback: 0.3 }, // 3: Chorus 4
        { rate: 0.5, depth: 0.5, feedback: 0.6 }, // 4: Feedback Chorus
        { rate: 0.3, depth: 0.8, feedback: 0.7 }, // 5: Flanger
        { rate: 0.5, depth: 0.0, feedback: 0.0 }, // 6: Short Delay → bypass (no modulation)
        { rate: 0.5, depth: 0.0, feedback: 0.0 } // 7: Short Delay FB → bypass
    ];

    private readonly _reverb: ReverbEffect;
    private readonly _chorus: ChorusEffect;
    private readonly _delay: DelayEffect;

    private _reverbEnabled: boolean = false;
    private _chorusEnabled: boolean = false;
    /** Host switched reverb off (-1); stays off until the host selects a type again. */
    private _reverbBypassed: boolean = false;
    /** Host switched chorus off (-1); stays off until the host selects a type again. */
    private _chorusBypassed: boolean = false;

    /** True when the reverb unit consumes its send bus (a reverb type is selected). */
    get reverbEnabled(): boolean {
        return this._reverbEnabled;
    }

    /** True when the chorus unit consumes its send bus (a chorus type is selected). */
    get chorusEnabled(): boolean {
        return this._chorusEnabled;
    }

    /** Pre-allocated wet return buffers written by each effect (size = ControlBlockSize). */
    private readonly _reverbReturnLeft: Float32Array;
    private readonly _reverbReturnRight: Float32Array;
    private readonly _chorusReturnLeft: Float32Array;
    private readonly _chorusReturnRight: Float32Array;
    private readonly _delayReturnLeft: Float32Array;
    private readonly _delayReturnRight: Float32Array;

    /**
     * @param sampleRate Host audio sample rate in Hz; forwarded to all effects
     *   so their delay line sizes are correctly tuned.
     */
    constructor(sampleRate: number) {
        this._reverb = new ReverbEffect(sampleRate);
        this._chorus = new ChorusEffect(sampleRate);
        this._delay = new DelayEffect(sampleRate);
        this._reverbReturnLeft = new Float32Array(SynthConstants.ControlBlockSize);
        this._reverbReturnRight = new Float32Array(SynthConstants.ControlBlockSize);
        this._chorusReturnLeft = new Float32Array(SynthConstants.ControlBlockSize);
        this._chorusReturnRight = new Float32Array(SynthConstants.ControlBlockSize);
        this._delayReturnLeft = new Float32Array(SynthConstants.ControlBlockSize);
        this._delayReturnRight = new Float32Array(SynthConstants.ControlBlockSize);
    }

    /**
     * Processes the reverb, chorus, and delay send buses and mixes the wet
     * returns into the dry output buffers.
     *
     * The send buses (`reverbSendLeft` etc.) are populated by the synthesizer
     * before this call; they must not be the same objects as `dryLeft` / `dryRight`.
     *
     * @param dryLeft         Left main bus (modified in-place: wet returns added).
     * @param dryRight        Right main bus (modified in-place).
     * @param reverbSendLeft  Left reverb send bus (read only).
     * @param reverbSendRight Right reverb send bus (read only).
     * @param chorusSendLeft  Left chorus send bus (read only).
     * @param chorusSendRight Right chorus send bus (read only).
     * @param delaySendLeft   Left delay send bus (read only).
     * @param delaySendRight  Right delay send bus (read only).
     * @param count           Number of samples to process, at most `SynthConstants.ControlBlockSize`
     *                        (the size of the wet-return scratch buffers).
     */
    processBlock(
        dryLeft: Float32Array,
        dryRight: Float32Array,
        reverbSendLeft: Float32Array,
        reverbSendRight: Float32Array,
        chorusSendLeft: Float32Array,
        chorusSendRight: Float32Array,
        delaySendLeft: Float32Array,
        delaySendRight: Float32Array,
        count: number
    ): void {
        if (this._reverbEnabled) {
            this._reverb.processStereo(
                reverbSendLeft,
                reverbSendRight,
                this._reverbReturnLeft,
                this._reverbReturnRight,
                count
            );
        }

        if (this._chorusEnabled) {
            this._chorus.processStereo(
                chorusSendLeft,
                chorusSendRight,
                this._chorusReturnLeft,
                this._chorusReturnRight,
                count
            );
        }

        const delayActive = !(this._reverbBypassed && this._chorusBypassed);
        if (delayActive) {
            this._delay.processStereo(
                delaySendLeft,
                delaySendRight,
                this._delayReturnLeft,
                this._delayReturnRight,
                count
            );
        }

        for (let i = 0; i < count; i++) {
            if (this._reverbEnabled) {
                dryLeft[i] += this._reverbReturnLeft[i];
                dryRight[i] += this._reverbReturnRight[i];
            }
            if (this._chorusEnabled) {
                dryLeft[i] += this._chorusReturnLeft[i];
                dryRight[i] += this._chorusReturnRight[i];
            }
            if (delayActive) {
                dryLeft[i] += this._delayReturnLeft[i];
                dryRight[i] += this._delayReturnRight[i];
            }
        }
    }

    /**
     * Host-level reverb selection. -1 bypasses the reverb until the host
     * selects a type again; the bypass survives MIDI resets and SysEx type
     * messages ({@link applyReverbTypeSysEx}). When reverb and chorus are both
     * bypassed the delay send bus is bypassed too ("effects off").
     *
     * @param type GS reverb type number (-1 = off, 0–7 = named type).
     */
    setReverbType(type: number): void {
        if (type < 0) {
            this._reverbBypassed = true;
            this._reverbEnabled = false;
            this._resetDelayIfBypassed();
            return;
        }
        this._reverbBypassed = false;
        this._applyReverbType(type);
    }

    /**
     * Host-level chorus selection; see {@link setReverbType} for the bypass
     * semantics.
     *
     * @param type GS chorus type number (-1 = off, 0–7 = named type).
     */
    setChorusType(type: number): void {
        if (type < 0) {
            this._chorusBypassed = true;
            this._chorusEnabled = false;
            this._resetDelayIfBypassed();
            return;
        }
        this._chorusBypassed = false;
        this._applyChorusType(type);
    }

    /**
     * Reverb type from MIDI content (GS SysEx address `40 01 30`, reset
     * defaults). Ignored while the host has the reverb bypassed (FluidSynth
     * `synth.reverb.active`); out-of-range values are ignored.
     */
    applyReverbTypeSysEx(type: number): void {
        if (!this._reverbBypassed && type >= 0) {
            this._applyReverbType(type);
        }
    }

    /** Chorus type from MIDI content (GS SysEx address `40 01 38`); see {@link applyReverbTypeSysEx}. */
    applyChorusTypeSysEx(type: number): void {
        if (!this._chorusBypassed && type >= 0) {
            this._applyChorusType(type);
        }
    }

    // Types 6–7 (delay-based) use the Hall 1 parameter set; the delay effect has its own send bus.
    private _applyReverbType(type: number): void {
        if (type >= EffectsChain._reverbParams.length) {
            return;
        }
        this._reverbEnabled = true;
        const p = EffectsChain._reverbParams[type];
        this._reverb.setParameters(p.roomSize, p.damping, p.width);
    }

    // Types 6–7 (short delay) set the depth to 0, which bypasses the modulation.
    private _applyChorusType(type: number): void {
        if (type >= EffectsChain._chorusParams.length) {
            return;
        }
        this._chorusEnabled = true;
        const p = EffectsChain._chorusParams[type];
        this._chorus.setParameters(p.rate, p.depth, p.feedback);
    }

    private _resetDelayIfBypassed(): void {
        if (this._reverbBypassed && this._chorusBypassed) {
            this._delay.reset();
        }
    }

    /** Clears all reverb, chorus, and delay internal state. */
    reset(): void {
        this._reverb.reset();
        this._chorus.reset();
        this._delay.reset();
    }
}

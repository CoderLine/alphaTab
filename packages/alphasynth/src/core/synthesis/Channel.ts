import { SynthHelper } from '@coderline/alphasynth/core/core/SynthHelper';
import { BankSelectMode } from '@coderline/alphasynth/core/core/SynthTypes';
import { DrumParameters } from '@coderline/alphasynth/core/synthesis/DrumParameters';

/**
 * Per-channel MIDI state for one of the 16 GM/GS channels.
 *
 * Tracks raw CC values, pitch bend, RPN state, and DAW-level mix controls.
 * The voice engine reads `isSustainOn`, `getBank()`, `getPitchBendCents()`, and the
 * CC values directly; the owning `Synthesizer` is responsible for acting on
 * control changes that affect active voices (e.g. releasing sustained voices
 * when CC64 drops below 64).
 *
 * CC default values follow the General MIDI specification:
 * CC7=100 (volume), CC10=64 (pan, centre), CC11=127 (expression),
 * CC91=40 (reverb send), CC100/101=127 (RPN null).
 *
 * @internal
 */
export class Channel {
    /** 0-based MIDI channel index (0–15). */
    readonly index: number;

    /**
     * Raw MIDI CC values indexed 0–127. Updated by `handleControlChange`;
     * read directly by the voice engine for volume (CC7), expression (CC11),
     * sustain (CC64), and pan (CC10) routing. CC10 holds the pan override while one is set.
     */
    readonly ccValues: Int32Array;

    /**
     * Channel (mono) aftertouch pressure value (0–127).
     * Updated by `applyChannelPressure`; read by `ModulatorProcessor.evaluateSource`
     * for default modulator #3 (channel pressure → VibLfoToPitch, SF2 §8.5.2).
     */
    channelPressure: number = 0;

    /**
     * MIDI key of the most recently played note on this channel.
     * Used by portamento (CC65) to determine the glide source pitch.
     * -1 means no note has been played yet (first note on channel skips portamento).
     */
    lastPlayedNote: number = -1;

    /**
     * One-shot portamento source note set by CC84 (Portamento Control).
     * When >= 0, the next noteOn on this channel glides from this note number
     * regardless of CC65 state. Consumed (reset to -1) after one use.
     */
    portamentoControlNote: number = -1;

    /**
     * Incremented whenever controller state read by modulator sources changes (CCs, pitch wheel,
     * pitch wheel sensitivity, channel pressure); voices skip re-evaluating their modulators and the
     * parameters derived from controller state while it is unchanged. Every write to state that
     * `Voice.updateParameters` reads (CCs, NRPN drum and AWE filter state) must bump it.
     */
    modulationVersion: number = 0;

    private _pitchBend: number = 8192;
    /** Per-key bend offsets from centre in 14-bit wheel units; 0 = none. */
    private readonly _noteBend: Float64Array = new Float64Array(128);
    /**
     * Pitch bend sensitivity in semitones, set via RPN 0,0 Data Entry (CC6).
     * Default 2 semitones (GM standard).
     */
    private _pitchBendSensitivity: number = 2;
    /**
     * Channel fine tuning in cents, set via RPN 0,1 Data Entry (CC6 MSB).
     * Range ≈ ±100 cents. Default 0 cents.
     */
    private _fineTuningCents: number = 0;
    /**
     * Channel coarse tuning in semitones (as cents), set via RPN 0,2 Data Entry (CC6 MSB).
     * Range ±63 semitones. Default 0 cents.
     */
    private _coarseTuningCents: number = 0;

    /**
     * Tracks whether the last parameter-number select was NRPN (CC98/CC99)
     * or RPN (CC100/CC101). When true, CC6/CC38 data entry targets the NRPN;
     * when false, it targets the RPN.
     */
    private _nrpnActive: boolean = false;

    /** True while an AWE32 filter-cutoff NRPN (CC99 = 127, CC98 = 21) overrides InitialFilterFc. */
    aweFilterFcActive: boolean = false;
    /** Absolute cutoff in cents set by the AWE32 filter-cutoff NRPN; valid while `aweFilterFcActive`. */
    aweFilterFcCents: number = 0;
    /** True while an AWE32 filter-Q NRPN (CC99 = 127, CC98 = 22) overrides InitialFilterQ. */
    aweFilterQActive: boolean = false;
    /** Resonance in centibels set by the AWE32 filter-Q NRPN; valid while `aweFilterQActive`. */
    aweFilterQCb: number = 0;

    /** DAW-level output gain in [0, 1], independent of MIDI CC7. */
    mixVolume: number = 1.0;
    /** MIDI program played instead of the song's bank and program; -1 = as in the song. */
    programOverride: number = -1;
    private _panOverride: number = -1;
    /** The song's CC10, tracked while `_panOverride` replaces it in `ccValues`. */
    private _songPan: number = 64;
    /** When true, this channel produces no audio output. */
    muted: boolean = false;
    /** When true, only channels with `solo = true` are audible. */
    solo: boolean = false;
    /**
     * Chromatic transpose offset in semitones added on top of pitch bend.
     * Useful for real-time transposition without affecting recorded MIDI data.
     */
    transposeSemitones: number = 0;

    /**
     * When true, this channel routes to percussion bank 128 regardless of CC0 and CC32.
     * Set by GS SysEx "Use for Rhythm Part" (F0 41 10 42 12 40 1X 15 01/02)
     * or by the default channel 9 assignment.
     */
    isPercussion: boolean = false;

    /**
     * Per-note drum parameter overrides set via GS NRPN data entry.
     * Only meaningful on percussion channels; allocated once per channel.
     */
    readonly drumParameters: DrumParameters = new DrumParameters();

    /**
     * @param index 0-based MIDI channel index (0–15).
     */
    constructor(index: number) {
        this.index = index;
        this.ccValues = new Int32Array(128);
        this.resetControllers();
    }

    /** True when the sustain pedal is held (CC64 ≥ 64). */
    get isSustainOn(): boolean {
        return this.ccValues[64] >= 64;
    }

    /**
     * Bank number matched against SF2 `phdr.wBank` for the channel's next note.
     *
     * Percussion channels (channel 9 by default, or any channel switched via
     * GS SysEx "Use for Rhythm Part") return 128 in every mode; other channels
     * combine CC0 and CC32 as `mode` defines ({@link Channel.melodicBank}), or use
     * bank 0 while {@link programOverride} is set.
     */
    getBank(mode: BankSelectMode): number {
        if (this.isPercussion) {
            return 128;
        }
        if (this.programOverride >= 0) {
            return 0;
        }
        return Channel.melodicBank(mode, this.ccValues[0], this.ccValues[32]);
    }

    /**
     * Bank number of a melodic channel from its Bank Select bytes.
     *
     * @param msb Bank Select MSB (CC0, 0–127).
     * @param lsb Bank Select LSB (CC32, 0–127).
     * @returns `msb` in GS mode, `msb × 128 + lsb` in MMA mode.
     */
    static melodicBank(mode: BankSelectMode, msb: number, lsb: number): number {
        if (mode === BankSelectMode.Mma) {
            return ((msb & 0x7f) << 7) | (lsb & 0x7f);
        }
        return msb & 0x7f;
    }

    /** CC10 value replacing the song's; -1 = as in the song. */
    get panOverride(): number {
        return this._panOverride;
    }

    set panOverride(pan: number) {
        this._panOverride = pan;
        this._updatePan();
        this.modulationVersion++;
    }

    private _updatePan(): void {
        this.ccValues[10] = this._panOverride >= 0 ? this._panOverride : this._songPan;
    }

    /** Pitch wheel position in 14-bit units (0–16383, 8192 = centre); modulator source 14 (SF2 §8.2.1). */
    get pitchBendValue(): number {
        return this._pitchBend;
    }

    /** Pitch wheel sensitivity in semitones (RPN 0,0 including its cents part); modulator source 16 (SF2 §8.2.1). */
    get pitchBendSensitivitySemitones(): number {
        return this._pitchBendSensitivity;
    }

    /**
     * Transpose and channel tuning in cents, without the pitch wheel. The wheel reaches the voices
     * through default modulator #10 (SF2 §8.4.10).
     */
    getTuningCents(): number {
        return this.transposeSemitones * 100 + this._fineTuningCents + this._coarseTuningCents;
    }

    /**
     * Current pitch offset in cents, combining pitch bend wheel and transpose.
     *
     * Formula: `((bend − 8192) / 8192) × sensitivity × 100 + transpose × 100`.
     * Sensitivity is set via RPN 0,0 (default 2 semitones).
     *
     * @returns Pitch offset in cents (negative = flat, positive = sharp).
     */
    getPitchBendCents(): number {
        const bendNorm = (this._pitchBend - 8192) / 8192.0;
        return (
            bendNorm * this._pitchBendSensitivity * 100 +
            this.transposeSemitones * 100 +
            this._fineTuningCents +
            this._coarseTuningCents
        );
    }

    /**
     * Sets the per-key pitch bend.
     *
     * @param key   MIDI key (0–127); other values are ignored.
     * @param value Bend in 14-bit wheel units; 8192 is centre.
     */
    setNoteBend(key: number, value: number): void {
        if (key >= 0 && key < 128) {
            this._noteBend[key] = SynthHelper.clamp(value, 0, 16384) - 8192;
        }
    }

    /** Returns the per-key bend offset from centre in 14-bit wheel units (0 = none). */
    getNoteBendOffset(key: number): number {
        return key >= 0 && key < 128 ? this._noteBend[key] : 0;
    }

    /** Clears the per-key bend of one key. */
    clearNoteBend(key: number): void {
        if (key >= 0 && key < 128) {
            this._noteBend[key] = 0;
        }
    }

    /** Clears all per-key bends. */
    clearNoteBends(): void {
        this._noteBend.fill(0);
    }

    /**
     * Converts a per-key bend offset to cents using the current bend sensitivity.
     *
     * @param offset Offset from centre in 14-bit wheel units.
     */
    noteBendOffsetToCents(offset: number): number {
        return (offset / 8192.0) * this._pitchBendSensitivity * 100;
    }

    /**
     * Sets the channel (mono) aftertouch pressure.
     *
     * @param pressure Pressure value (0–127); 0 = no pressure.
     */
    applyChannelPressure(pressure: number): void {
        this.channelPressure = SynthHelper.clamp(pressure, 0, 127);
        this.modulationVersion++;
    }

    /**
     * Sets the raw pitch bend wheel value.
     *
     * @param value 14-bit bend value in [0, 16383]; 8192 is centre (no bend).
     */
    setPitchBend(value: number): void {
        this._pitchBend = SynthHelper.clamp(value, 0, 16383);
        this.modulationVersion++;
    }

    /**
     * Handles an incoming MIDI Control Change message, updating `ccValues` and
     * any derived state.
     *
     * Handled internally:
     * - CC0 / CC32: bank select MSB / LSB (stored in `ccValues`, read by `getBank`).
     * - CC6: Data Entry MSB — applies the current RPN if non-null.
     * - CC64: sustain; callers should check `isSustainOn` after this call.
     * - CC100 / CC101: RPN LSB / MSB (stored; used by CC6 handler).
     * - CC120 / CC123: All Sound Off / All Notes Off — stored, acted on by Synthesizer.
     * - CC121: Reset All Controllers — calls `resetControllers`.
     *
     * @param cc    CC number (0–127).
     * @param value CC value (0–127).
     */
    handleControlChange(cc: number, value: number): void {
        const safeCc = cc & 0x7f;
        const safeVal = value & 0x7f;
        this.ccValues[safeCc] = safeVal;
        this.modulationVersion++;

        if (safeCc === 10) {
            this._songPan = safeVal;
            this._updatePan();
        } else if (safeCc === 6 || safeCc === 38) {
            this._applyDataEntry();
        } else if (safeCc === 96 || safeCc === 97) {
            this._handleDataIncDec(safeCc === 96);
        } else if (safeCc === 98 || safeCc === 99) {
            this._nrpnActive = true;
        } else if (safeCc === 100 || safeCc === 101) {
            this._nrpnActive = false;
        } else if (safeCc === 121) {
            this.resetControllers();
        }
    }

    /**
     * Resets all CC values and internal state to GM defaults.
     *
     * Called on CC121 (Reset All Controllers) and during construction.
     * Mix controls (`mixVolume`, `programOverride`, `panOverride`, `muted`, `solo`,
     * `transposeSemitones`) are intentionally left unchanged, as they are DAW-level settings.
     */
    resetControllers(): void {
        this.modulationVersion++;
        this.ccValues.fill(0);
        this.ccValues[7] = 100; // Channel Volume
        this._songPan = 64; // Pan (centre)
        this._updatePan();
        this.ccValues[11] = 127; // Expression
        this.ccValues[71] = 64; // Filter Resonance (neutral)
        this.ccValues[72] = 64; // Release Time (neutral)
        this.ccValues[73] = 64; // Attack Time (neutral)
        this.ccValues[74] = 64; // Brightness / Filter Cutoff (neutral)
        this.ccValues[75] = 64; // Decay Time (neutral)
        this.ccValues[76] = 64; // Vibrato Rate (neutral)
        this.ccValues[77] = 64; // Vibrato Depth (neutral)
        this.ccValues[78] = 64; // Vibrato Delay (neutral)
        this.ccValues[91] = 40; // Reverb Send
        this.ccValues[100] = 127; // RPN LSB — null (inactive)
        this.ccValues[101] = 127; // RPN MSB — null (inactive)
        this._pitchBend = 8192;
        this._noteBend.fill(0);
        this._pitchBendSensitivity = 2;
        this._fineTuningCents = 0;
        this._coarseTuningCents = 0;
        this.channelPressure = 0;
        this.lastPlayedNote = -1;
        this.portamentoControlNote = -1;
        this._nrpnActive = false;
        this.aweFilterFcActive = false;
        this.aweFilterQActive = false;
        this.drumParameters.reset();
    }

    /**
     * Applies the current Data Entry MSB (CC6) and LSB (CC38) to the selected
     * RPN or NRPN, depending on which was most recently selected.
     *
     * **RPN mode** (`_nrpnActive` false):
     * Combines CC6 and CC38 into a 14-bit value `(msb << 7) | lsb` for RPNs
     * that use fine resolution. A null RPN (CC100=127, CC101=127) is ignored.
     *
     * Supported RPNs:
     * - 0,0: Pitch Bend Sensitivity — MSB = semitones, LSB = cents.
     * - 0,1: Channel Fine Tuning — 14-bit value centered at 8192, range ±100 cents.
     * - 0,2: Channel Coarse Tuning — MSB only (semitones); LSB ignored per spec.
     *
     * **NRPN mode** (`_nrpnActive` true):
     * Reads CC99 (NRPN MSB) and CC98 (NRPN LSB). GS drum NRPNs use
     * MSB = parameter family (24/26/28/29/30), LSB = drum note number.
     * CC6 value is stored into the corresponding `DrumParameters` array.
     */
    private _applyDataEntry(): void {
        if (this._nrpnActive) {
            this._applyNrpnDataEntry();
            return;
        }

        const rpnMsb = this.ccValues[101];
        const rpnLsb = this.ccValues[100];
        if (rpnMsb === 127 && rpnLsb === 127) {
            return; // null RPN — no action
        }

        const msb = this.ccValues[6];
        const lsb = this.ccValues[38];

        if (rpnMsb === 0 && rpnLsb === 0) {
            // RPN 0,0: Pitch Bend Sensitivity — MSB = semitones, LSB = cents.
            this._pitchBendSensitivity = msb + lsb / 100.0;
        } else if (rpnMsb === 0 && rpnLsb === 1) {
            // RPN 0,1: Channel Fine Tuning — 14-bit value centered at 8192, range ±100 cents.
            const value14 = (msb << 7) | lsb;
            this._fineTuningCents = ((value14 - 8192) / 8192.0) * 100.0;
        } else if (rpnMsb === 0 && rpnLsb === 2) {
            // RPN 0,2: Channel Coarse Tuning — MSB 64 = 0 semitones, range ±63 semitones.
            // LSB is ignored per spec.
            this._coarseTuningCents = (msb - 64) * 100;
        }
    }

    /**
     * Applies Data Entry to the currently selected NRPN.
     *
     * GS drum NRPNs: NRPN MSB (CC99) selects the parameter family,
     * NRPN LSB (CC98) is the drum note number, and CC6 is the value.
     * A null NRPN (CC99=127, CC98=127) is ignored.
     */
    private _applyNrpnDataEntry(): void {
        const nrpnMsb = this.ccValues[99];
        const nrpnLsb = this.ccValues[98];
        if (nrpnMsb === 127 && nrpnLsb === 127) {
            return; // null NRPN — no action
        }

        if (nrpnMsb === 127) {
            this._applyAweNrpn(nrpnLsb, this.ccValues[38]);
            return;
        }

        const value = this.ccValues[6];
        const noteNum = nrpnLsb;

        this.drumParameters.applyNrpn(nrpnMsb, noteNum, value);
    }

    /**
     * Applies an AWE32 filter NRPN (CC99 = 127). Effect 21 sets the cutoff to
     * `100 Hz * 2^(7646 * v / 128 / 1200)` (100 Hz to 8 kHz over v = 0..127), effect 22 the resonance to
     * `200 * v / 128` cB (0 to 19.84 dB), both from the Data Entry LSB (CC38) as in FluidSynth
     * `fluid_synth.c:7818` (`fluid_synth_process_awe32_nrpn_LOCAL`, gen 21/22). The ranges follow the
     * SoundFont-Spec-Test "NRPN test - filter" README (an SF2 unipolar-linear modulator of 7646 cents / 200 cB).
     * Other AWE32 effects are ignored.
     *
     * @param effect AWE32 effect number (NRPN LSB).
     * @param value  Data entry LSB, 0..127.
     */
    private _applyAweNrpn(effect: number, value: number): void {
        if (effect === 21) {
            this.aweFilterFcCents = Channel._aweFcBaseCents + (7646 * value) / 128;
            this.aweFilterFcActive = true;
        } else if (effect === 22) {
            this.aweFilterQCb = (200 * value) / 128;
            this.aweFilterQActive = true;
        }
    }

    /** `1200 * log2(100 Hz / 8.176 Hz)`: absolute cents of the lowest AWE32 cutoff. */
    private static readonly _aweFcBaseCents: number = 4334.953192199028;

    /**
     * Handles CC96 (Data Increment) and CC97 (Data Decrement) by adjusting
     * the Data Entry MSB (CC6) and reapplying the current RPN or NRPN.
     *
     * Only acts when an RPN or NRPN is actively selected (not null 127,127).
     * Per MIDI spec, increment/decrement adjusts the MSB by 1.
     *
     * @param increment True for CC96 (increment), false for CC97 (decrement).
     */
    private _handleDataIncDec(increment: boolean): void {
        if (this._nrpnActive) {
            const nrpnMsb = this.ccValues[99];
            const nrpnLsb = this.ccValues[98];
            if (nrpnMsb === 127 && nrpnLsb === 127) {
                return; // null NRPN — no action
            }
        } else {
            const rpnMsb = this.ccValues[101];
            const rpnLsb = this.ccValues[100];
            if (rpnMsb === 127 && rpnLsb === 127) {
                return; // null RPN — no action
            }
        }

        let msb = this.ccValues[6];
        if (increment) {
            if (msb < 127) {
                msb++;
            }
        } else {
            if (msb > 0) {
                msb--;
            }
        }
        this.ccValues[6] = msb;
        this._applyDataEntry();
    }
}

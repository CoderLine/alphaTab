/**
 * Per-note drum parameter overrides set via GS NRPN data entry.
 *
 * Each of the five parameter arrays holds 128 entries (one per MIDI note).
 * A sentinel value of -1 means "not set — use default behaviour."
 * Storage is pre-allocated once per channel; lookups are O(1) array index.
 *
 * GS NRPN families (CC99 = MSB, CC98 = note number, CC6 = value):
 * - MSB 24 (0x18): Drum Pitch Coarse — centered at 64 (±63 semitones)
 * - MSB 26 (0x1A): Drum Level — 0=silent, 127=max
 * - MSB 28 (0x1C): Drum Pan — 0=random/preset, 1=left, 64=center, 127=right
 * - MSB 29 (0x1D): Drum Reverb Send — 0=dry, 127=full wet
 * - MSB 30 (0x1E): Drum Chorus Send — 0=dry, 127=full wet
 *
 * @internal
 */
export class DrumParameters {
    /** NRPN MSB value for Drum Pitch Coarse. */
    static readonly nrpnPitch: number = 24;
    /** NRPN MSB value for Drum Level. */
    static readonly nrpnLevel: number = 26;
    /** NRPN MSB value for Drum Pan. */
    static readonly nrpnPan: number = 28;
    /** NRPN MSB value for Drum Reverb Send. */
    static readonly nrpnReverbSend: number = 29;
    /** NRPN MSB value for Drum Chorus Send. */
    static readonly nrpnChorusSend: number = 30;

    /**
     * Centibels-per-unit scale for drum level override.
     * Maps [0, 127] to [960, 0] cB attenuation: `(127 - level) × levelScale`.
     * 960 cB = 96 dB ≈ silence (SF2 §8.1.3 InitialAttenuation range).
     */
    static readonly levelScale: number = 960 / 127;

    /**
     * Per-note pitch offset. 64 = no offset; <64 = lower, >64 = higher.
     * Default: 64 (no pitch change).
     */
    readonly pitch: Int32Array = new Int32Array(128);

    /**
     * Per-note level override. 0=silent, 127=max.
     * Default: -1 (use preset default).
     */
    readonly level: Int32Array = new Int32Array(128);

    /**
     * Per-note pan override. 0=random/preset default, 1=left, 64=center, 127=right.
     * Default: -1 (use preset default / CC10).
     */
    readonly pan: Int32Array = new Int32Array(128);

    /**
     * Per-note reverb send override. 0=dry, 127=full wet.
     * Default: -1 (use CC91).
     */
    readonly reverbSend: Int32Array = new Int32Array(128);

    /**
     * Per-note chorus send override. 0=dry, 127=full wet.
     * Default: -1 (use CC93).
     */
    readonly chorusSend: Int32Array = new Int32Array(128);

    constructor() {
        this.reset();
    }

    /**
     * Resets all drum parameter arrays to their default sentinel values.
     * Pitch defaults to 64 (no offset); all others default to -1 (not set).
     */
    reset(): void {
        this.pitch.fill(64);
        this.level.fill(-1);
        this.pan.fill(-1);
        this.reverbSend.fill(-1);
        this.chorusSend.fill(-1);
    }

    /**
     * Applies an NRPN data entry value to the appropriate drum parameter array.
     *
     * @param nrpnMsb NRPN MSB (CC99) — the parameter family (24/26/28/29/30).
     * @param noteNum  NRPN LSB (CC98) — the drum note number (0–127).
     * @param value    Data Entry MSB (CC6) — the parameter value.
     */
    applyNrpn(nrpnMsb: number, noteNum: number, value: number): void {
        if (noteNum < 0 || noteNum > 127) {
            return;
        }

        if (nrpnMsb === DrumParameters.nrpnPitch) {
            this.pitch[noteNum] = value;
        } else if (nrpnMsb === DrumParameters.nrpnLevel) {
            this.level[noteNum] = value;
        } else if (nrpnMsb === DrumParameters.nrpnPan) {
            this.pan[noteNum] = value;
        } else if (nrpnMsb === DrumParameters.nrpnReverbSend) {
            this.reverbSend[noteNum] = value;
        } else if (nrpnMsb === DrumParameters.nrpnChorusSend) {
            this.chorusSend[noteNum] = value;
        }
    }
}

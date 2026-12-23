/**
 * Mixer settings a one-shot sound ({@link SynthPlayer.playOneShot}) is rendered
 * with. The host sends them with every request, so the one-shot follows the
 * settings the song plays with in every playback mode.
 *
 * @record
 *
 * @internal
 */
export interface OneShotOptions {
    /** Master volume in the 14-bit convention of `SynthPlayer.setMasterVolume` (16383 = unity gain). */
    masterVolume: number;

    /** Playback speed multiplier (1 = the tempo of the MIDI). */
    playbackSpeed: number;

    /** Mix volume (linear, 1 = unity) per MIDI channel; channels not listed play at 1. */
    channelVolumes: Map<number, number>;

    /** Program (0–127) per MIDI channel played instead of the bank and program of the events. */
    channelPrograms: Map<number, number>;

    /** Pan (CC10, 0–127) per MIDI channel played instead of the pan of the events. */
    channelPans: Map<number, number>;

    /**
     * Key shift in semitones per MIDI channel, the song and live transposition
     * layers combined as the song plays them; channels not listed are not shifted.
     */
    channelTranspositions: Map<number, number>;
}

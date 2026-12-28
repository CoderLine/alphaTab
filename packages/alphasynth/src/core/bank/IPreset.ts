import type { IRegion } from '@coderline/alphasynth/core/bank/IRegion';

/**
 * A named, bank-and-program-addressed collection of resolved `IRegion` objects.
 *
 * Represents one GM/GS program entry within a sound bank. When a note-on
 * arrives, the voice engine calls `findRegions` to collect every region whose
 * key/velocity zone covers the incoming note, then spawns one voice per match.
 * Multiple regions overlapping the same key/velocity pair produce layered sound.
 *
 * @internal
 */
export interface IPreset {
    /** MIDI bank number (0–127 for melodic banks, 128 for the percussion bank). */
    readonly midiBank: number;
    /** MIDI program number (0–127). */
    readonly midiProgram: number;
    /** Human-readable preset name from the `phdr` chunk record. */
    readonly name: string;

    /**
     * Appends all regions whose key/velocity zone covers `key` and `vel` to
     * `out`, and returns the number of regions added.
     *
     * The caller supplies `out` to avoid allocating a new array on every
     * note-on event; pass the same pre-allocated array each call and clear it
     * between notes.
     *
     * @param key MIDI key number (0–127).
     * @param vel MIDI velocity (0–127).
     * @param out Array to append matching regions to.
     * @returns Number of regions appended to `out`.
     */
    findRegions(key: number, vel: number, out: Array<IRegion>): number;
}

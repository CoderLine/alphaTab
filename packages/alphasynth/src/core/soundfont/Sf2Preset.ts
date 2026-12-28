import type { IPreset } from '@coderline/alphasynth/core/bank/IPreset';
import type { IRegion } from '@coderline/alphasynth/core/bank/IRegion';
import type { Sf2Region } from '@coderline/alphasynth/core/soundfont/Sf2Region';

/**
 * `IPreset` implementation for SF2/SF3 sound banks.
 *
 * Holds the flat list of `Sf2Region` objects produced by `Sf2RegionResolver`
 * for one `phdr` entry. Regions are stored in hydra resolution order; the
 * key/velocity scan in `findRegions` is a simple linear search because the
 * number of regions per preset is small enough that a more complex spatial
 * index would not pay off.
 *
 * @internal
 */
export class Sf2Preset implements IPreset {
    readonly midiBank: number;
    readonly midiProgram: number;
    readonly name: string;
    private readonly _regions: Array<Sf2Region>;

    constructor(bank: number, program: number, name: string, regions: Array<Sf2Region>) {
        this.midiBank = bank;
        this.midiProgram = program;
        this.name = name;
        this._regions = regions;
    }

    /**
     * Appends all regions in this preset to `out` without key/velocity filtering.
     * Used by `Sf2SoundBank.decodeSamplesForPreset` to enumerate sample IDs for
     * SF3 on-demand decoding.
     *
     * @param out Array to append all regions to.
     */
    getAllRegions(out: Array<IRegion>): void {
        for (let i = 0; i < this._regions.length; i++) {
            out.push(this._regions[i]);
        }
    }

    /**
     * Appends all regions whose key/velocity zone covers `key` and `vel` to
     * `out`. Multiple regions may match for layered or velocity-split presets.
     *
     * @param key MIDI key number (0–127).
     * @param vel MIDI velocity (0–127).
     * @param out Pre-allocated array to append matching regions to.
     * @returns Number of regions appended.
     */
    findRegions(key: number, vel: number, out: Array<IRegion>): number {
        let count = 0;
        for (let i = 0; i < this._regions.length; i++) {
            const r = this._regions[i];
            if (key >= r.keyLo && key <= r.keyHi && vel >= r.velLo && vel <= r.velHi) {
                out.push(r);
                count++;
            }
        }
        return count;
    }
}

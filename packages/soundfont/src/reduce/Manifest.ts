import type { Sf2Info } from 'src/sf2/Sf2Writer';
import type { FetchSpec } from 'src/sources/Model';

/** How an existing bank is reduced to a shipped bank; `reduce-bank --manifest <name>` rebuilds it. */
export interface ReduceManifest {
    /** Name passed as `--manifest`. */
    name: string;
    /** File name of the reduced SF3. */
    output: string;
    /** The full source bank (SF2) at an immutable URL. */
    source: FetchSpec;
    /** The source's licence text, written next to the reduced bank. */
    license: FetchSpec;
    /** File name of the licence text next to the reduced bank. */
    licenseOutput: string;
    /** sha256 per URL of `source` and `license`; a download that differs is rejected. */
    sha256: Record<string, string>;
    /** Presets kept from the source. */
    keep(bank: number, program: number): boolean;
    /**
     * libvorbis quality per sample name of the kept samples, as `reduce-bank --steps closed-loop`
     * writes it; every kept sample has an entry.
     */
    qualities: Record<string, number>;
    /** INFO of a bank reduced from the source; `note` says what was changed. */
    relabel(info: Sf2Info, note: string): Sf2Info;
}

/** INFO note of the bank built from the stored per-sample qualities. */
export const ClosedLoopNote: string =
    'samples re-encoded per sample with the lowest libvorbis quality at which every program or drum key using the sample renders within the masking threshold, re-packed losslessly';

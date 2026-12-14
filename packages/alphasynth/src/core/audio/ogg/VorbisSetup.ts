import type { VorbisCodebook } from '@coderline/alphasynth/core/audio/ogg/VorbisCodebook';
import type { VorbisFloor1 } from '@coderline/alphasynth/core/audio/ogg/VorbisFloor1';
import type { VorbisResidue } from '@coderline/alphasynth/core/audio/ogg/VorbisResidue';

/**
 * Plain data container for all state parsed from the three Vorbis header packets
 * (identification, comment, setup — Vorbis I spec §5).
 *
 * Populated by VorbisDecoder during header parsing and consumed during audio decode.
 *
 * @internal
 */
export class VorbisSetup {
    // Identification header fields (spec §5.2.1).
    channels: number = 0;
    sampleRate: number = 0;
    blocksize0: number = 0;
    blocksize1: number = 0;

    // Setup header fields (spec §5.2.3).
    codebooks: Array<VorbisCodebook> = [];
    floors: Array<VorbisFloor1> = [];
    residues: Array<VorbisResidue> = [];

    // Mode table (spec §4.2.2): one entry per audio mode.
    modes: Array<VorbisMode> = [];

    // Mapping tables (spec §4.2.4): one entry per mapping configuration.
    mappings: Array<VorbisMapping> = [];
}

/**
 * One entry in the Vorbis mode table (spec §4.2.2).
 *
 * @internal
 */
export class VorbisMode {
    /** False = use blocksize0; true = use blocksize1. */
    blockFlag: boolean = false;
    /** Index into the mapping table. */
    mappingIndex: number = 0;
}

/**
 * One mapping configuration (spec §4.2.4).
 *
 * @internal
 */
export class VorbisMapping {
    /** Per-channel mux assignments: which submap each channel belongs to. */
    mux: Uint8Array = new Uint8Array(0);
    /** Submap floor/residue wiring. */
    subflows: Array<VorbisMappingSubflow> = [];
    /** Inverse coupling: magnitude channel index per coupling step. */
    magnitude: Int32Array = new Int32Array(0);
    /** Inverse coupling: angle channel index per coupling step. */
    angle: Int32Array = new Int32Array(0);
    /** Number of coupling steps. */
    couplingSteps: number = 0;
}

/**
 * Floor and residue indices for one mapping submap.
 *
 * @internal
 */
export class VorbisMappingSubflow {
    floorIndex: number = 0;
    residueIndex: number = 0;
}

import type { IOggVorbisDecoder } from '@coderline/alphasynth/core/audio/IOggVorbisDecoder';
import type { SampleDecodeRequest } from '@coderline/alphasynth/core/audio/SampleDecodeRequest';
import type { IPreset } from '@coderline/alphasynth/core/bank/IPreset';
import type { SoundBankFormat } from '@coderline/alphasynth/core/core/SynthTypes';

/**
 * Top-level container for a parsed and resolved sound bank (SF2, SF3, or DLS).
 *
 * Owns the preset map and associated sample data for one sound bank file.
 * Multiple banks can be layered inside `SoundBankManager`, which handles
 * precedence (last-loaded wins) and GM fallback lookup across banks.
 * Call `destroy()` to release all held resources when the bank is no longer needed.
 *
 * @internal
 */
export interface ISoundBank {
    /** Unique integer ID assigned by the loading factory (e.g. `Sf2SoundBank.load`). */
    readonly bankId: number;
    /** Sound bank name read from the `INAM` INFO chunk. */
    readonly name: string;
    /** Source format of this bank, set during parsing. */
    readonly format: SoundBankFormat;

    /**
     * Looks up a preset by MIDI bank and program number.
     * Returns `null` if no exact match exists; callers such as `SoundBankManager`
     * are responsible for applying GM fallback logic.
     *
     * @param bank MIDI bank number (0–127 for melodic, 128 for percussion).
     * @param program MIDI program number (0–127).
     * @returns The matching `IPreset`, or `null` if not found.
     */
    findPreset(bank: number, program: number): IPreset | null;

    /**
     * Releases all resources held by this bank (preset map, sample data).
     * The bank must not be used after `destroy()` is called.
     */
    destroy(): void;

    /**
     * Decodes OGG/Vorbis sample data for the preset identified by `request`.
     * No-op for SF2 banks (sample data is already PCM). For SF3 banks, feeds
     * the relevant OGG streams through `decoder` and populates the sample pool.
     *
     * @param request Identifies the preset and optionally which keys to decode.
     * @param decoder OGG/Vorbis decoder implementation supplied by the host.
     */
    decodeSamplesForPreset(request: SampleDecodeRequest, decoder: IOggVorbisDecoder): void;
}

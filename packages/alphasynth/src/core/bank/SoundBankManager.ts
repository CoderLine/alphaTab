import type { IOggVorbisDecoder } from '@coderline/alphasynth/core/audio/IOggVorbisDecoder';
import { SampleDecodeRequest } from '@coderline/alphasynth/core/audio/SampleDecodeRequest';
import type { IPreset } from '@coderline/alphasynth/core/bank/IPreset';
import type { ISoundBank } from '@coderline/alphasynth/core/bank/ISoundBank';
import { SoundBankFormat } from '@coderline/alphasynth/core/core/SynthTypes';

/**
 * Registry of loaded sound banks with GM/GS fallback preset lookup.
 *
 * Banks are stored in insertion order; `_searchBanks` iterates in reverse so
 * that the most-recently-loaded bank takes precedence (last-wins layering).
 *
 * Fallback logic for `findPreset` (SF2 §7.2 / GM spec):
 * - Melodic channel: exact (bank, program) → (0, program) → (0, 0)
 * - Percussion channel (bank 128): exact (128, program) → (128, 0)
 *
 * Call `destroy()` when the manager is no longer needed to release all bank
 * resources in one operation.
 *
 * @internal
 */
export class SoundBankManager {
    private readonly _banks: Array<ISoundBank> = [];

    /**
     * Adds a bank to the registry. If a preset exists in multiple banks,
     * the most recently added bank wins.
     *
     * @param bank The sound bank to register.
     */
    addBank(bank: ISoundBank): void {
        this._banks.push(bank);
    }

    /**
     * Removes the bank with the given `bankId` from the registry.
     * Does not call `destroy()` on the removed bank; the caller is responsible
     * for releasing its resources.
     *
     * @param bankId The `ISoundBank.bankId` of the bank to remove.
     */
    removeBank(bankId: number): void {
        for (let i = 0; i < this._banks.length; i++) {
            if (this._banks[i].bankId === bankId) {
                this._banks.splice(i, 1);
                return;
            }
        }
    }

    /**
     * Whether the registered bank with `bankId` stores OGG/Vorbis samples that
     * need decoding before they play.
     *
     * @param bankId The `ISoundBank.bankId` to look up.
     * @returns `false` for SF2 banks and unknown ids.
     */
    isSf3(bankId: number): boolean {
        for (let i = 0; i < this._banks.length; i++) {
            if (this._banks[i].bankId === bankId) {
                return this._banks[i].format === SoundBankFormat.SF3;
            }
        }
        return false;
    }

    /**
     * Resolves a preset for the given MIDI bank and program, applying GM
     * fallback rules when no exact match exists.
     *
     * Melodic fallback order: (bank, program) → (0, program) → (0, 0).
     * Percussion fallback order (bank === 128): (128, program) → (128, 0).
     *
     * @param bank MIDI bank number (0–127 melodic, 128 percussion).
     * @param program MIDI program number (0–127).
     * @returns The best-matching `IPreset`, or `null` if none is found.
     */
    findPreset(bank: number, program: number): IPreset | null {
        // Exact match
        let result = this._searchBanks(bank, program);
        if (result !== null) {
            return result;
        }

        if (bank !== 128) {
            // Melodic fallback: try (0, program)
            result = this._searchBanks(0, program);
            if (result !== null) {
                return result;
            }
            // Then try (0, 0)
            result = this._searchBanks(0, 0);
            if (result !== null) {
                return result;
            }
        } else {
            // Percussion fallback: try (128, 0)
            result = this._searchBanks(128, 0);
            if (result !== null) {
                return result;
            }
        }

        return null;
    }

    /**
     * Searches all registered banks in reverse insertion order (newest first)
     * for an exact (bank, program) match.
     */
    private _searchBanks(bank: number, program: number): IPreset | null {
        for (let i = this._banks.length - 1; i >= 0; i--) {
            const p = this._banks[i].findPreset(bank, program);
            if (p !== null) {
                return p;
            }
        }
        return null;
    }

    /**
     * Resolves the request's (bank, program) via `findPreset` (so GM fallback
     * applies) and decodes the resulting preset's samples across all banks.
     * SF2 banks ignore the call; SF3 banks decode the relevant OGG streams.
     *
     * Fallback is essential: at note-on, `Synthesizer.noteOn` calls `findPreset`
     * which may return a preset at a different (bank, program) than the MIDI
     * requested (e.g. MIDI asks bank=1/prog=80, SF only has bank=0/prog=80,
     * fallback returns the latter). Without applying the same fallback here,
     * the actually-selected preset's SF3 samples stay un-decoded and every
     * note on that channel silently drops at the `sampleData.isReady()` gate.
     *
     * @param request Preset and optional key filter for selective decoding.
     * @param decoder OGG/Vorbis decoder supplied by the host.
     */
    decodeSamples(request: SampleDecodeRequest, decoder: IOggVorbisDecoder): void {
        request.decodedStreams = 0;
        request.pendingStreams = 0;
        request.spentPackets = 0;
        const preset = this.findPreset(request.midiBank, request.midiProgram);
        if (preset === null) {
            return;
        }

        // Forward the key filter but key the decode lookup to the preset's
        // actual (bank, program) so Sf2SoundBank's exact-map match succeeds.
        const effective = new SampleDecodeRequest();
        effective.midiBank = preset.midiBank;
        effective.midiProgram = preset.midiProgram;
        effective.keys = request.keys;
        effective.velocities = request.velocities;
        effective.maxStreams = request.maxStreams;
        effective.maxPackets = request.maxPackets;
        effective.resumeJob = request.resumeJob;
        effective.resumeSample = request.resumeSample;

        for (let i = 0; i < this._banks.length; i++) {
            this._banks[i].decodeSamplesForPreset(effective, decoder);
            if (effective.pendingStreams > 0) {
                break;
            }
        }
        request.decodedStreams = effective.decodedStreams;
        request.pendingStreams = effective.pendingStreams;
        request.spentPackets = effective.spentPackets;
        request.resumeJob = effective.resumeJob;
        request.resumeSample = effective.resumeSample;
    }

    /** Calls `destroy()` on all registered banks and clears the registry. */
    destroy(): void {
        for (let i = 0; i < this._banks.length; i++) {
            this._banks[i].destroy();
        }
        while (this._banks.length > 0) {
            this._banks.pop();
        }
    }
}

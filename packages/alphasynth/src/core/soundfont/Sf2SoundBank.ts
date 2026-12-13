import type { IOggVorbisDecoder } from '@coderline/alphasynth/core/audio/IOggVorbisDecoder';
import type { SampleDecodeRequest } from '@coderline/alphasynth/core/audio/SampleDecodeRequest';
import type { IPreset } from '@coderline/alphasynth/core/bank/IPreset';
import type { IRegion } from '@coderline/alphasynth/core/bank/IRegion';
import type { ISampleData } from '@coderline/alphasynth/core/bank/ISampleData';
import type { ISoundBank } from '@coderline/alphasynth/core/bank/ISoundBank';
import { SoundBankFormat } from '@coderline/alphasynth/core/core/SynthTypes';
import { DecodedSampleData } from '@coderline/alphasynth/core/soundfont/DecodedSampleData';
import type { Sf2Preset } from '@coderline/alphasynth/core/soundfont/Sf2Preset';
import { Sf2Reader } from '@coderline/alphasynth/core/soundfont/Sf2Reader';
import type { Sf2Region } from '@coderline/alphasynth/core/soundfont/Sf2Region';
import { Sf2RegionResolver } from '@coderline/alphasynth/core/soundfont/Sf2RegionResolver';
import { Sf2SampleData } from '@coderline/alphasynth/core/soundfont/Sf2SampleData';
import { Sf2SampleData24 } from '@coderline/alphasynth/core/soundfont/Sf2SampleData24';
import type { RawSampleHeader } from '@coderline/alphasynth/core/soundfont/Sf2Structs';

/**
 * `ISoundBank` implementation for SF2 and SF3 files.
 *
 * Presets are indexed in a `Map<number, Sf2Preset>` keyed by the packed integer
 * `(midiBank << 16) | midiProgram` for O(1) exact-match lookup. Construction
 * is only possible through the static `load` factory, which sequences parsing,
 * sample-data creation, and region resolution in one synchronous call.
 *
 * For SF3 banks, `decodeSamplesForPreset` feeds OGG/Vorbis streams through an
 * `IOggVorbisDecoder` on demand, populating per-sample `DecodedSampleData`
 * instances and updating region bounds. SF2 banks ignore that call entirely.
 *
 * Each loaded bank receives a monotonically increasing `bankId` so that
 * `SoundBankManager` can identify and remove individual banks by ID.
 *
 * @internal
 */
export class Sf2SoundBank implements ISoundBank {
    private static _nextId: number = 0;

    readonly bankId: number;
    readonly name: string;
    readonly format: SoundBankFormat;
    private readonly _presets: Map<number, Sf2Preset>;
    private readonly _isSf3: boolean;
    /** Raw bytes of the SF3 `smpl` chunk; empty for SF2. */
    private readonly _smplRaw: Uint8Array;
    /** All `shdr` records from the bank; used by `decodeSamplesForPreset`. */
    private readonly _sampleHeaders: Array<RawSampleHeader>;
    /** Per-sample-header `DecodedSampleData` for SF3; empty for SF2. */
    private readonly _sf3SampleData: Array<DecodedSampleData | null>;
    /** Scratch array reused by `decodeSamplesForPreset` to avoid per-call allocation. */
    private readonly _tempAllRegions: Array<IRegion>;

    private constructor(
        bankId: number,
        name: string,
        format: SoundBankFormat,
        presets: Map<number, Sf2Preset>,
        isSf3: boolean,
        smplRaw: Uint8Array,
        sampleHeaders: Array<RawSampleHeader>,
        sf3SampleData: Array<DecodedSampleData | null>
    ) {
        this.bankId = bankId;
        this.name = name;
        this.format = format;
        this._presets = presets;
        this._isSf3 = isSf3;
        this._smplRaw = smplRaw;
        this._sampleHeaders = sampleHeaders;
        this._sf3SampleData = sf3SampleData;
        this._tempAllRegions = new Array<IRegion>(256);
        while (this._tempAllRegions.length > 0) {
            this._tempAllRegions.pop();
        }
    }

    /**
     * Looks up a preset by MIDI bank and program using the packed-key map.
     * Returns `null` when no exact match exists; the caller (`SoundBankManager`)
     * applies GM fallback logic.
     *
     * @param bank MIDI bank number (0–127 melodic, 128 percussion).
     * @param program MIDI program number (0–127).
     * @returns Matching `IPreset` or `null`.
     */
    findPreset(bank: number, program: number): IPreset | null {
        const key = (bank << 16) | program;
        const preset = this._presets.get(key);
        return preset !== undefined ? preset : null;
    }

    /**
     * Returns all presets in this bank in arbitrary order.
     * Primarily used for bulk operations such as full-bank OGG decoding in tests.
     */
    getAllPresets(): Array<IPreset> {
        const result = new Array<IPreset>(this._presets.size);
        let i = 0;
        for (const preset of this._presets.values()) {
            result[i++] = preset;
        }
        return result;
    }

    /** Clears the preset map, releasing references to all regions and sample data. */
    destroy(): void {
        this._presets.clear();
    }

    /**
     * Decodes the OGG/Vorbis streams needed for the preset and keys described
     * by `request` (SF3 only; no-op for SF2).
     *
     * For each matching region, decodes its OGG sample via `decoder`, stores the
     * PCM in the region's `DecodedSampleData`, and updates the region's sample
     * bounds (0-based within the decoded sample, plus shdr loop offsets).
     *
     * @param request Preset and optional key filter for selective decoding.
     * @param decoder OGG/Vorbis decoder supplied by the host.
     */
    decodeSamplesForPreset(request: SampleDecodeRequest, decoder: IOggVorbisDecoder): void {
        if (!this._isSf3) {
            return;
        }

        const preset = this._presets.get((request.midiBank << 16) | request.midiProgram);
        if (preset === undefined) {
            return;
        }

        // Collect all regions from the preset.
        while (this._tempAllRegions.length > 0) {
            this._tempAllRegions.pop();
        }
        preset.getAllRegions(this._tempAllRegions);

        // Decode each region's sample if not already decoded.
        for (let i = 0; i < this._tempAllRegions.length; i++) {
            const region = this._tempAllRegions[i] as Sf2Region;

            // Key filter: skip regions that don't cover any of the requested keys.
            if (request.keys !== null) {
                let keyMatches = false;
                for (let k = 0; k < request.keys.length; k++) {
                    const key = request.keys[k];
                    if (key >= region.keyLo && key <= region.keyHi) {
                        keyMatches = true;
                        break;
                    }
                }
                if (!keyMatches) {
                    continue;
                }
            }

            // Skip already-decoded samples.
            if (region.sampleData.isReady()) {
                continue;
            }

            const dsd = region.sampleData as DecodedSampleData;
            // Find which shdr this region's DecodedSampleData corresponds to.
            const shdrIdx = this._sf3SampleData.indexOf(dsd);
            if (shdrIdx < 0) {
                continue;
            }

            const shdr = this._sampleHeaders[shdrIdx];
            if (shdr.start >= shdr.end) {
                continue;
            }
            if (shdr.start >= this._smplRaw.length) {
                continue;
            }

            const clampedEnd = shdr.end < this._smplRaw.length ? shdr.end : this._smplRaw.length;
            const length = clampedEnd - shdr.start;
            const viewOffset = this._smplRaw.byteOffset + shdr.start;
            const oggSlice = new Uint8Array(this._smplRaw.buffer, viewOffset, length);
            const outOfBudget =
                (request.maxStreams > 0 && request.decodedStreams >= request.maxStreams) ||
                (request.maxPackets > 0 && request.spentPackets >= request.maxPackets);
            // One stream is in flight at a time; its job is resumed when its sample is reached again.
            const foreignJob = request.resumeJob !== null && request.resumeSample !== dsd;
            if (outOfBudget || foreignJob) {
                request.pendingStreams++;
                continue;
            }

            let job = request.resumeJob;
            if (job === null) {
                job = decoder.beginDecode(oggSlice);
                request.resumeJob = job;
                request.resumeSample = dsd;
            }
            while (!job.isDone && (request.maxPackets <= 0 || request.spentPackets < request.maxPackets)) {
                const remaining = request.maxPackets > 0 ? request.maxPackets - request.spentPackets : 2147483647;
                request.spentPackets += job.step(remaining);
            }
            if (!job.isDone) {
                request.pendingStreams++;
                continue;
            }
            dsd.setData(job.result as Int16Array);
            request.resumeJob = null;
            request.resumeSample = null;
            request.decodedStreams++;
        }

        // Re-resolve sample bounds now that decoded lengths are known.
        for (let i = 0; i < this._tempAllRegions.length; i++) {
            const region = this._tempAllRegions[i] as Sf2Region;
            // PCM samples of an SF3 bank are ready from the start and keep their bounds.
            if (!(region.sampleData instanceof DecodedSampleData) || !region.sampleData.isReady()) {
                continue;
            }

            const dsd = region.sampleData as DecodedSampleData;
            const shdrIdx = this._sf3SampleData.indexOf(dsd);
            if (shdrIdx < 0) {
                continue;
            }

            const shdr = this._sampleHeaders[shdrIdx];
            const gens = region.generators;
            // 0-based indices: sampleStart = 0, sampleEnd = decoded length
            region.sampleStart = gens[0] + gens[4] * 32768;
            region.sampleEnd = dsd.decodedLength + gens[1] + gens[12] * 32768;
            region.loopStart = shdr.startLoop + gens[2] + gens[45] * 32768;
            region.loopEnd = shdr.endLoop + gens[3] + gens[50] * 32768;
        }
    }

    /**
     * Parses an SF2/SF3 `ArrayBuffer`, resolves all presets, and returns a
     * ready-to-use `Sf2SoundBank`.
     *
     * For SF3 banks the returned bank's sample data will be not-ready
     * until OGG/Vorbis decoding is completed via `decodeSamplesForPreset`.
     *
     * @param buffer Raw bytes of the `.sf2` or `.sf3` file.
     * @returns A fully initialised `Sf2SoundBank`.
     * @throws Error if the buffer is not a valid RIFF/sfbk file (propagated from `Sf2Reader`).
     */
    static load(buffer: ArrayBuffer): Sf2SoundBank {
        const rawData = Sf2Reader.parse(buffer);
        Sf2Reader.validate(rawData);
        const format = rawData.isSf3 ? SoundBankFormat.SF3 : SoundBankFormat.SF2;

        // Build per-shdr ISampleData array.
        // SF2: all entries reference the same shared pool.
        // SF3: each entry is a separate DecodedSampleData (0-based, not-ready).
        const sampleDataArray = new Array<ISampleData>(rawData.sampleHeaders.length);
        const sf3SampleData = new Array<DecodedSampleData | null>(0);

        const sm24 = rawData.sm24Data;
        const sharedPool: ISampleData =
            sm24 !== null ? new Sf2SampleData24(rawData.smplData, sm24) : new Sf2SampleData(rawData.smplData, true);
        for (let s = 0; s < rawData.sampleHeaders.length; s++) {
            if (rawData.isSf3 && (rawData.sampleHeaders[s].sampleType & 0x10) !== 0) {
                const dsd = new DecodedSampleData();
                sampleDataArray[s] = dsd;
                sf3SampleData.push(dsd);
            } else {
                sampleDataArray[s] = sharedPool;
                sf3SampleData.push(null);
            }
        }

        const presetList: Array<Sf2Preset> = Sf2RegionResolver.resolve(rawData, sampleDataArray);

        const presetsMap = new Map<number, Sf2Preset>();
        for (let i = 0; i < presetList.length; i++) {
            const p = presetList[i];
            const key = (p.midiBank << 16) | p.midiProgram;
            // SF2 §7.2: of presets with identical bank and program the first one is active.
            if (!presetsMap.has(key)) {
                presetsMap.set(key, p);
            }
        }

        const bankId = Sf2SoundBank._nextId++;
        return new Sf2SoundBank(
            bankId,
            rawData.name,
            format,
            presetsMap,
            rawData.isSf3,
            rawData.smplRaw,
            rawData.sampleHeaders,
            sf3SampleData
        );
    }
}

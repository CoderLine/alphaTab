import { VorbisDecoder } from '@coderline/alphasynth/core/audio/ogg/VorbisDecoder';
import { DecodedSampleData } from '@coderline/alphasynth/core/soundfont/DecodedSampleData';
import { Sf2Reader } from '@coderline/alphasynth/core/soundfont/Sf2Reader';
import { TestData } from 'test/test-helpers/TestData';
import { describe, expect, it } from 'vitest';

/**
 * @internal
 */
class Sf3VsSf2ComparisonTestHelpers {
    static loadBuffer(path: string): ArrayBuffer {
        return TestData.loadArrayBuffer(path);
    }
}

describe('SF3 vs SF2 sample accuracy', () => {
    it('decoded SF3 samples match SF2 ground truth within Vorbis tolerance', () => {
        TestData.skipIfMissing('test-data/core/FluidR3Mono_GM.sf2');
        // Parse both files
        const rawSf2 = Sf2Reader.parse(Sf3VsSf2ComparisonTestHelpers.loadBuffer('test-data/core/FluidR3Mono_GM.sf2'));
        const rawSf3 = Sf2Reader.parse(Sf3VsSf2ComparisonTestHelpers.loadBuffer('test-data/core/FluidR3Mono_GM.sf3'));

        expect(rawSf2.isSf3).toBe(false);
        expect(rawSf3.isSf3).toBe(true);

        // Both files have identical header counts and ordering.
        expect(rawSf2.sampleHeaders.length).toBe(rawSf3.sampleHeaders.length);

        // Decode each SF3 sample individually using DecodedSampleData
        const decoder = new VorbisDecoder();
        const sf3Samples = new Array<DecodedSampleData>(rawSf3.sampleHeaders.length);
        for (let i = 0; i < rawSf3.sampleHeaders.length - 1; i++) {
            const shdr = rawSf3.sampleHeaders[i];
            const dsd = new DecodedSampleData();
            sf3Samples[i] = dsd;

            if (shdr.start >= shdr.end || shdr.start >= rawSf3.smplRaw.length) {
                continue;
            }

            const clampedEnd = shdr.end < rawSf3.smplRaw.length ? shdr.end : rawSf3.smplRaw.length;
            const length = clampedEnd - shdr.start;
            const viewOffset = rawSf3.smplRaw.byteOffset + shdr.start;
            const oggSlice = new Uint8Array(rawSf3.smplRaw.buffer, viewOffset, length);
            const pcm = decoder.decode(oggSlice);
            dsd.setData(pcm);
        }

        // Compare each sample
        let totalSamples = 0;
        let matchedSamples = 0;
        let failedSamples = 0;
        const failures: Array<string> = [];

        for (let si = 0; si < rawSf3.sampleHeaders.length - 1; si++) {
            const sf3Hdr = rawSf3.sampleHeaders[si];
            if (sf3Hdr.start >= sf3Hdr.end) {
                continue; // skip sentinel/empty
            }

            // Match by index (same header order in both files).
            const sf2Hdr = rawSf2.sampleHeaders[si];
            totalSamples++;

            // SF2: absolute pool indices
            const sf2Length = sf2Hdr.end - sf2Hdr.start;

            // SF3: per-sample DecodedSampleData, 0-based
            const sf3Dsd = sf3Samples[si];
            const sf3DecodedLength = sf3Dsd.decodedLength;

            // Use the shorter length for comparison (Vorbis may produce slightly different count)
            const compareLength = Math.min(sf2Length, sf3DecodedLength);
            if (compareLength <= 0) {
                continue;
            }

            let maxErr = 0;
            let sumSqErr = 0;
            for (let j = 0; j < compareLength; j++) {
                const sf2Val = rawSf2.smplData[sf2Hdr.start + j];
                const sf3Val = sf3Dsd.getSample(j); // 0-based
                const err = Math.abs(sf2Val - sf3Val);
                if (err > maxErr) {
                    maxErr = err;
                }
                sumSqErr += err * err;
            }
            const rmsErr = Math.sqrt(sumSqErr / compareLength);

            matchedSamples++;

            // Vorbis is lossy: allow reasonable tolerance
            // maxErr < 2000 (~6% of 32768) and rmsErr < 500 are generous for Vorbis
            const MaxErrThreshold = 2000;
            const RmsErrThreshold = 500;

            if (maxErr > MaxErrThreshold || rmsErr > RmsErrThreshold) {
                failedSamples++;
                const msg = `  FAIL [${si}] "${sf3Hdr.name}" len=${compareLength} maxErr=${maxErr} rmsErr=${rmsErr.toFixed(1)}`;
                failures.push(msg);
                if (failures.length <= 20) {
                    console.log(msg);
                }
            } else {
                console.log(
                    `  OK   [${si}] "${sf3Hdr.name}" len=${compareLength} maxErr=${maxErr} rmsErr=${rmsErr.toFixed(1)}`
                );
            }
        }

        console.log(`\nSummary: ${matchedSamples} matched, ${failedSamples} failed, ${totalSamples} total`);

        if (failures.length > 20) {
            console.log(`(showing first 20 of ${failures.length} failures)`);
        }

        expect(failedSamples).toBe(0);
    }, 600_000);
});

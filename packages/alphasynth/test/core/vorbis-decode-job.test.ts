import type { IOggVorbisDecodeJob } from '@coderline/alphasynth/core/audio/IOggVorbisDecodeJob';
import { OggVorbisOneShotJob } from '@coderline/alphasynth/core/audio/OggVorbisOneShotJob';
import { VorbisDecodeJob } from '@coderline/alphasynth/core/audio/ogg/VorbisDecodeJob';
import { VorbisDecoder } from '@coderline/alphasynth/core/audio/ogg/VorbisDecoder';
import { Sf2Reader } from '@coderline/alphasynth/core/soundfont/Sf2Reader';
import { TestData } from 'test/test-helpers/TestData';
import { describe, expect, it } from 'vitest';

/** @internal */
class VorbisJobHelpers {
    /** Position-weighted checksum, retyped independently of the decoder. */
    static checksum(pcm: Int16Array): Array<number> {
        let sum = 0;
        let weighted = 0;
        for (let i = 0; i < pcm.length; i++) {
            sum += pcm[i];
            weighted = (weighted + (i % 9973) * pcm[i]) % 2147483647;
        }
        return [pcm.length, sum, weighted];
    }

    static sf3Stream(shdrIndex: number): Uint8Array {
        const bytes = TestData.loadArrayBuffer('test-data/core/FluidR3Mono_GM.sf3');
        const raw = Sf2Reader.parse(bytes);
        const s = raw.sampleHeaders[shdrIndex];
        return new Uint8Array(raw.smplRaw.buffer, raw.smplRaw.byteOffset + s.start, s.end - s.start);
    }

    /** Steps with `budget` until done; returns the number of step calls. */
    static run(job: IOggVorbisDecodeJob, budget: number): number {
        let calls = 0;
        while (!job.isDone) {
            job.step(budget);
            calls++;
        }
        return calls;
    }
}

describe('VorbisDecodeJob', () => {
    it('stepped decode equals one-shot decode for several streams and budgets', () => {
        const decoder = new VorbisDecoder();
        const streams: Array<Uint8Array> = [
            TestData.loadBytes('test-data/core/sine440.ogg'),
            VorbisJobHelpers.sf3Stream(0),
            VorbisJobHelpers.sf3Stream(150),
            VorbisJobHelpers.sf3Stream(700)
        ];
        const budgets = [1, 7, 48];
        for (let s = 0; s < streams.length; s++) {
            const expected = decoder.decode(streams[s]);
            for (let b = 0; b < budgets.length; b++) {
                const job = decoder.beginDecode(streams[s]);
                expect(job.result).toBeNull();
                VorbisJobHelpers.run(job, budgets[b]);
                const actual = job.result as Int16Array;
                expect(actual.length).toBe(expected.length);
                let mismatches = 0;
                for (let i = 0; i < expected.length; i++) {
                    if (actual[i] !== expected[i]) {
                        mismatches++;
                    }
                }
                expect(mismatches).toBe(0);
            }
        }
    });

    it('produces the recorded PCM checksums', () => {
        const decoder = new VorbisDecoder();
        const sine = decoder.beginDecode(TestData.loadBytes('test-data/core/sine440.ogg'));
        VorbisJobHelpers.run(sine, 5);
        expect(VorbisJobHelpers.checksum(sine.result as Int16Array)).toEqual([22050, 8818, -88400232]);

        const a = decoder.beginDecode(VorbisJobHelpers.sf3Stream(0));
        VorbisJobHelpers.run(a, 5);
        expect(VorbisJobHelpers.checksum(a.result as Int16Array)).toEqual([15394, -877266, -778728]);

        const b = decoder.beginDecode(VorbisJobHelpers.sf3Stream(150));
        VorbisJobHelpers.run(b, 5);
        expect(VorbisJobHelpers.checksum(b.result as Int16Array)).toEqual([75176, 170740, 1456107497]);

        const c = decoder.beginDecode(VorbisJobHelpers.sf3Stream(700));
        VorbisJobHelpers.run(c, 5);
        expect(VorbisJobHelpers.checksum(c.result as Int16Array)).toEqual([44510, 138197, 162485027]);
    });

    it('spends the container and setup costs first, then at most the budget per step', () => {
        const job = new VorbisDecoder().beginDecode(VorbisJobHelpers.sf3Stream(150));
        expect(job.step(1)).toBe(VorbisDecodeJob.ContainerCost);
        expect(job.step(1)).toBe(VorbisDecodeJob.SetupCost);
        expect(job.isDone).toBe(false);
        let total = 0;
        let steps = 0;
        while (!job.isDone) {
            const spent = job.step(5);
            expect(spent).toBeLessThanOrEqual(5);
            total += spent;
            steps++;
        }
        // The stream holds many more than 5 packets.
        expect(steps).toBeGreaterThan(10);
        expect(total).toBeGreaterThan(50);
        expect(job.step(5)).toBe(0);
    });

    it('treats budgets below 1 as 1', () => {
        const job = new VorbisDecoder().beginDecode(VorbisJobHelpers.sf3Stream(0));
        job.step(0);
        job.step(0);
        expect(job.step(0)).toBe(1);
        expect(job.step(-3)).toBe(1);
    });

    it('rejects a stream without OggS capture pattern on the first step', () => {
        const job = new VorbisDecoder().beginDecode(new Uint8Array([1, 2, 3, 4, 5, 6]));
        expect(() => job.step(10)).toThrow();
    });
});

describe('OggVorbisOneShotJob', () => {
    it('decodes the whole stream in the first step', () => {
        const decoder = new VorbisDecoder();
        const data = TestData.loadBytes('test-data/core/sine440.ogg');
        const job = new OggVorbisOneShotJob(decoder, data);
        expect(job.isDone).toBe(false);
        expect(job.step(1)).toBe(1);
        expect(job.isDone).toBe(true);
        expect(job.step(1)).toBe(0);
        expect(VorbisJobHelpers.checksum(job.result as Int16Array)).toEqual([22050, 8818, -88400232]);
    });
});

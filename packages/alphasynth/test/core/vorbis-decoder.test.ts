import { VorbisDecoder } from '@coderline/alphasynth/core/audio/ogg/VorbisDecoder';
import { TestData } from 'test/test-helpers/TestData';
import { describe, expect, it } from 'vitest';

/**
 * End-to-end integration test for VorbisDecoder.
 *
 * Uses a real OGG/Vorbis file (440 Hz sine, 0.5 s, mono, 44100 Hz) generated
 * by ffmpeg with libvorbis. Validates that the decoder produces plausible PCM
 * output rather than testing individual components in isolation.
 *
 * Fixture: test-data/core/sine440.ogg
 *   - Duration: ~0.5 s  → ~22050 samples at 44100 Hz
 *   - Content:  440 Hz sine wave
 *   - Channels: 1 (mono)
 *
 * Note: IMDCT is currently O(N²) — decode may take several seconds.
 */
describe('VorbisDecoder (end-to-end)', () => {
    let result: Int16Array = new Int16Array(0);
    let data: Uint8Array = new Uint8Array(0);

    let loaded = false;

    function ensureLoaded(): void {
        if (loaded) {
            return;
        }
        loaded = true;
        data = TestData.loadBytes('test-data/core/sine440.ogg');
        result = new VorbisDecoder().decode(data);
    }

    it('a reused decoder instance produces the same PCM as a fresh one', () => {
        ensureLoaded();
        const reused = new VorbisDecoder();
        const first = reused.decode(data);
        const second = reused.decode(data);
        const fresh = new VorbisDecoder().decode(data);
        expect(second.length).toBe(fresh.length);
        let mismatches = 0;
        for (let i = 0; i < fresh.length; i++) {
            if (first[i] !== fresh[i] || second[i] !== fresh[i]) {
                mismatches++;
            }
        }
        expect(mismatches).toBe(0);
    });

    it('returns Int16Array', () => {
        ensureLoaded();
        expect(result).toBeInstanceOf(Int16Array);
    });

    it('produces the expected sample count (~22050 ± 2048)', () => {
        ensureLoaded();
        // 0.5 s × 44100 = 22050; allow ±1 block (2048) for encoder priming/padding.
        expect(result.length).toBeGreaterThan(22050 - 2048);
        expect(result.length).toBeLessThan(22050 + 2048);
    });

    it('output is not silence (RMS > 50)', () => {
        ensureLoaded();
        let sumSq = 0;
        for (let i = 0; i < result.length; i++) {
            sumSq += result[i] * result[i];
        }
        const rms = Math.sqrt(sumSq / result.length);
        expect(rms).toBeGreaterThan(50);
    });

    it('all samples are within Int16 range', () => {
        ensureLoaded();
        for (let i = 0; i < result.length; i++) {
            expect(result[i]).toBeGreaterThanOrEqual(-32768);
            expect(result[i]).toBeLessThanOrEqual(32767);
        }
    });
});

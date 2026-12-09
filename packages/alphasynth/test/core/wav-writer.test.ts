import { WavWriter } from '@coderline/alphasynth/core/audio/WavWriter';
import { describe, expect, it } from 'vitest';

describe('WavWriter', () => {
    describe('WavWriter — 16-bit asymmetric quantisation', () => {
        // WAV PCM uses signed 16-bit integers: range [-32768, 32767].
        // +1.0 must map to 32767 (not 32768) to prevent overflow on the positive side.
        // -1.0 must map to -32768 (exact signed minimum, no asymmetry needed there).
        // Left sample starts at byte offset 44 (after the 44-byte WAV header).

        it('+1.0 maps to 32767 (avoids signed overflow at positive full-scale)', () => {
            const w = new WavWriter();
            const out = w.encode(new Float32Array([1.0]), new Float32Array([0.0]), 44100);
            const view = new DataView(out.buffer);
            expect(view.getInt16(44, true)).toBe(32767);
        });

        it('-1.0 maps to -32768 (exact signed minimum, no clipping needed)', () => {
            const w = new WavWriter();
            const out = w.encode(new Float32Array([-1.0]), new Float32Array([0.0]), 44100);
            const view = new DataView(out.buffer);
            expect(view.getInt16(44, true)).toBe(-32768);
        });

        it('0.0 maps to 0', () => {
            const w = new WavWriter();
            const out = w.encode(new Float32Array([0.0]), new Float32Array([0.0]), 44100);
            const view = new DataView(out.buffer);
            expect(view.getInt16(44, true)).toBe(0);
        });

        it('+1.0 and -1.0 are NOT the same magnitude (asymmetry is intentional)', () => {
            const w = new WavWriter();
            const pos = w.encode(new Float32Array([1.0]), new Float32Array([0.0]), 44100);
            const neg = w.encode(new Float32Array([-1.0]), new Float32Array([0.0]), 44100);
            const posVal = new DataView(pos.buffer).getInt16(44, true);
            const negVal = new DataView(neg.buffer).getInt16(44, true);
            // |posVal| = 32767; |negVal| = 32768 — they differ by exactly 1.
            expect(Math.abs(negVal) - Math.abs(posVal)).toBe(1);
        });
    });

    describe('WavWriter.fileSize', () => {
        it('returns 44 for 0 frames (header only)', () => {
            expect(WavWriter.fileSize(0)).toBe(44);
        });

        it('returns 44 + 4×N for N frames (2 channels × 2 bytes)', () => {
            expect(WavWriter.fileSize(1)).toBe(48);
            expect(WavWriter.fileSize(100)).toBe(44 + 400);
            expect(WavWriter.fileSize(44100)).toBe(44 + 44100 * 4);
        });
    });

    describe('WavWriter.encode — header fields', () => {
        const writer = new WavWriter();
        const left = new Float32Array(4);
        const right = new Float32Array(4);
        const wav = writer.encode(left, right, 44100);
        const view = new DataView(wav.buffer);

        it('starts with "RIFF" magic', () => {
            expect(wav[0]).toBe(0x52); // R
            expect(wav[1]).toBe(0x49); // I
            expect(wav[2]).toBe(0x46); // F
            expect(wav[3]).toBe(0x46); // F
        });

        it('ChunkSize = fileSize − 8', () => {
            const chunkSize = view.getUint32(4, true);
            expect(chunkSize).toBe(wav.length - 8);
        });

        it('contains "WAVE" format marker', () => {
            expect(wav[8]).toBe(0x57); // W
            expect(wav[9]).toBe(0x41); // A
            expect(wav[10]).toBe(0x56); // V
            expect(wav[11]).toBe(0x45); // E
        });

        it('contains "fmt " sub-chunk identifier', () => {
            expect(wav[12]).toBe(0x66); // f
            expect(wav[13]).toBe(0x6d); // m
            expect(wav[14]).toBe(0x74); // t
            expect(wav[15]).toBe(0x20); // space
        });

        it('SubChunk1Size = 16 (PCM)', () => {
            expect(view.getUint32(16, true)).toBe(16);
        });

        it('AudioFormat = 1 (PCM, no compression)', () => {
            expect(view.getUint16(20, true)).toBe(1);
        });

        it('NumChannels = 2', () => {
            expect(view.getUint16(22, true)).toBe(2);
        });

        it('SampleRate matches the value passed to encode', () => {
            expect(view.getUint32(24, true)).toBe(44100);
            const wav48 = writer.encode(left, right, 48000);
            expect(new DataView(wav48.buffer).getUint32(24, true)).toBe(48000);
        });

        it('ByteRate = sampleRate × 4', () => {
            expect(view.getUint32(28, true)).toBe(44100 * 4);
        });

        it('BlockAlign = 4', () => {
            expect(view.getUint16(32, true)).toBe(4);
        });

        it('BitsPerSample = 16', () => {
            expect(view.getUint16(34, true)).toBe(16);
        });

        it('contains "data" sub-chunk identifier', () => {
            expect(wav[36]).toBe(0x64); // d
            expect(wav[37]).toBe(0x61); // a
            expect(wav[38]).toBe(0x74); // t
            expect(wav[39]).toBe(0x61); // a
        });

        it('SubChunk2Size = numFrames × 4', () => {
            expect(view.getUint32(40, true)).toBe(4 * 4); // 4 frames × 4 bytes
        });

        it('total file length equals 44 + numFrames × 4', () => {
            expect(wav.length).toBe(44 + 4 * 4);
        });
    });

    describe('WavWriter.encode — PCM sample values', () => {
        const writer = new WavWriter();

        it('+1.0 left channel encodes as 32767 (positive full-scale)', () => {
            const left = new Float32Array([1.0]);
            const right = new Float32Array([0.0]);
            const wav = writer.encode(left, right, 44100);
            const view = new DataView(wav.buffer);
            expect(view.getInt16(44, true)).toBe(32767);
        });

        it('-1.0 left channel encodes as -32768 (negative full-scale)', () => {
            const left = new Float32Array([-1.0]);
            const right = new Float32Array([0.0]);
            const wav = writer.encode(left, right, 44100);
            const view = new DataView(wav.buffer);
            expect(view.getInt16(44, true)).toBe(-32768);
        });

        it('0.0 encodes as 0 in both channels', () => {
            const left = new Float32Array([0.0]);
            const right = new Float32Array([0.0]);
            const wav = writer.encode(left, right, 44100);
            const view = new DataView(wav.buffer);
            expect(view.getInt16(44, true)).toBe(0); // left
            expect(view.getInt16(46, true)).toBe(0); // right
        });

        it('samples are interleaved L R L R in the data section', () => {
            const left = new Float32Array([1.0, 0.0]);
            const right = new Float32Array([0.0, 1.0]);
            const wav = writer.encode(left, right, 44100);
            const view = new DataView(wav.buffer);
            expect(view.getInt16(44, true)).toBe(32767); // frame 0 L
            expect(view.getInt16(46, true)).toBe(0); // frame 0 R
            expect(view.getInt16(48, true)).toBe(0); // frame 1 L
            expect(view.getInt16(50, true)).toBe(32767); // frame 1 R
        });

        it('values > +1.0 are clamped to +1.0 (32767)', () => {
            const left = new Float32Array([2.0]);
            const right = new Float32Array([0.0]);
            const wav = writer.encode(left, right, 44100);
            const view = new DataView(wav.buffer);
            expect(view.getInt16(44, true)).toBe(32767);
        });

        it('values < -1.0 are clamped to -1.0 (-32768)', () => {
            const left = new Float32Array([-2.0]);
            const right = new Float32Array([0.0]);
            const wav = writer.encode(left, right, 44100);
            const view = new DataView(wav.buffer);
            expect(view.getInt16(44, true)).toBe(-32768);
        });

        it('encodes 0 frames without error (header-only output)', () => {
            const wav = writer.encode(new Float32Array(0), new Float32Array(0), 44100);
            expect(wav.length).toBe(44);
        });
    });
});

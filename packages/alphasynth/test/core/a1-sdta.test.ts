import { VorbisDecoder } from '@coderline/alphasynth/core/audio/ogg/VorbisDecoder';
import { SampleDecodeRequest } from '@coderline/alphasynth/core/audio/SampleDecodeRequest';
import type { IRegion } from '@coderline/alphasynth/core/bank/IRegion';
import { SoundBankFormat } from '@coderline/alphasynth/core/core/SynthTypes';
import { Sf2SoundBank } from '@coderline/alphasynth/core/soundfont/Sf2SoundBank';
import { Sf2Builder } from 'test/test-helpers/Sf2Builder';
import { describe, expect, it } from 'vitest';

describe('A1 gaps — sdta list (smpl/sm24) and SF3 detection', () => {
    it('[SPEC-105] sm24 low bytes are combined with smpl into 24-bit sample points', () => {
        // SF2 §6.2 p.20: sm24 bytes "are to be combined with the sample waveform points in the smpl
        // sub-chunk, to collectively create a single sample data pool with up to 24 bits of resolution."
        // 24-bit value = smpl * 256 + sm24 (unsigned LSB). Ratios are independent of the output scale.
        const b = new Sf2Builder();
        const s = b.addSample({
            data: new Int16Array([1, 1, 1, 1, -1, -1]),
            sm24: new Uint8Array([0x00, 0x80, 0x40, 0xc0, 0x00, 0x80])
        });
        b.addSimplePreset('24bit', 0, 0, s);
        const out: Array<IRegion> = [];
        Sf2SoundBank.load(b.toArrayBuffer()).findPreset(0, 0)?.findRegions(60, 100, out);
        const d = out[0].sampleData;
        const ref = d.getSample(0); // 256
        expect(d.getSample(1) / ref).toBeCloseTo(384 / 256, 6); // 1.5
        expect(d.getSample(2) / ref).toBeCloseTo(320 / 256, 6); // 1.25
        expect(d.getSample(3) / ref).toBeCloseTo(448 / 256, 6); // 1.75
        expect(d.getSample(5) / d.getSample(4)).toBeCloseTo(-128 / -256, 6); // 0.5
    });

    it('[SPEC-108] an SF3 file whose PCM samples precede the compressed ones is detected as SF3', () => {
        // sf3-format.md "Individually compressed samples": mixed PCM/compressed is allowed and
        // "If any PCM samples exist they must be placed at the beginning of SMPL chunk"; SF3 uses ifil wMajor = 3.
        const b = new Sf2Builder().setVersion(3, 1);
        const pcm = b.addSample({ data: Sf2Builder.sine(100, 25) });
        const pcmBytes = (100 + 46) * 2;
        const ogg = new Uint8Array(64);
        ogg[0] = 0x4f; // 'OggS' capture pattern
        ogg[1] = 0x67;
        ogg[2] = 0x67;
        ogg[3] = 0x53;
        const smpl = new Uint8Array(pcmBytes + ogg.length);
        const pcmData = Sf2Builder.sine(100, 25);
        for (let i = 0; i < 100; i++) {
            smpl[i * 2] = pcmData[i] & 0xff;
            smpl[i * 2 + 1] = (pcmData[i] >> 8) & 0xff;
        }
        smpl.set(ogg, pcmBytes);
        const compressed = b.addSample({
            data: new Int16Array(0),
            sampleType: 0x11,
            headerStart: pcmBytes,
            headerEnd: pcmBytes + ogg.length - 1,
            headerLoopStart: 0,
            headerLoopEnd: 0
        });
        b.setSmplOverride(smpl);
        b.addSimplePreset('Pcm', 0, 0, pcm);
        b.addSimplePreset('Vorbis', 1, 0, compressed);
        expect(Sf2SoundBank.load(b.toArrayBuffer()).format).toBe(SoundBankFormat.SF3);
    });

    it('[SPEC-108] decoding the preset of a PCM sample in an SF3 file keeps the sample and its bounds', () => {
        const b = new Sf2Builder().setVersion(3, 1);
        const pcmData = Sf2Builder.sine(100, 25);
        const pcm = b.addSample({ data: pcmData });
        const pcmBytes = (100 + 46) * 2;
        const smpl = new Uint8Array(pcmBytes + 4);
        for (let i = 0; i < 100; i++) {
            smpl[i * 2] = pcmData[i] & 0xff;
            smpl[i * 2 + 1] = (pcmData[i] >> 8) & 0xff;
        }
        smpl.set(new Uint8Array([0x4f, 0x67, 0x67, 0x53]), pcmBytes);
        const compressed = b.addSample({
            data: new Int16Array(0),
            sampleType: 0x11,
            headerStart: pcmBytes,
            headerEnd: pcmBytes + 3,
            headerLoopStart: 0,
            headerLoopEnd: 0
        });
        b.setSmplOverride(smpl);
        b.addSimplePreset('Pcm', 0, 0, pcm);
        b.addSimplePreset('Vorbis', 1, 0, compressed);
        const bank = Sf2SoundBank.load(b.toArrayBuffer());
        const regions: Array<IRegion> = [];
        bank.findPreset(0, 0)?.findRegions(60, 100, regions);
        const region = regions[0];
        const bounds = [region.sampleStart, region.sampleEnd, region.loopStart, region.loopEnd];

        const request = new SampleDecodeRequest();
        bank.decodeSamplesForPreset(request, new VorbisDecoder());

        expect(request.decodedStreams).toBe(0);
        expect(region.sampleData.isReady()).toBe(true);
        expect([region.sampleStart, region.sampleEnd, region.loopStart, region.loopEnd]).toEqual(bounds);
        expect(region.sampleData.getSample(25)).toBe(pcmData[25]);
    });

    it('[SPEC-108] an SF2 (ifil 2.x) whose first sample point bytes spell "OggS" stays SF2 PCM', () => {
        const b = new Sf2Builder();
        // 0x674F, 0x5367 little-endian = 'O','g','g','S'
        const s = b.addSample({ data: new Int16Array([0x674f, 0x5367, 1000, -1000, 500]) });
        b.addSimplePreset('OggLookalike', 0, 0, s);
        const bank = Sf2SoundBank.load(b.toArrayBuffer());
        expect(bank.format).toBe(SoundBankFormat.SF2);
        const out: Array<IRegion> = [];
        bank.findPreset(0, 0)?.findRegions(60, 100, out);
        expect(out[0].sampleData.getSample(2)).toBe(1000);
    });
});

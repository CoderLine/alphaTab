import type { IRegion } from '@coderline/alphasynth/core/bank/IRegion';
import { Sf2SoundBank } from '@coderline/alphasynth/core/soundfont/Sf2SoundBank';
import { Synthesizer } from '@coderline/alphasynth/core/synthesis/Synthesizer';
import { Sf2Builder } from 'test/test-helpers/Sf2Builder';
import { describe, expect, it } from 'vitest';

/** @internal */
class StereoGapHelpers {
    /** [sampleStart, pan (gen 17), initialAttenuation (gen 48), keyLo, keyHi] of each region for key/vel, sorted by sampleStart. */
    static summary(buffer: ArrayBuffer, key: number): Array<Array<number>> {
        const out: Array<IRegion> = [];
        Sf2SoundBank.load(buffer).findPreset(0, 0)?.findRegions(key, 100, out);
        const rows: Array<Array<number>> = [];
        for (const r of out) {
            rows.push([r.sampleStart, r.generators[17], r.generators[48], r.keyLo, r.keyHi]);
        }
        rows.sort((a: Array<number>, b: Array<number>) => a[0] - b[0]);
        return rows;
    }
}

describe('A1 gaps — stereo sample linking (sfSampleType 2/4)', () => {
    it('[SPEC-101] left/right zones keep their own pan and non-pitch generators', () => {
        // SF2 §7.10 p.29: "All non-pitch generators should apply as normal; in particular the panning
        // of the individual samples to left and right should be accomplished via the pan generator."
        const b = new Sf2Builder();
        const left = b.addSample({ data: Sf2Builder.sine(1000, 50), sampleType: 4, sampleLink: 1 });
        const right = b.addSample({ data: Sf2Builder.sine(1000, 50), sampleType: 2, sampleLink: 0 });
        const inst = b.addInstrument('Stereo');
        inst.addZone().gen(17, -200).gen(48, 10).sampleId(left);
        inst.addZone().gen(17, 200).gen(48, 50).sampleId(right);
        b.addPreset('Stereo', 0, 0).addZone().instrument(inst.index);
        expect(StereoGapHelpers.summary(b.toArrayBuffer(), 60)).toEqual([
            [0, -200, 10, 0, 127],
            [1046, 200, 50, 0, 127]
        ]);
    });

    it('[SPEC-101] a right-sample zone sounds with its own key range', () => {
        const b = new Sf2Builder();
        const left = b.addSample({ data: Sf2Builder.sine(1000, 50), sampleType: 4, sampleLink: 1 });
        const right = b.addSample({ data: Sf2Builder.sine(1000, 50), sampleType: 2, sampleLink: 0 });
        const inst = b.addInstrument('Split');
        inst.addZone().keyRange(0, 59).gen(17, -500).sampleId(left);
        inst.addZone().keyRange(60, 127).gen(17, 500).sampleId(right);
        b.addPreset('Split', 0, 0).addZone().instrument(inst.index);
        expect(StereoGapHelpers.summary(b.toArrayBuffer(), 72)).toEqual([[1046, 500, 0, 60, 127]]);
        expect(StereoGapHelpers.summary(b.toArrayBuffer(), 40)).toEqual([[0, -500, 0, 0, 59]]);
    });

    it('a right-only key range renders the right sample on the right channel and nothing on the left', () => {
        const b = new Sf2Builder();
        const left = b.addSample({
            data: Sf2Builder.constant(2000, 16000),
            sampleType: 4,
            sampleLink: 1,
            loopStart: 100,
            loopEnd: 1900
        });
        const right = b.addSample({
            data: Sf2Builder.constant(2000, 8000),
            sampleType: 2,
            sampleLink: 0,
            loopStart: 100,
            loopEnd: 1900
        });
        const inst = b.addInstrument('Pair');
        inst.addZone().keyRange(0, 59).gen(17, -500).gen(54, 1).sampleId(left);
        inst.addZone().keyRange(60, 127).gen(17, 500).gen(54, 1).sampleId(right);
        b.addPreset('Pair', 0, 0).addZone().instrument(inst.index);
        const synth = new Synthesizer(44100);
        synth.loadSoundBank(b.toArrayBuffer());
        synth.controlChange(0, 91, 0);
        synth.controlChange(0, 93, 0);
        synth.noteOn(0, 72, 127);
        const out = new Float32Array(2 * 8192);
        synth.synthesize(out);
        let l = 0;
        let r = 0;
        for (let i = 4096; i < 8192; i++) {
            l = Math.max(l, Math.abs(out[2 * i]));
            r = Math.max(r, Math.abs(out[2 * i + 1]));
        }
        expect(l).toBeLessThan(1e-6);
        expect(r).toBeGreaterThan(0.01);
    });
});

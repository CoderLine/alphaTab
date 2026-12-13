import { GeneratorType, LoopMode } from '@coderline/alphasynth/core/core/SynthTypes';
import { Sf2Reader } from '@coderline/alphasynth/core/soundfont/Sf2Reader';
import {
    RawBag,
    RawGenerator,
    RawInstrumentHeader,
    RawModulator,
    RawPresetHeader
} from '@coderline/alphasynth/core/soundfont/Sf2Structs';
import { type Bank, type BankSample, stripBank, writeBank } from 'src/reduce/Bank';
import { closedLoopQualities, presetSamples } from 'src/reduce/Assign';
import { analyzeReference, compareRenders, type Difference } from 'src/reduce/Compare';
import { TrimMarginFrames, trimAfterLoop } from 'src/reduce/Encode';
import { describe, expect, it } from 'vitest';

function gen(oper: number, amount: number): RawGenerator {
    const g = new RawGenerator();
    g.oper = oper;
    g.amount = amount;
    return g;
}

function bag(genIndex: number): RawBag {
    const b = new RawBag();
    b.genIndex = genIndex;
    b.modIndex = 0;
    return b;
}

function sample(name: string, frames: number, loopEnd: number): BankSample {
    const pcm = new Int16Array(frames);
    for (let i = 0; i < frames; i++) {
        pcm[i] = Math.round(8000 * Math.sin(i / 7) + name.length * 100);
    }
    return {
        name,
        sampleRate: 22050,
        originalPitch: 60,
        pitchCorrection: 0,
        sampleLink: 0,
        sampleType: 1,
        loopStart: 10,
        loopEnd,
        pcm,
        ogg: null
    };
}

/** Presets 0:0 → instrument 1 (sample 2, looped) and 8:0 → instrument 0 (sample 0, unlooped); sample 1 is unused. */
function testBank(): Bank {
    const preset = (name: string, bank: number, bagIndex: number): RawPresetHeader => {
        const p = new RawPresetHeader();
        p.name = name;
        p.bank = bank;
        p.preset = 0;
        p.bagIndex = bagIndex;
        return p;
    };
    const inst = (name: string, bagIndex: number): RawInstrumentHeader => {
        const i = new RawInstrumentHeader();
        i.name = name;
        i.bagIndex = bagIndex;
        return i;
    };
    return {
        info: {
            versionMajor: 2,
            versionMinor: 1,
            engine: 'EMU8000',
            name: 'test',
            copyright: 'c',
            comment: '',
            software: 't'
        },
        hydra: {
            presetHeaders: [preset('variation', 8, 0), preset('gm', 0, 1), preset('EOP', 0, 2)],
            presetBags: [bag(0), bag(1), bag(2)],
            presetGens: [gen(GeneratorType.Instrument, 0), gen(GeneratorType.Instrument, 1), new RawGenerator()],
            presetMods: [new RawModulator()],
            instHeaders: [inst('a', 0), inst('b', 1), inst('EOI', 3)],
            instBags: [bag(0), bag(1), bag(2), bag(4)],
            instGens: [
                gen(GeneratorType.SampleID, 0),
                gen(GeneratorType.SampleModes, LoopMode.Loop),
                gen(GeneratorType.InitialAttenuation, 30),
                gen(GeneratorType.SampleID, 2),
                new RawGenerator()
            ],
            instMods: [new RawModulator()]
        },
        samples: [sample('s0', 400, 300), sample('s1', 400, 300), sample('s2', 500, 200)]
    };
}

describe('reduce', () => {
    it('keeps the selected presets with their instruments and samples, remapped', () => {
        const stripped = stripBank(testBank(), b => b === 0);
        expect(stripped.hydra.presetHeaders.map(p => p.name)).toEqual(['gm', 'EOP']);
        expect(stripped.hydra.instHeaders.map(i => i.name)).toEqual(['b', 'EOI']);
        expect(stripped.samples.map(s => s.name)).toEqual(['s2']);
        expect(stripped.hydra.presetGens[0].amount).toBe(0);
        const sampleGen = stripped.hydra.instGens.find(g => g.oper === GeneratorType.SampleID)!;
        expect(sampleGen.amount).toBe(0);
        expect(stripped.hydra.instGens.find(g => g.oper === GeneratorType.InitialAttenuation)!.amount).toBe(30);

        const raw = Sf2Reader.parse(writeBank(stripped, false).bytes.slice().buffer as ArrayBuffer);
        Sf2Reader.validate(raw);
        expect(raw.presetHeaders.length).toBe(2);
        const h = raw.sampleHeaders[0];
        expect([...raw.smplData.subarray(h.start, h.end)]).toEqual([...stripped.samples[0].pcm]);
        expect(h.endLoop - h.start).toBe(200);
    });

    it('cuts only samples every zone loops, after the furthest loop end', () => {
        const { bank, trimmedFrames } = trimAfterLoop(testBank());
        expect(bank.samples[2].pcm.length).toBe(200 + TrimMarginFrames);
        expect(bank.samples[0].pcm.length).toBe(400);
        expect(bank.samples[1].pcm.length).toBe(400);
        expect(trimmedFrames).toBe(500 - 200 - TrimMarginFrames);
    });

    it('keeps samples whole when a looping zone moves its addresses', () => {
        const bank = testBank();
        bank.hydra.instGens[2] = gen(GeneratorType.EndloopAddrsOffset, -50);
        expect(trimAfterLoop(bank).bank.samples[2].pcm.length).toBe(500);
    });

    it('gives each sample the lowest quality every item playing it passes at', () => {
        const bank = testBank();
        expect([...presetSamples(bank, 0, 0)]).toEqual([2]);
        expect([...presetSamples(bank, 8, 0)]).toEqual([0]);
        const d = (disturbedFrames: number): Difference => ({
            snrDb: 30,
            worstFrameResidualDb: -20,
            totalNmrDb: -15,
            maxNmrDb: 0,
            disturbedFrames,
            totalNmrTonalDb: 0,
            disturbedFramesTonal: 0,
            audibleFrames: 100
        });
        const verdict = {
            item: 'program 0',
            byQuality: new Map([
                [2, d(0.05)],
                [3, d(0)],
                [4, d(0)]
            ])
        };
        expect(closedLoopQualities(bank, [verdict], 6)).toEqual([6, 6, 3]);
    });

    it('shares identical sample data in the pool', () => {
        const bank = testBank();
        bank.samples[1] = { ...bank.samples[0], name: 'copy' };
        expect(writeBank(bank, false).stats.sharedSamples).toBe(1);
    });

    it('rates identical renders as no difference and noise against its level', () => {
        const signal = new Float32Array(44100 * 2);
        for (let i = 0; i < signal.length; i += 2) {
            signal[i] = signal[i + 1] = 0.5 * Math.sin((2 * Math.PI * 440 * i) / 2 / 44100);
        }
        const ref = analyzeReference(signal, 44100);
        expect(compareRenders(ref, signal).snrDb).toBe(Number.POSITIVE_INFINITY);
        const quiet = signal.map((v, i) => v + 1e-5 * Math.sin(i * 1.3));
        const loud = signal.map((v, i) => v + 0.05 * Math.sin(i * 1.3));
        const q = compareRenders(ref, quiet);
        const l = compareRenders(ref, loud);
        expect(q.snrDb).toBeGreaterThan(80);
        expect(q.disturbedFrames).toBe(0);
        expect(l.totalNmrDb).toBeGreaterThan(q.totalNmrDb + 50);
        expect(l.disturbedFrames).toBeGreaterThan(0.5);
    });
});

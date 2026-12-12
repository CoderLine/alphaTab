import { GeneratorType, TransformType } from '@coderline/alphasynth/core/core/SynthTypes';
import { Sf2Reader } from '@coderline/alphasynth/core/soundfont/Sf2Reader';
import { Sf2SoundBank } from '@coderline/alphasynth/core/soundfont/Sf2SoundBank';
import { generateWave } from 'src/gen/Waveforms';
import type { BankManifest, GeneratorAmounts } from 'src/manifest/Model';
import {
    cancelDefaultModulator,
    DefaultModulator,
    encodeModulatorSource,
    FluidSynthVelocityToFilterAmountSource,
    GeneralController,
    ModulatorCurve,
    type ModulatorSpec,
    overrideDefaultModulator
} from 'src/manifest/Modulators';
import { resolveManifest } from 'src/manifest/Resolve';
import { buildBank, PcmPaddingFrames, type PooledSample } from 'src/sf2/BankBuilder';
import { writeSf2 } from 'src/sf2/Sf2Writer';
import { describe, expect, it } from 'vitest';

const structural = new Set<number>([41, 43, 44, 53]);
const unused = new Set<number>([14, 18, 19, 20, 42, 49, 55, 59, 60]);
const instrumentOnly = new Set<number>([0, 1, 2, 3, 4, 12, 45, 46, 47, 50, 54, 57, 58]);

function allGenerators(instrumentLevel: boolean): GeneratorAmounts {
    const gens: GeneratorAmounts = {};
    for (let g = 0; g < GeneratorType.COUNT; g++) {
        if (structural.has(g) || unused.has(g) || (!instrumentLevel && instrumentOnly.has(g))) {
            continue;
        }
        gens[g as GeneratorType] = (g % 2 === 0 ? 1 : -1) * (g * 37 + 5);
    }
    return gens;
}

function allModulators(): Array<ModulatorSpec> {
    const mods: Array<ModulatorSpec> = [];
    for (let d = DefaultModulator.VelocityToAttenuation; d <= DefaultModulator.PitchWheelToFineTune; d++) {
        mods.push(...overrideDefaultModulator(d, -100 - d));
    }
    mods.push({
        source: { index: 74, cc: true, bipolar: true, negative: true, curve: ModulatorCurve.Convex },
        amountSource: { index: 1, cc: true, curve: ModulatorCurve.Concave },
        destination: GeneratorType.InitialFilterQ,
        amount: -32768,
        transform: TransformType.AbsoluteValue
    });
    mods.push({
        source: { index: GeneralController.NoteOnKeyNumber },
        destination: GeneratorType.InitialFilterFc,
        amount: 32767
    });
    return mods;
}

function manifest(): BankManifest {
    return {
        name: 'round trip',
        outputs: { small: { sampleRate: 22050, quality: 3 }, medium: { sampleRate: 44100, quality: 6 } },
        parts: [
            {
                samples: [
                    { id: 'a', name: 'a', source: 'x', wave: { shape: 'saw', rootKey: 60, maxKey: 72 } },
                    { id: 'b', name: 'b', source: 'x', wave: { shape: 'square', rootKey: 72, maxKey: 84 } }
                ],
                instruments: [
                    {
                        id: 'i',
                        name: 'inst',
                        global: { generators: allGenerators(true), modulators: allModulators() },
                        zones: [
                            {
                                keyRange: [0, 63],
                                velRange: [1, 100],
                                sample: 'a',
                                modulators: cancelDefaultModulator(0)
                            },
                            { keyRange: [64, 127], sample: 'b', generators: { [GeneratorType.SampleModes]: 3 } }
                        ]
                    }
                ],
                presets: [
                    {
                        name: 'Preset',
                        bank: 8,
                        program: 5,
                        global: { generators: allGenerators(false), modulators: allModulators() },
                        zones: [{ keyRange: [10, 110], velRange: [5, 127], instrument: 'i' }]
                    }
                ]
            }
        ]
    };
}

function pooled(id: string, shape: 'saw' | 'square', root: number): PooledSample {
    const w = generateWave({ shape, rootKey: root, maxKey: root + 12 }, 22050);
    return {
        id,
        name: id,
        sampleRate: 22050,
        rootKey: w.rootKey,
        pitchCorrection: w.pitchCorrection,
        loop: w.loop,
        channels: [{ pcm: w.pcm, ogg: null }]
    };
}

describe('SF2 writer', () => {
    const resolved = resolveManifest(manifest());
    const samples = new Map<string, PooledSample>([
        ['a', pooled('a', 'saw', 60)],
        ['b', pooled('b', 'square', 72)]
    ]);
    const built = buildBank(resolved, samples, false);
    const info = {
        versionMajor: 2,
        versionMinor: 4,
        engine: 'EMU8000',
        name: 'round trip',
        copyright: 'CC0-1.0',
        comment: 'line one\nline two',
        software: 'test:test'
    };
    const bytes = writeSf2({ info, smpl: built.smpl, hydra: built.hydra });
    const raw = Sf2Reader.parse(bytes.slice().buffer as ArrayBuffer);

    it('passes alphaSynth validation and loads', () => {
        Sf2Reader.validate(raw);
        expect(raw.versionMajor).toBe(2);
        expect(raw.versionMinor).toBe(4);
        expect(raw.name).toBe('round trip');
        expect(raw.isSf3).toBe(false);
        const bank = Sf2SoundBank.load(bytes.slice().buffer as ArrayBuffer);
        expect(bank.findPreset(8, 5)).not.toBeNull();
    });

    it('round-trips every generator and modulator record', () => {
        const pairs = [
            [built.hydra.presetGens, raw.presetGens],
            [built.hydra.instGens, raw.instGens]
        ] as const;
        for (const [written, read] of pairs) {
            expect(read.length).toBe(written.length);
            written.forEach((g, i) => {
                expect([read[i].oper, read[i].amount]).toEqual([g.oper, g.amount]);
            });
        }
        for (const [written, read] of [
            [built.hydra.presetMods, raw.presetMods],
            [built.hydra.instMods, raw.instMods]
        ] as const) {
            expect(read).toEqual(written.map(m => ({ ...m })));
        }
        const opers = new Set(raw.instGens.map(g => g.oper));
        for (let g = 0; g < GeneratorType.COUNT; g++) {
            if (!unused.has(g) && g !== GeneratorType.Instrument) {
                expect(opers.has(g)).toBe(true);
            }
        }
        expect(raw.instMods.length).toBe(13 + 1 + 1);
        expect(raw.presetMods.length).toBe(13 + 1);
        expect(raw.instMods.some(m => m.amtSrcOper === FluidSynthVelocityToFilterAmountSource)).toBe(true);
        expect(
            raw.instMods.some(
                m =>
                    m.srcOper ===
                    encodeModulatorSource({
                        index: 74,
                        cc: true,
                        bipolar: true,
                        negative: true,
                        curve: ModulatorCurve.Convex
                    })
            )
        ).toBe(true);
    });

    it('orders generators: keyRange, velRange, ..., instrument/sampleID last', () => {
        const zones = (bags: typeof raw.instBags, gens: typeof raw.instGens) =>
            bags.slice(0, -1).map((b, i) => gens.slice(b.genIndex, bags[i + 1].genIndex).map(g => g.oper));
        for (const z of [...zones(raw.instBags, raw.instGens), ...zones(raw.presetBags, raw.presetGens)]) {
            const k = z.indexOf(GeneratorType.KeyRange);
            const v = z.indexOf(GeneratorType.VelRange);
            if (k >= 0) {
                expect(k).toBe(0);
            }
            if (v >= 0) {
                expect(v).toBe(k >= 0 ? 1 : 0);
            }
            const t = z.findIndex(o => o === GeneratorType.SampleID || o === GeneratorType.Instrument);
            if (t >= 0) {
                expect(t).toBe(z.length - 1);
            }
        }
    });

    it('writes sample headers with padding and terminal records', () => {
        expect(raw.sampleHeaders.length).toBe(3);
        expect(raw.sampleHeaders[2].name).toBe('EOS');
        expect(raw.presetHeaders[raw.presetHeaders.length - 1].name).toBe('EOP');
        expect(raw.instHeaders[raw.instHeaders.length - 1].name).toBe('EOI');
        const [a, b] = raw.sampleHeaders;
        expect(b.start - a.end).toBe(PcmPaddingFrames);
        expect(raw.smplData.length).toBe(b.end + PcmPaddingFrames);
        for (let i = a.end; i < b.start; i++) {
            expect(raw.smplData[i]).toBe(0);
        }
        const s = samples.get('a')!;
        expect(a.startLoop - a.start).toBe(s.loop!.start);
        expect(a.endLoop - a.start).toBe(s.loop!.end);
        expect(a.originalPitch).toBe(s.rootKey);
        expect(a.pitchCorrection).toBe(s.pitchCorrection);
        expect(a.sampleType).toBe(1);
        expect(raw.smplData.subarray(a.start, a.end)).toEqual(s.channels[0].pcm);
    });
});

describe('stereo zones', () => {
    const stereoManifest = (zone: { pan?: number; width?: number }): BankManifest => ({
        name: 'stereo',
        outputs: { small: { sampleRate: 22050, quality: 3 }, medium: { sampleRate: 22050, quality: 3 } },
        parts: [
            {
                samples: [{ id: 's', name: 's', source: 'own-work', wave: { shape: 'saw', rootKey: 60, maxKey: 72 } }],
                instruments: [
                    {
                        id: 'i',
                        name: 'i',
                        zones: [
                            {
                                sample: 's',
                                stereoWidth: zone.width,
                                generators: zone.pan === undefined ? undefined : { [GeneratorType.Pan]: zone.pan }
                            }
                        ]
                    }
                ],
                presets: [{ name: 'p', bank: 0, program: 0, zones: [{ instrument: 'i' }] }]
            }
        ]
    });
    const pans = (zone: { pan?: number; width?: number }): Array<number> => {
        const mono = pooled('s', 'saw', 60);
        const stereo: PooledSample = { ...mono, channels: [mono.channels[0], { pcm: mono.channels[0].pcm, ogg: null }] };
        const built = buildBank(resolveManifest(stereoManifest(zone)), new Map([['s', stereo]]), false);
        return built.hydra.instGens.filter(g => g.oper === GeneratorType.Pan).map(g => g.amount);
    };

    it('pans the left and right channel to either side of the zone pan, clamped to the SF2 range', () => {
        expect(pans({})).toEqual([-500, 500]);
        expect(pans({ pan: 200, width: 250 })).toEqual([-50, 450]);
        expect(pans({ pan: 400, width: 250 })).toEqual([150, 500]);
        expect(pans({ pan: 200, width: -250 })).toEqual([450, -50]);
    });
});

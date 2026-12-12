import { GeneratorType } from '@coderline/alphasynth/core/core/SynthTypes';
import { resolveManifest } from 'src/manifest/Resolve';
import { PercussionBank } from 'src/manifest/Tiers';
import { DrumsPart, keyAttenuation, sourceLayer } from 'src/manifests/pilot/Drums';
import { PilotOutputs } from 'src/manifests/pilot/Shared';
import { AttenuationScale } from 'src/measure/Calibrate';
import { type Audio, limitPeaks, mixSources, peakDb } from 'src/sources/Prepare';
import { describe, expect, it } from 'vitest';

function audio(...channels: Array<Array<number>>): Audio {
    return { sampleRate: 1000, channels: channels.map(c => Float32Array.from(c)) };
}

describe('mixSources', () => {
    it('sums at the given gains, feeds a mono part into every channel and pads to the longest part', () => {
        const mixed = mixSources([
            { audio: audio([1, 1]), gainDb: 0 },
            { audio: audio([0.5, 0.5, 0.5], [-0.5, -0.5, -0.5]), gainDb: 20 * Math.log10(0.5) }
        ]);
        expect(mixed.channels.length).toBe(2);
        const expected = [
            [1.25, 1.25, 0.25],
            [0.75, 0.75, -0.25]
        ];
        expected.forEach((ch, c) => {
            ch.forEach((v, i) => {
                expect(mixed.channels[c][i]).toBeCloseTo(v, 6);
            });
        });
    });

    it('rejects parts of different sample rates', () => {
        expect(() =>
            mixSources([
                { audio: audio([1]), gainDb: 0 },
                { audio: { sampleRate: 2000, channels: [new Float32Array(1)] }, gainDb: 0 }
            ])
        ).toThrow(/sample rates/);
    });
});

describe('limitPeaks', () => {
    it('lowers the peak by the reduction, ramps down before it and leaves quiet frames far from it alone', () => {
        const x = new Array<number>(400).fill(0.1);
        x[200] = 1;
        const a = audio(
            x,
            x.map(v => -v)
        );
        limitPeaks(a, 6, 0.01, 0.01);
        expect(peakDb(a)).toBeCloseTo(-6, 1);
        expect(a.channels[0][0]).toBeCloseTo(0.1, 6);
        expect(a.channels[0][399]).toBeCloseTo(0.1, 3);
        expect(a.channels[0][195]).toBeLessThan(0.1);
        expect(a.channels[1][200]).toBeCloseTo(-a.channels[0][200], 6);
    });
});

describe('pilot drum kit', () => {
    const resolved = resolveManifest({ name: 'drums', outputs: PilotOutputs, parts: [DrumsPart] });
    const preset = resolved.presets.find(p => p.bank === PercussionBank && p.program === 0)!;

    it('covers every Tier-1 key in both outputs', () => {
        for (const inst of preset.zones.map(z => resolved.instruments.get(z.instrument)!)) {
            for (let key = 35; key <= 59; key++) {
                const zones = inst.zones.filter(z => z.keyRange![0] === key && z.keyRange![1] === key);
                expect(zones.length, `${inst.id} key ${key}`).toBeGreaterThan(0);
                for (const z of zones) {
                    expect(z.generators![GeneratorType.OverridingRootKey]).toBe(key);
                }
            }
        }
    });

    it('chokes the open hi-hat with the closed and pedal hi-hat', () => {
        const inst = resolved.instruments.get('drums-medium')!;
        const classOf = (key: number): Set<number | undefined> =>
            new Set(
                inst.zones.filter(z => z.keyRange![0] === key).map(z => z.generators![GeneratorType.ExclusiveClass])
            );
        const open = classOf(46);
        expect(open.size).toBe(1);
        expect([...open][0]).toBeGreaterThan(0);
        expect(classOf(42)).toEqual(open);
        expect(classOf(44)).toEqual(open);
        expect(classOf(38)).toEqual(new Set([undefined]));
    });

    it('picks source takes inside each zone and plays each velocity range from one zone', () => {
        expect(sourceLayer([0, 127], 1)).toBe(1);
        expect(sourceLayer([109, 127], 14)).toBe(14);
        expect(sourceLayer([0, 55], 14)).toBe(5);
        expect(keyAttenuation(-4)).toBe(Math.round(40 / AttenuationScale));
        expect(keyAttenuation(0)).toBe(0);
        expect(keyAttenuation(4.6)).toBe(0);
        for (const inst of preset.zones.map(z => resolved.instruments.get(z.instrument)!)) {
            const seen = new Set<string>();
            for (const z of inst.zones) {
                const id = `${z.keyRange![0]}:${z.velRange![0]}`;
                expect(seen.has(id), `${inst.id} ${id}`).toBe(false);
                seen.add(id);
            }
        }
    });

    it('pans in audience perspective: hi-hat right, floor tom left', () => {
        const inst = resolved.instruments.get('drums-medium')!;
        const pan = (key: number): number => inst.zones.find(z => z.keyRange![0] === key)!.generators![GeneratorType.Pan]!;
        expect(pan(42)).toBeGreaterThan(0);
        expect(pan(41)).toBeLessThan(0);
        expect(pan(50)).toBeGreaterThan(0);
    });
});

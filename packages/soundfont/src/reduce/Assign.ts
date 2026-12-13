import { GeneratorType } from '@coderline/alphasynth/core/core/SynthTypes';
import type { RawGenerator } from '@coderline/alphasynth/core/soundfont/Sf2Structs';
import type { Bank } from 'src/reduce/Bank';
import type { Difference } from 'src/reduce/Compare';

/** When a rendered item counts as not noticeably different: at most 1 % disturbed frames and total NMR at most −10 dB. */
export function passes(d: Pick<Difference, 'disturbedFrames' | 'totalNmrDb' | 'audibleFrames'>): boolean {
    return d.audibleFrames === 0 || (d.disturbedFrames <= 0.01 && d.totalNmrDb <= -10);
}

function inRange(gens: Array<RawGenerator>, key: number | undefined): boolean {
    const range = gens.find(g => g.oper === GeneratorType.KeyRange);
    return key === undefined || range === undefined || (key >= range.amountLo && key <= range.amountHi);
}

/** Indices of the samples preset `bank:program` plays, all of them or only those for `key`. */
export function presetSamples(bank: Bank, bankNumber: number, program: number, key?: number): Set<number> {
    const h = bank.hydra;
    const result = new Set<number>();
    const p = h.presetHeaders.findIndex(x => x.bank === bankNumber && x.preset === program);
    if (p < 0 || p === h.presetHeaders.length - 1) {
        return result;
    }
    const zone = (gens: Array<RawGenerator>, bags: typeof h.presetBags, b: number): Array<RawGenerator> =>
        gens.slice(bags[b].genIndex, bags[b + 1].genIndex);
    for (let pb = h.presetHeaders[p].bagIndex; pb < h.presetHeaders[p + 1].bagIndex; pb++) {
        const pg = zone(h.presetGens, h.presetBags, pb);
        const inst = pg.find(g => g.oper === GeneratorType.Instrument);
        if (inst === undefined || !inRange(pg, key)) {
            continue;
        }
        for (let ib = h.instHeaders[inst.amount].bagIndex; ib < h.instHeaders[inst.amount + 1].bagIndex; ib++) {
            const ig = zone(h.instGens, h.instBags, ib);
            const sample = ig.find(g => g.oper === GeneratorType.SampleID);
            if (sample !== undefined && inRange(ig, key)) {
                result.add(sample.amount);
            }
        }
    }
    return result;
}

/** A measured item (`program <n>` or `kit key <k>` of kit 128:0) and its difference per quality. */
export interface ItemVerdict {
    item: string;
    byQuality: Map<number, Difference>;
}

/**
 * Per sample, the lowest quality from which on every item that plays the sample {@link passes} at
 * that and every higher measured quality; an item that fails at the highest asks for the highest.
 * Samples no item plays get `fallback`.
 */
export function closedLoopQualities(bank: Bank, verdicts: Array<ItemVerdict>, fallback: number): Array<number> {
    const quality = new Array<number>(bank.samples.length).fill(-1);
    for (const v of verdicts) {
        const ladder = [...v.byQuality.keys()].sort((a, b) => a - b);
        let q = ladder[ladder.length - 1];
        for (let i = ladder.length - 1; i >= 0 && passes(v.byQuality.get(ladder[i])!); i--) {
            q = ladder[i];
        }
        const program = /^program (\d+)$/.exec(v.item);
        const kitKey = /^kit key (\d+)$/.exec(v.item);
        const samples = program
            ? presetSamples(bank, 0, Number(program[1]))
            : kitKey
              ? presetSamples(bank, 128, 0, Number(kitKey[1]))
              : new Set<number>();
        for (const s of samples) {
            quality[s] = Math.max(quality[s], q);
        }
    }
    return quality.map(q => (q < 0 ? fallback : q));
}

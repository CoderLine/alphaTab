import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readBank, stripBank, writeBank } from 'src/Bank';
import { encodeBank } from 'src/Encode';
import { BuildCache, requireLibvorbis } from 'src/Ffmpeg';
import { CacheDir, fetchSources, keepPreset, QualityFile } from 'src/GeneralUser';
import { closedLoopQualities, type ItemVerdict } from 'src/search/Assign';
import { analyzeReference, compareRenders, type Difference } from 'src/search/Compare';
import { AlphaSynthEngine } from 'src/search/Engine';
import { drumPhrase, type Phrase, PercussionBank, registerPhrase } from 'src/search/Phrase';

const SampleRate = 44100;
const Ladder = [0, 1, 2, 3, 4, 5, 6];
/** Quality of a sample no measured item plays. */
const UnplayedQuality = 4;

requireLibvorbis();
const sources = fetchSources();
const gm = stripBank(readBank(sources.sf2), keepPreset);
const cache = new BuildCache(join(CacheDir, 'vorbis'));
const reference = new AlphaSynthEngine(new Uint8Array(readFileSync(sources.sf2)), SampleRate);
const candidates = Ladder.map(q => {
    console.log(`encoding every sample at q${q}`);
    return {
        q,
        engine: new AlphaSynthEngine(
            writeBank(
                encodeBank(gm, () => q, cache, false),
                true
            ).bytes,
            SampleRate
        )
    };
});

const items: Array<{ item: string; bank: number; program: number; phrase: Phrase }> = [];
for (let p = 0; p < 128; p++) {
    items.push({ item: `program ${p}`, bank: 0, program: p, phrase: registerPhrase(p) });
}
for (let k = 27; k <= 87; k++) {
    items.push({ item: `kit key ${k}`, bank: PercussionBank, program: 0, phrase: drumPhrase(k) });
}
const verdicts: Array<ItemVerdict> = items.map(({ item, bank, program, phrase }) => {
    const ref = analyzeReference(reference.render(bank, program, phrase), SampleRate);
    const byQuality = new Map<number, Difference>();
    for (const c of candidates) {
        const d = compareRenders(ref, c.engine.render(bank, program, phrase));
        byQuality.set(c.q, d);
        console.log(
            `${item.padEnd(14)} q${c.q}  NMRtot ${d.totalNmrDb.toFixed(1).padStart(6)} dB  disturbed ${(100 * d.disturbedFrames).toFixed(2).padStart(6)} %`
        );
    }
    return { item, byQuality };
});

const qualities = closedLoopQualities(gm, verdicts, UnplayedQuality);
console.log(`quality per sample: ${Ladder.map(q => `q${q} ${qualities.filter(x => x === q).length}`).join(', ')}`);
writeFileSync(
    QualityFile,
    `${JSON.stringify(Object.fromEntries(gm.samples.map((s, i) => [s.name, qualities[i]])), null, 4)}\n`
);
console.log(`written to ${QualityFile}`);

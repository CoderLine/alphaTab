import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { VorbisDecoder } from '@coderline/alphasynth/core/audio/ogg/VorbisDecoder';
import { SampleDecodeRequest } from '@coderline/alphasynth/core/audio/SampleDecodeRequest';
import { BankSelectMode } from '@coderline/alphasynth/core/core/SynthTypes';
import { Synthesizer } from '@coderline/alphasynth/core/synthesis/Synthesizer';
import { DecodeRequestPlanner } from '@coderline/alphasynth/player/DecodeRequestPlanner';
import { MidiParser } from '@coderline/alphasynth/player/MidiParser';
import { loadSong } from 'src/listen/Song';
import { AlphaSynthEngine } from 'src/measure/Engine';
import { drumPhrase, registerPhrase } from 'src/measure/Phrase';
import { analyzeReference, compareRenders, type Difference } from 'src/reduce/Compare';

/** npm runs workspace scripts in the package directory; relative arguments refer to where npm was started. */
const invokedFrom = process.env.INIT_CWD ?? process.cwd();

const { values } = parseArgs({
    options: {
        reference: { type: 'string' },
        banks: { type: 'string' },
        songs: { type: 'string', default: '' },
        phrases: { type: 'boolean', default: false },
        memory: { type: 'boolean', default: false },
        out: { type: 'string' }
    }
});
if (!values.reference || !values.banks || !values.out) {
    console.error(
        'usage: reduce-compare --reference <bank> --banks <label=bank,...> [--songs a.gp,...] [--phrases] --out <result.json>'
    );
    process.exit(2);
}
const SampleRate = 44100;
const songPaths = values.songs.split(',').filter(s => s.length > 0);
if (values.memory) {
    const result = [];
    for (const b of [`reference=${values.reference}`, ...values.banks.split(',')]) {
        const eq = b.indexOf('=');
        const bytes = new Uint8Array(readFileSync(resolve(invokedFrom, b.slice(eq + 1))));
        for (const path of songPaths) {
            const m = measureDecode(bytes, loadSong(resolve(invokedFrom, path)).midi);
            result.push({ bank: b.slice(0, eq), song: path.split('/').pop(), ...m });
            console.log(
                `${b.slice(0, eq).padEnd(12)} ${path.split('/').pop()!.padEnd(32)} decoded ${(m.decodedBytes / 1e6).toFixed(2).padStart(7)} MB in ${String(m.streams).padStart(4)} streams, ${m.decodeMs.toFixed(0).padStart(5)} ms`
            );
        }
    }
    writeFileSync(resolve(invokedFrom, values.out), JSON.stringify(result, null, 1));
    process.exit(0);
}
const load = (p: string): Uint8Array => new Uint8Array(readFileSync(resolve(invokedFrom, p)));
const reference = new AlphaSynthEngine(load(values.reference), SampleRate);
const banks = values.banks.split(',').map(b => {
    const eq = b.indexOf('=');
    return { label: b.slice(0, eq), engine: new AlphaSynthEngine(load(b.slice(eq + 1)), SampleRate) };
});

interface Row extends Difference {
    item: string;
    bank: string;
}
const rows: Array<Row> = [];
const requests: Record<string, Array<string>> = {};
const record = (item: string, render: (e: AlphaSynthEngine) => Float32Array): void => {
    const ref = analyzeReference(render(reference), SampleRate);
    for (const b of banks) {
        const d = compareRenders(ref, render(b.engine));
        rows.push({ item, bank: b.label, ...d });
        writeFileSync(resolve(invokedFrom, values.out!), JSON.stringify({ requests, rows }, null, 1));
        console.log(
            `${item.padEnd(28)} ${b.label.padEnd(12)} snr ${d.snrDb.toFixed(1).padStart(6)}  worst ${d.worstFrameResidualDb.toFixed(1).padStart(6)}  NMRtot ${d.totalNmrDb.toFixed(1).padStart(6)}  max ${d.maxNmrDb.toFixed(1).padStart(6)}  RDF ${(100 * d.disturbedFrames).toFixed(2).padStart(6)} %  tonal ${d.totalNmrTonalDb.toFixed(1).padStart(6)} / ${(100 * d.disturbedFramesTonal).toFixed(2)} %`
        );
    }
};

for (const path of songPaths) {
    const song = loadSong(resolve(invokedFrom, path));
    const file = MidiParser.parse(song.midi.slice().buffer as ArrayBuffer);
    requests[song.name] = DecodeRequestPlanner.fromEvents(file.events, file.portCount, BankSelectMode.Gs, null).map(
        r => `${r.midiBank}:${r.midiProgram}`
    );
    console.log(`${song.name}: requests ${requests[song.name].join(' ')}`);
    record(`song ${song.name}`, e => e.renderSong(song.midi, true).samples);
}
if (values.phrases) {
    for (let p = 0; p < 128; p++) {
        record(`program ${p}`, e => e.render(0, p, registerPhrase(p)).samples);
    }
    for (let k = 27; k <= 87; k++) {
        record(`kit key ${k}`, e => e.render(128, 0, drumPhrase(k)).samples);
    }
}

/**
 * Decodes what a song requests as the alphaTab player does (`DecodeRequestPlanner`, GS bank select)
 * into a fresh synthesizer; decoded bytes as alphaSynth allocates them (Int16, 4 padding frames).
 */
function measureDecode(
    bank: Uint8Array,
    midi: Uint8Array
): { decodedBytes: number; streams: number; decodeMs: number } {
    const synth = new Synthesizer(SampleRate);
    synth.loadSoundBank(bank.slice().buffer as ArrayBuffer);
    const file = MidiParser.parse(midi.slice().buffer as ArrayBuffer);
    const decoder = new VorbisDecoder();
    const t0 = performance.now();
    for (const r of DecodeRequestPlanner.fromEvents(file.events, file.portCount, BankSelectMode.Gs, null)) {
        const req = new SampleDecodeRequest();
        req.midiBank = r.midiBank;
        req.midiProgram = r.midiProgram;
        req.keys = r.keys;
        req.velocities = r.velocities;
        synth.decodeSamples(req, decoder);
    }
    const decodeMs = performance.now() - t0;
    const loaded = (synth as any)._bankManager._banks[0];
    let decodedBytes = 0;
    let streams = 0;
    for (const d of loaded._sf3SampleData) {
        if (d?.isReady()) {
            decodedBytes += (d.decodedLength + 4) * 2;
            streams++;
        }
    }
    synth.destroy();
    return { decodedBytes, streams, decodeMs };
}

import { readFileSync } from 'node:fs';
import { VorbisDecoder } from '@coderline/alphasynth/core/audio/ogg/VorbisDecoder';
import { GeneratorType } from '@coderline/alphasynth/core/core/SynthTypes';
import {
    RawBag,
    RawGenerator,
    RawInstrumentHeader,
    RawModulator,
    RawPresetHeader,
    RawSampleHeader,
    type RawSf2Data
} from '@coderline/alphasynth/core/soundfont/Sf2Structs';
import { Sf2Reader } from '@coderline/alphasynth/core/soundfont/Sf2Reader';
import { type Hydra, type Sf2Info, writeSf2 } from 'src/Sf2Writer';

/** SF2 §7.10: at least 46 zero sample points follow every sample in the PCM pool. */
export const PcmPaddingFrames: number = 46;

/** SF3 `sfSampleType` flag of an Ogg Vorbis compressed sample. */
export const CompressedSampleFlag: number = 0x10;

/** One sample of a bank: header fields, decoded PCM and, for a compressed sample, its Ogg stream. */
export interface BankSample {
    name: string;
    sampleRate: number;
    originalPitch: number;
    pitchCorrection: number;
    /** Index of the linked sample in the same bank, or 0. */
    sampleLink: number;
    /** `sfSampleType` without the compressed flag. */
    sampleType: number;
    /** Loop in frames relative to the sample start. */
    loopStart: number;
    loopEnd: number;
    pcm: Int16Array;
    /** The Ogg Vorbis stream the sample is stored as, or `null` to store `pcm` raw. */
    ogg: Uint8Array | null;
}

/** A bank as hydra records without `shdr`, plus its samples in `shdr` order (terminal record excluded). */
export interface Bank {
    info: Sf2Info;
    hydra: Omit<Hydra, 'sampleHeaders'>;
    samples: Array<BankSample>;
}

/**
 * Reads an SF2 or SF3 file. Compressed samples are decoded with alphaSynth's Vorbis decoder and keep
 * their stream; raw samples keep `ogg: null`.
 */
export function readBank(path: string): Bank {
    const bytes = new Uint8Array(readFileSync(path));
    const raw = Sf2Reader.parse(bytes.slice().buffer as ArrayBuffer);
    const decoder = new VorbisDecoder();
    const samples = raw.sampleHeaders.slice(0, -1).map(h => {
        const compressed = raw.isSf3 && (h.sampleType & CompressedSampleFlag) !== 0;
        const ogg = compressed ? raw.smplRaw.slice(h.start, h.end) : null;
        const pcm = ogg !== null ? decoder.decode(ogg) : raw.smplData.slice(h.start, h.end);
        return {
            name: h.name,
            sampleRate: h.sampleRate,
            originalPitch: h.originalPitch,
            pitchCorrection: h.pitchCorrection,
            sampleLink: h.sampleLink,
            sampleType: h.sampleType & ~CompressedSampleFlag,
            loopStart: compressed ? h.startLoop : h.startLoop - h.start,
            loopEnd: compressed ? h.endLoop : h.endLoop - h.start,
            pcm,
            ogg
        };
    });
    return { info: readInfo(bytes, raw), hydra: raw, samples };
}

function readInfo(bytes: Uint8Array, raw: RawSf2Data): Sf2Info {
    const fields = new Map<string, string>();
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const text = (from: number, size: number): string => {
        let s = '';
        for (let i = from; i < from + size && bytes[i] !== 0; i++) {
            s += String.fromCharCode(bytes[i]);
        }
        return s;
    };
    for (let p = 12; p + 8 <= bytes.length; ) {
        const id = text(p, 4);
        const size = view.getUint32(p + 4, true);
        if (id === 'LIST' && text(p + 8, 4) === 'INFO') {
            for (let q = p + 12; q + 8 <= p + 8 + size; ) {
                const sub = view.getUint32(q + 4, true);
                fields.set(text(q, 4), text(q + 8, sub));
                q += 8 + sub + (sub & 1);
            }
        }
        p += 8 + size + (size & 1);
    }
    return {
        versionMajor: raw.versionMajor,
        versionMinor: raw.versionMinor,
        engine: fields.get('isng') ?? 'EMU8000',
        name: fields.get('INAM') ?? raw.name,
        copyright: fields.get('ICOP') ?? '',
        comment: fields.get('ICMT') ?? '',
        software: fields.get('ISFT') ?? '',
        engineers: fields.get('IENG'),
        creationDate: fields.get('ICRD')
    };
}

/**
 * Keeps the presets `keep` accepts (of duplicate bank/program pairs only the first, which players use)
 * and the instruments and samples they reference, in their original order. Generators and modulators
 * are copied unchanged except for the remapped instrument and sample indices.
 */
export function stripBank(bank: Bank, keep: (bank: number, program: number) => boolean): Bank {
    const h = bank.hydra;
    const seen = new Set<number>();
    const presets: Array<number> = [];
    for (let i = 0; i < h.presetHeaders.length - 1; i++) {
        const p = h.presetHeaders[i];
        const key = p.bank * 128 + p.preset;
        if (keep(p.bank, p.preset) && !seen.has(key)) {
            seen.add(key);
            presets.push(i);
        }
    }
    const zoneGens = (gens: Array<RawGenerator>, bags: Array<RawBag>, b: number): Array<RawGenerator> =>
        gens.slice(bags[b].genIndex, bags[b + 1].genIndex);
    const usedInstruments = new Set<number>();
    for (const i of presets) {
        for (let b = h.presetHeaders[i].bagIndex; b < h.presetHeaders[i + 1].bagIndex; b++) {
            for (const g of zoneGens(h.presetGens, h.presetBags, b)) {
                if (g.oper === GeneratorType.Instrument) {
                    usedInstruments.add(g.amount);
                }
            }
        }
    }
    const instruments = [...usedInstruments].sort((a, b) => a - b);
    const usedSamples = new Set<number>();
    for (const i of instruments) {
        for (let b = h.instHeaders[i].bagIndex; b < h.instHeaders[i + 1].bagIndex; b++) {
            for (const g of zoneGens(h.instGens, h.instBags, b)) {
                if (g.oper === GeneratorType.SampleID) {
                    usedSamples.add(g.amount);
                    if (bank.samples[g.amount].sampleLink !== 0) {
                        usedSamples.add(bank.samples[g.amount].sampleLink);
                    }
                }
            }
        }
    }
    const samples = [...usedSamples].sort((a, b) => a - b);
    const instrumentIndex = new Map(instruments.map((o, n) => [o, n]));
    const sampleIndex = new Map(samples.map((o, n) => [o, n]));

    const presetHeaders: Array<RawPresetHeader> = [];
    const presetBags: Array<RawBag> = [];
    const presetGens: Array<RawGenerator> = [];
    const presetMods: Array<RawModulator> = [];
    for (const i of presets) {
        presetHeaders.push(copyHeader(h.presetHeaders[i], presetBags.length));
        copyZones(
            h.presetHeaders[i].bagIndex,
            h.presetHeaders[i + 1].bagIndex,
            h.presetBags,
            h.presetGens,
            h.presetMods,
            presetBags,
            presetGens,
            presetMods,
            GeneratorType.Instrument,
            instrumentIndex
        );
    }
    presetHeaders.push(copyHeader(h.presetHeaders[h.presetHeaders.length - 1], presetBags.length));
    const instHeaders: Array<RawInstrumentHeader> = [];
    const instBags: Array<RawBag> = [];
    const instGens: Array<RawGenerator> = [];
    const instMods: Array<RawModulator> = [];
    for (const i of instruments) {
        const ih = new RawInstrumentHeader();
        ih.name = h.instHeaders[i].name;
        ih.bagIndex = instBags.length;
        instHeaders.push(ih);
        copyZones(
            h.instHeaders[i].bagIndex,
            h.instHeaders[i + 1].bagIndex,
            h.instBags,
            h.instGens,
            h.instMods,
            instBags,
            instGens,
            instMods,
            GeneratorType.SampleID,
            sampleIndex
        );
    }
    const terminal = new RawInstrumentHeader();
    terminal.name = 'EOI';
    terminal.bagIndex = instBags.length;
    instHeaders.push(terminal);
    for (const [bags, gens, mods] of [
        [presetBags, presetGens, presetMods],
        [instBags, instGens, instMods]
    ] as const) {
        const bag = new RawBag();
        bag.genIndex = gens.length;
        bag.modIndex = mods.length;
        bags.push(bag);
        gens.push(new RawGenerator());
        mods.push(new RawModulator());
    }
    return {
        info: bank.info,
        hydra: { presetHeaders, presetBags, presetGens, presetMods, instHeaders, instBags, instGens, instMods },
        samples: samples.map(o => {
            const s = bank.samples[o];
            return { ...s, sampleLink: s.sampleLink !== 0 ? sampleIndex.get(s.sampleLink)! : 0 };
        })
    };
}

function copyHeader(p: RawPresetHeader, bagIndex: number): RawPresetHeader {
    const c = new RawPresetHeader();
    c.name = p.name;
    c.preset = p.preset;
    c.bank = p.bank;
    c.bagIndex = bagIndex;
    return c;
}

function copyZones(
    fromBag: number,
    toBag: number,
    bags: Array<RawBag>,
    gens: Array<RawGenerator>,
    mods: Array<RawModulator>,
    outBags: Array<RawBag>,
    outGens: Array<RawGenerator>,
    outMods: Array<RawModulator>,
    linkOper: number,
    linkIndex: Map<number, number>
): void {
    for (let b = fromBag; b < toBag; b++) {
        const bag = new RawBag();
        bag.genIndex = outGens.length;
        bag.modIndex = outMods.length;
        outBags.push(bag);
        for (const g of gens.slice(bags[b].genIndex, bags[b + 1].genIndex)) {
            const c = Object.assign(new RawGenerator(), g);
            if (g.oper === linkOper) {
                c.amount = linkIndex.get(g.amount)!;
            }
            outGens.push(c);
        }
        for (const m of mods.slice(bags[b].modIndex, bags[b + 1].modIndex)) {
            outMods.push(Object.assign(new RawModulator(), m));
        }
    }
}

/** Sizes of a written bank. */
export interface BankStats {
    bytes: number;
    streams: number;
    rawSamples: number;
    /** Sample headers that share their data with an earlier header. */
    sharedSamples: number;
}

/**
 * Writes `bank` as SF3 (`sf3`, samples with a stream stored compressed) or SF2 (all PCM). Raw PCM
 * precedes the Ogg streams in `smpl`; a sample whose stored data equals an earlier sample's points
 * to the same data.
 */
export function writeBank(bank: Bank, sf3: boolean): { bytes: Uint8Array; stats: BankStats } {
    const compressed = (s: BankSample): boolean => sf3 && s.ogg !== null;
    const key = (s: BankSample): string =>
        compressed(s)
            ? `o${Buffer.from(s.ogg!).toString('base64')}`
            : `p${Buffer.from(s.pcm.buffer, s.pcm.byteOffset, s.pcm.byteLength).toString('base64')}`;
    const firstByKey = new Map<string, number>();
    const owner = bank.samples.map((s, i) => {
        const k = key(s);
        if (!firstByKey.has(k)) {
            firstByKey.set(k, i);
        }
        return firstByKey.get(k)!;
    });
    let pcmFrames = 0;
    let oggBytes = 0;
    bank.samples.forEach((s, i) => {
        if (owner[i] === i) {
            if (compressed(s)) {
                oggBytes += s.ogg!.length;
            } else {
                pcmFrames += s.pcm.length + PcmPaddingFrames;
            }
        }
    });
    const smpl = new Uint8Array(pcmFrames * 2 + oggBytes + (oggBytes & 1));
    const pool = new DataView(smpl.buffer);
    let framePos = 0;
    let bytePos = pcmFrames * 2;
    const starts: Array<number> = [];
    const sampleHeaders = bank.samples.map((s, i) => {
        const h = new RawSampleHeader();
        h.name = s.name;
        h.sampleRate = s.sampleRate;
        h.originalPitch = s.originalPitch;
        h.pitchCorrection = s.pitchCorrection;
        h.sampleLink = s.sampleLink;
        h.sampleType = s.sampleType | (compressed(s) ? CompressedSampleFlag : 0);
        if (owner[i] !== i) {
            h.start = starts[owner[i]];
        } else if (compressed(s)) {
            h.start = bytePos;
            smpl.set(s.ogg!, bytePos);
            bytePos += s.ogg!.length;
        } else {
            h.start = framePos;
            for (let f = 0; f < s.pcm.length; f++) {
                pool.setInt16((framePos + f) * 2, s.pcm[f], true);
            }
            framePos += s.pcm.length + PcmPaddingFrames;
        }
        starts.push(h.start);
        if (compressed(s)) {
            h.end = h.start + s.ogg!.length;
            h.startLoop = s.loopStart;
            h.endLoop = s.loopEnd;
        } else {
            h.end = h.start + s.pcm.length;
            h.startLoop = h.start + s.loopStart;
            h.endLoop = h.start + s.loopEnd;
        }
        return h;
    });
    const eos = new RawSampleHeader();
    eos.name = 'EOS';
    sampleHeaders.push(eos);
    const info: Sf2Info = { ...bank.info, versionMajor: sf3 ? 3 : 2, versionMinor: sf3 ? 0 : 1 };
    const bytes = writeSf2({ info, smpl, hydra: { ...bank.hydra, sampleHeaders } });
    const unique = owner.filter((o, i) => o === i);
    return {
        bytes,
        stats: {
            bytes: bytes.length,
            streams: unique.filter(i => compressed(bank.samples[i])).length,
            rawSamples: unique.filter(i => !compressed(bank.samples[i])).length,
            sharedSamples: bank.samples.length - unique.length
        }
    };
}

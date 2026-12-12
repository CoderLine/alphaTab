import { GeneratorType, SampleLinkType } from '@coderline/alphasynth/core/core/SynthTypes';
import {
    RawBag,
    RawGenerator,
    RawInstrumentHeader,
    RawModulator,
    RawPresetHeader,
    RawSampleHeader
} from '@coderline/alphasynth/core/soundfont/Sf2Structs';
import type { InstrumentSpec, KeyRange, PresetSpec, ZoneSpecBase } from 'src/manifest/Model';
import { encodeModulatorSource } from 'src/manifest/Modulators';
import type { ResolvedManifest } from 'src/manifest/Resolve';
import type { Hydra } from 'src/sf2/Sf2Writer';

/** SF2 §7.10: at least 46 zero sample points follow every sample in the PCM pool. */
export const PcmPaddingFrames: number = 46;

/** SF3 `sfSampleType` flag of an Ogg Vorbis compressed sample. */
export const CompressedSampleFlag: number = 0x10;

/** One mono channel of a sample, ready to be placed in the pool. */
export interface PooledChannel {
    pcm: Int16Array;
    /** Ogg Vorbis stream for this channel, or `null` to store `pcm` raw. */
    ogg: Uint8Array | null;
}

/** A sample as it enters the bank: one channel (mono) or two (left, right). */
export interface PooledSample {
    id: string;
    name: string;
    sampleRate: number;
    rootKey: number;
    pitchCorrection: number;
    /** Loop in frames of `pcm`, or `null` for an unlooped sample. */
    loop: { start: number; end: number } | null;
    channels: Array<PooledChannel>;
}

/** Where one `shdr` record came from and how it is stored. */
export interface SampleHeaderInfo {
    sampleId: string;
    channel: number;
    frames: number;
    compressed: boolean;
    /** Bytes the sample takes in `smpl` (PCM incl. padding, or the Ogg stream). */
    storedBytes: number;
}

export interface BuiltBank {
    smpl: Uint8Array;
    hydra: Hydra;
    /** Parallel to `hydra.sampleHeaders` without the terminal record. */
    headers: Array<SampleHeaderInfo>;
    /** `shdr` indices each written preset can play. */
    presetSamples: Map<PresetSpec, Set<number>>;
    /** Presets left without zones because all their samples are excluded from this output. */
    droppedPresets: Array<PresetSpec>;
}

/**
 * Lays out the sample pool and the hydra for one output. With `sf3`, raw PCM samples come first in
 * `smpl` (addressed in sample points) and Ogg streams follow (addressed in bytes, loops relative to the
 * decoded sample); without `sf3` every channel is stored raw.
 *
 * @param samples The output's samples, keyed by manifest sample id.
 */
export function buildBank(resolved: ResolvedManifest, samples: Map<string, PooledSample>, sf3: boolean): BuiltBank {
    const headers: Array<SampleHeaderInfo> = [];
    const sampleHeaders: Array<RawSampleHeader> = [];
    const shdrIndices = new Map<string, Array<number>>();

    const order: Array<PooledSample> = [];
    for (const id of resolved.samples.keys()) {
        const s = samples.get(id);
        if (s !== undefined) {
            order.push(s);
        }
    }

    let pcmFrames = 0;
    let oggBytes = 0;
    for (const s of order) {
        for (const c of s.channels) {
            if (sf3 && c.ogg !== null) {
                oggBytes += c.ogg.length;
            } else {
                pcmFrames += c.pcm.length + PcmPaddingFrames;
            }
        }
    }
    const pcmBytes = pcmFrames * 2;
    // FluidSynth rejects every uncompressed sample of a bank whose smpl chunk has an odd byte size
    // (fluid_sample_validate), so a trailing zero byte follows an odd-sized run of Ogg streams.
    const smpl = new Uint8Array(pcmBytes + oggBytes + (oggBytes & 1));
    const pool = new DataView(smpl.buffer);
    let framePos = 0;
    let bytePos = pcmBytes;

    for (const s of order) {
        const indices: Array<number> = [];
        const stereo = s.channels.length === 2;
        s.channels.forEach((c, ch) => {
            const h = new RawSampleHeader();
            h.name = stereo ? `${s.name.slice(0, 17)} ${ch === 0 ? 'L' : 'R'}` : s.name;
            h.sampleRate = s.sampleRate;
            h.originalPitch = s.rootKey;
            h.pitchCorrection = s.pitchCorrection;
            const type = stereo ? (ch === 0 ? SampleLinkType.Left : SampleLinkType.Right) : SampleLinkType.Mono;
            const compressed = sf3 && c.ogg !== null;
            if (compressed) {
                h.start = bytePos;
                h.end = bytePos + c.ogg!.length;
                smpl.set(c.ogg!, bytePos);
                bytePos += c.ogg!.length;
                h.startLoop = s.loop ? s.loop.start : 0;
                h.endLoop = s.loop ? s.loop.end : 0;
                h.sampleType = type | CompressedSampleFlag;
            } else {
                h.start = framePos;
                h.end = framePos + c.pcm.length;
                for (let i = 0; i < c.pcm.length; i++) {
                    pool.setInt16((framePos + i) * 2, c.pcm[i], true);
                }
                framePos += c.pcm.length + PcmPaddingFrames;
                h.startLoop = h.start + (s.loop ? s.loop.start : 0);
                h.endLoop = h.start + (s.loop ? s.loop.end : 0);
                h.sampleType = type;
            }
            indices.push(sampleHeaders.length);
            sampleHeaders.push(h);
            headers.push({
                sampleId: s.id,
                channel: ch,
                frames: c.pcm.length,
                compressed,
                storedBytes: compressed ? c.ogg!.length : (c.pcm.length + PcmPaddingFrames) * 2
            });
        });
        if (stereo) {
            sampleHeaders[indices[0]].sampleLink = indices[1];
            sampleHeaders[indices[1]].sampleLink = indices[0];
        }
        shdrIndices.set(s.id, indices);
    }
    const eos = new RawSampleHeader();
    eos.name = 'EOS';
    sampleHeaders.push(eos);

    const instHeaders: Array<RawInstrumentHeader> = [];
    const instBags: Array<RawBag> = [];
    const instMods: Array<RawModulator> = [];
    const instGens: Array<RawGenerator> = [];
    const instIndex = new Map<string, number>();
    const instZoneSamples = new Map<string, Array<{ key: KeyRange; vel: KeyRange; shdr: number }>>();

    for (const inst of resolved.instruments.values()) {
        const zones = expandInstrumentZones(inst, shdrIndices);
        if (zones.length === 0) {
            continue;
        }
        const header = new RawInstrumentHeader();
        header.name = inst.name;
        header.bagIndex = instBags.length;
        instIndex.set(inst.id, instHeaders.length);
        instHeaders.push(header);
        if (inst.global && !isEmptyZone(inst.global)) {
            writeZone(inst.global, null, instBags, instGens, instMods);
        }
        const playable: Array<{ key: KeyRange; vel: KeyRange; shdr: number }> = [];
        for (const z of zones) {
            writeZone(z.zone, { oper: GeneratorType.SampleID, amount: z.shdr }, instBags, instGens, instMods);
            playable.push({ key: z.zone.keyRange ?? [0, 127], vel: z.zone.velRange ?? [0, 127], shdr: z.shdr });
        }
        instZoneSamples.set(inst.id, playable);
    }
    const eoi = new RawInstrumentHeader();
    eoi.name = 'EOI';
    eoi.bagIndex = instBags.length;
    instHeaders.push(eoi);
    instBags.push(terminalBag(instGens.length, instMods.length));
    instMods.push(new RawModulator());
    instGens.push(new RawGenerator());

    const presetHeaders: Array<RawPresetHeader> = [];
    const presetBags: Array<RawBag> = [];
    const presetMods: Array<RawModulator> = [];
    const presetGens: Array<RawGenerator> = [];
    const presetSamples = new Map<PresetSpec, Set<number>>();
    const droppedPresets: Array<PresetSpec> = [];

    for (const p of resolved.presets) {
        const zones = p.zones.filter(z => instIndex.has(z.instrument));
        if (zones.length === 0) {
            droppedPresets.push(p);
            continue;
        }
        const header = new RawPresetHeader();
        header.name = p.name;
        header.preset = p.program;
        header.bank = p.bank;
        header.bagIndex = presetBags.length;
        presetHeaders.push(header);
        if (p.global && !isEmptyZone(p.global)) {
            writeZone(p.global, null, presetBags, presetGens, presetMods);
        }
        const reachable = new Set<number>();
        for (const z of zones) {
            writeZone(
                z,
                { oper: GeneratorType.Instrument, amount: instIndex.get(z.instrument)! },
                presetBags,
                presetGens,
                presetMods
            );
            const key = z.keyRange ?? p.global?.keyRange ?? [0, 127];
            const vel = z.velRange ?? p.global?.velRange ?? [0, 127];
            for (const iz of instZoneSamples.get(z.instrument)!) {
                if (overlaps(key, iz.key) && overlaps(vel, iz.vel)) {
                    reachable.add(iz.shdr);
                }
            }
        }
        presetSamples.set(p, reachable);
    }
    const eop = new RawPresetHeader();
    eop.name = 'EOP';
    eop.bagIndex = presetBags.length;
    presetHeaders.push(eop);
    presetBags.push(terminalBag(presetGens.length, presetMods.length));
    presetMods.push(new RawModulator());
    presetGens.push(new RawGenerator());

    return {
        smpl,
        hydra: {
            presetHeaders,
            presetBags,
            presetMods,
            presetGens,
            instHeaders,
            instBags,
            instMods,
            instGens,
            sampleHeaders
        },
        headers,
        presetSamples,
        droppedPresets
    };
}

function expandInstrumentZones(
    inst: InstrumentSpec,
    shdrIndices: Map<string, Array<number>>
): Array<{ zone: ZoneSpecBase; shdr: number }> {
    const result: Array<{ zone: ZoneSpecBase; shdr: number }> = [];
    for (const z of inst.zones) {
        const indices = shdrIndices.get(z.sample);
        if (indices === undefined) {
            continue;
        }
        if (indices.length === 1) {
            result.push({ zone: z, shdr: indices[0] });
            continue;
        }
        const pan = z.generators?.[GeneratorType.Pan] ?? inst.global?.generators?.[GeneratorType.Pan] ?? 0;
        const width = z.stereoWidth ?? 500;
        indices.forEach((shdr, ch) => {
            const generators = {
                ...z.generators,
                [GeneratorType.Pan]: Math.max(-500, Math.min(500, pan + (ch === 0 ? -width : width)))
            };
            result.push({ zone: { ...z, generators }, shdr });
        });
    }
    return result;
}

function isEmptyZone(zone: ZoneSpecBase): boolean {
    return (
        zone.keyRange === undefined &&
        zone.velRange === undefined &&
        Object.keys(zone.generators ?? {}).length === 0 &&
        (zone.modulators ?? []).length === 0
    );
}

function overlaps(a: KeyRange, b: KeyRange): boolean {
    return a[0] <= b[1] && b[0] <= a[1];
}

function terminalBag(genIndex: number, modIndex: number): RawBag {
    const bag = new RawBag();
    bag.genIndex = genIndex;
    bag.modIndex = modIndex;
    return bag;
}

function rangeGenerator(oper: number, range: KeyRange): RawGenerator {
    const g = new RawGenerator();
    g.oper = oper;
    g.amountLo = range[0];
    g.amountHi = range[1];
    g.amount = (range[1] << 8) | range[0];
    return g;
}

/** SF2 §8.1.2 ordering: keyRange first, velRange second, the terminal `instrument`/`sampleID` last. */
function writeZone(
    zone: ZoneSpecBase,
    terminal: { oper: number; amount: number } | null,
    bags: Array<RawBag>,
    gens: Array<RawGenerator>,
    mods: Array<RawModulator>
): void {
    const bag = new RawBag();
    bag.genIndex = gens.length;
    bag.modIndex = mods.length;
    bags.push(bag);
    if (zone.keyRange) {
        gens.push(rangeGenerator(GeneratorType.KeyRange, zone.keyRange));
    }
    if (zone.velRange) {
        gens.push(rangeGenerator(GeneratorType.VelRange, zone.velRange));
    }
    const opers = Object.keys(zone.generators ?? {})
        .map(Number)
        .sort((a, b) => a - b);
    for (const oper of opers) {
        const g = new RawGenerator();
        g.oper = oper;
        g.amount = zone.generators![oper as GeneratorType]!;
        gens.push(g);
    }
    if (terminal !== null) {
        const g = new RawGenerator();
        g.oper = terminal.oper;
        g.amount = terminal.amount;
        gens.push(g);
    }
    for (const m of zone.modulators ?? []) {
        const r = new RawModulator();
        r.srcOper = encodeModulatorSource(m.source);
        r.destOper = m.destination;
        r.amount = m.amount;
        r.amtSrcOper = m.amountSource === undefined ? 0 : encodeModulatorSource(m.amountSource);
        r.transOper = m.transform ?? 0;
        mods.push(r);
    }
}

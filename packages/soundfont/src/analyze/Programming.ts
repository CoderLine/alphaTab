import { VorbisDecoder } from '@coderline/alphasynth/core/audio/ogg/VorbisDecoder';
import { SampleDecodeRequest } from '@coderline/alphasynth/core/audio/SampleDecodeRequest';
import type { IRegion } from '@coderline/alphasynth/core/bank/IRegion';
import type { Sf2Preset } from '@coderline/alphasynth/core/soundfont/Sf2Preset';
import type { Sf2SoundBank } from '@coderline/alphasynth/core/soundfont/Sf2SoundBank';
import type { AlphaSynthEngine } from 'src/measure/Engine';

const Gen = {
    initialFilterFc: 8,
    initialFilterQ: 9,
    modEnvToFilterFc: 11,
    chorusSend: 15,
    reverbSend: 16,
    pan: 17,
    attackModEnv: 26,
    decayModEnv: 28,
    sustainModEnv: 29,
    delayVolEnv: 33,
    attackVolEnv: 34,
    holdVolEnv: 35,
    decayVolEnv: 36,
    sustainVolEnv: 37,
    releaseVolEnv: 38,
    keynumToVolEnvDecay: 40,
    initialAttenuation: 48,
    sampleModes: 54
} as const;

function seconds(timecents: number): number {
    return 2 ** (timecents / 1200);
}

/** One zone of a preset as alphaSynth plays it, generators merged across preset and instrument. */
export interface ZoneProgramming {
    keys: string;
    vels: string;
    rootKey: number;
    sampleRate: number;
    attenuationDb: number;
    pan: number;
    reverbSendPct: number;
    chorusSendPct: number;
    attackS: number;
    holdS: number;
    decayS: number;
    sustainDb: number;
    releaseS: number;
    keyToDecay: number;
    filterHz: number;
    filterQDb: number;
    modEnvToFilterCents: number;
    looped: boolean;
    loopSeconds: number;
    sampleSeconds: number;
    /** Modulators the bank itself defines, as `src>dest:amount`. */
    modulators: Array<string>;
}

/** Programming of one preset at a representative key and velocity. */
export interface PresetProgramming {
    name: string;
    zones: number;
    keyZones: number;
    /** Zones sounding at `key`/`velocity`, e.g. 2 for a stereo pair. */
    zonesAtKey: Array<ZoneProgramming>;
}

function zone(r: IRegion): ZoneProgramming {
    const g = r.generators;
    const loopMode = g[Gen.sampleModes] & 3;
    return {
        keys: `${r.keyLo}-${r.keyHi}`,
        vels: `${r.velLo}-${r.velHi}`,
        rootKey: g[58] >= 0 ? g[58] : r.rootKey,
        sampleRate: r.sampleRate,
        attenuationDb: g[Gen.initialAttenuation] / 10,
        pan: g[Gen.pan] / 10,
        reverbSendPct: g[Gen.reverbSend] / 10,
        chorusSendPct: g[Gen.chorusSend] / 10,
        attackS: seconds(g[Gen.attackVolEnv]),
        holdS: seconds(g[Gen.holdVolEnv]),
        decayS: seconds(g[Gen.decayVolEnv]),
        sustainDb: -g[Gen.sustainVolEnv] / 10,
        releaseS: seconds(g[Gen.releaseVolEnv]),
        keyToDecay: g[Gen.keynumToVolEnvDecay],
        filterHz: 8.176 * 2 ** (g[Gen.initialFilterFc] / 1200),
        filterQDb: g[Gen.initialFilterQ] / 10,
        modEnvToFilterCents: g[Gen.modEnvToFilterFc],
        looped: loopMode === 1 || loopMode === 3,
        loopSeconds: (r.loopEnd - r.loopStart) / r.sampleRate,
        sampleSeconds: (r.sampleEnd - r.sampleStart) / r.sampleRate,
        modulators: r.modulators.map(m => `${m.srcOper}>${m.destOper}:${m.amount}`)
    };
}

/**
 * Reads `bank:program` from the given banks (a later bank wins) and resolves the zones sounding at
 * `key`/`velocity`, decoding their samples first so sample and loop bounds are final; `null` when
 * no bank defines the preset.
 */
export function presetProgramming(
    banks: ReadonlyArray<Sf2SoundBank>,
    bank: number,
    program: number,
    key: number,
    velocity: number
): PresetProgramming | null {
    for (let i = banks.length - 1; i >= 0; i--) {
        const preset = banks[i].findPreset(bank, program) as Sf2Preset | null;
        if (preset === null) {
            continue;
        }
        const req = new SampleDecodeRequest();
        req.midiBank = bank;
        req.midiProgram = program;
        req.keys = Int32Array.of(key);
        banks[i].decodeSamplesForPreset(req, new VorbisDecoder());
        const all: Array<IRegion> = [];
        preset.getAllRegions(all);
        const at: Array<IRegion> = [];
        preset.findRegions(key, velocity, at);
        return {
            name: preset.name,
            zones: all.length,
            keyZones: new Set(all.map(r => `${r.keyLo}-${r.keyHi}`)).size,
            zonesAtKey: at.map(zone)
        };
    }
    return null;
}

/** Envelope of a single dry note: onset to peak, decay while held, fall after the note-off. */
export interface NoteEnvelope {
    /** Onset to 3 dB below the peak. */
    attackMs: number;
    /** Level at the note-off relative to the peak. */
    heldDb: number;
    /** Onset until 30 dB below the peak, capped at hold + release. */
    t30OnsetS: number;
    /** Note-off until 30 dB below the level at the note-off, capped at the release time. */
    t30ReleaseS: number;
    /** RMS level of the whole note, dBFS. */
    levelDb: number;
}

const EnvelopeFrame = 441;

/** Plays `key` at velocity 100 dry for `holdSeconds`, then `releaseSeconds` of release, and measures its envelope. */
export function noteEnvelope(
    engine: AlphaSynthEngine,
    bank: number,
    program: number,
    key: number,
    holdSeconds: number = 1,
    releaseSeconds: number = 3
): NoteEnvelope {
    const r = engine.render(bank, program, { notes: [{ keys: [key], velocity: 100 }], holdSeconds, releaseSeconds });
    const frames = Math.floor(r.samples.length / 2 / EnvelopeFrame);
    const env = new Float64Array(frames);
    let total = 0;
    for (let f = 0; f < frames; f++) {
        let p = 0;
        for (let i = f * EnvelopeFrame * 2; i < (f + 1) * EnvelopeFrame * 2; i++) {
            p += r.samples[i] * r.samples[i];
        }
        total += p;
        env[f] = 10 * Math.log10(Math.max(p / (EnvelopeFrame * 2), 1e-20));
    }
    const frameS = EnvelopeFrame / engine.sampleRate;
    const offFrame = Math.min(frames - 1, Math.round(holdSeconds / frameS));
    let peak = 0;
    for (let f = 1; f < offFrame; f++) {
        if (env[f] > env[peak]) {
            peak = f;
        }
    }
    const first = (from: number, below: number): number => {
        for (let f = from; f < frames; f++) {
            if (env[f] <= below) {
                return f;
            }
        }
        return frames;
    };
    const attack = env.findIndex(v => v >= env[peak] - 3);
    const atOff = env[Math.max(0, offFrame - 1)];
    return {
        attackMs: attack * frameS * 1000,
        heldDb: atOff - env[peak],
        t30OnsetS: first(peak, env[peak] - 30) * frameS,
        t30ReleaseS: (first(offFrame, atOff - 30) - offFrame) * frameS,
        levelDb: 10 * Math.log10(Math.max(total / Math.max(r.samples.length, 1), 1e-20))
    };
}

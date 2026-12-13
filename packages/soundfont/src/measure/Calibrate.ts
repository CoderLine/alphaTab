import { GeneratorType } from '@coderline/alphasynth/core/core/SynthTypes';
import type { SongLevels } from 'src/analyze/Analyze';
import type { BankManifest, OutputName } from 'src/manifest/Model';
import { resolveManifest } from 'src/manifest/Resolve';
import { PercussionBank } from 'src/manifest/Tiers';
import type { LoudnessEntry } from 'src/measure/Loudness';
import { programRegister } from 'src/measure/Phrase';

/** alphaSynth and FluidSynth apply `InitialAttenuation` × 0.4 (EMU8000 convention): 25 cB of generator per dB. */
export const AttenuationScale: number = 0.4;

/**
 * Bank-wide offset of the loudness target: every program and drum key targets the reference bank
 * (GeneralUser GS) minus this many dB. It is the smallest offset, capped at 6 dB, at which every
 * pilot program and drum key reaches its target from a single zone with `InitialAttenuation` ≥ 0 and
 * a true peak at least 2 dB below full scale. The relations between programs stay those of the reference.
 */
export const ReferenceOffsetDb: number = 6;

export interface CalibrationOptions {
    /** Accepted |delta| to the reference in LU. Default 1. */
    toleranceLu?: number;
    /** Minimum distance of the true peak below 0 dBTP after the change. Default 2. */
    headroomDb?: number;
    /** The output the measured bank was built for; instruments of other outputs are ignored. Default: all. */
    output?: OutputName;
}

/** Where one preset's `InitialAttenuation` is authored and what changing it by `changeCb` gives. */
export interface AttenuationSuggestion {
    kind: 'program' | 'drum';
    /** Program number, or drum key of kit 128:0 for `drum`. */
    program: number;
    name: string;
    deltaLu: number;
    truePeak: number;
    /** Lowest and highest effective generator value over the preset's zones (preset + instrument level). */
    current: [number, number];
    /** Generator change that moves the measured loudness onto the reference. */
    changeCb: number;
    withinTolerance: boolean;
    predictedTruePeak: number;
    /** Instrument-level places to edit: `<instrument> global` or `<instrument> zone <i>`, with their current value. */
    targets: Array<{ where: string; value: number }>;
    warnings: Array<string>;
}

/**
 * Suggests per melodic preset and per drum key of kit 128:0 of `manifest` the `InitialAttenuation`
 * change that brings the measured loudness onto its target (`LoudnessEntry.deltaLu`). Entries without
 * a target or without a preset in the manifest are skipped; a drum key only counts the zones that
 * play it. The manifest stays the source of truth; nothing is written.
 */
export function suggestAttenuation(
    manifest: BankManifest,
    measured: Array<LoudnessEntry>,
    options: CalibrationOptions = {}
): Array<AttenuationSuggestion> {
    const tolerance = options.toleranceLu ?? 1;
    const headroom = options.headroomDb ?? 2;
    const resolved = resolveManifest(manifest);
    const result: Array<AttenuationSuggestion> = [];
    for (const m of measured) {
        if (m.deltaLu === undefined) {
            continue;
        }
        const drum = m.kind === 'drum';
        const preset = resolved.presets.find(p =>
            drum ? p.bank === PercussionBank && p.program === 0 : p.bank === 0 && p.program === m.n
        );
        if (preset === undefined) {
            continue;
        }
        const plays = (range: [number, number] | undefined): boolean =>
            !drum || range === undefined || (range[0] <= m.n && m.n <= range[1]);
        const presetGlobal = preset.global?.generators?.[GeneratorType.InitialAttenuation] ?? 0;
        const values: Array<number> = [];
        const targets: Array<{ where: string; value: number }> = [];
        for (const pz of preset.zones) {
            if (!plays(pz.keyRange)) {
                continue;
            }
            const presetValue = presetGlobal + (pz.generators?.[GeneratorType.InitialAttenuation] ?? 0);
            const inst = resolved.instruments.get(pz.instrument)!;
            if (options.output !== undefined && inst.outputs !== undefined && !inst.outputs.includes(options.output)) {
                continue;
            }
            const instGlobal = inst.global?.generators?.[GeneratorType.InitialAttenuation];
            if (instGlobal !== undefined) {
                targets.push({ where: `${inst.id} global`, value: instGlobal });
            }
            inst.zones.forEach((z, i) => {
                if (!plays(z.keyRange)) {
                    return;
                }
                const local = z.generators?.[GeneratorType.InitialAttenuation];
                if (local !== undefined) {
                    targets.push({ where: `${inst.id} zone ${i}`, value: local });
                }
                values.push(presetValue + (local ?? instGlobal ?? 0));
            });
        }
        if (values.length === 0) {
            continue;
        }
        const changeCb = Math.round((m.deltaLu * 10) / AttenuationScale);
        const predictedTruePeak = Number((m.truePeak - m.deltaLu).toFixed(1));
        const current: [number, number] = [Math.min(...values), Math.max(...values)];
        const warnings: Array<string> = [];
        if (current[0] + changeCb < 0) {
            warnings.push(
                `needs ${-(current[0] + changeCb)} cB below 0; raise the sample level instead (attenuation is clamped at 0)`
            );
        }
        if (predictedTruePeak > -headroom) {
            warnings.push(`true peak ${predictedTruePeak} dBTP leaves less than ${headroom} dB headroom`);
        }
        result.push({
            kind: m.kind,
            program: m.n,
            name: preset.name,
            deltaLu: m.deltaLu,
            truePeak: m.truePeak,
            current,
            changeCb,
            withinTolerance: Math.abs(m.deltaLu) <= tolerance,
            predictedTruePeak,
            targets: [...new Map(targets.map(t => [t.where, t])).values()],
            warnings
        });
    }
    return result.sort((a, b) => (a.kind === b.kind ? a.program - b.program : a.kind === 'program' ? -1 : 1));
}

/** One line per suggestion, as the calibrate command prints it. */
export function formatSuggestions(suggestions: Array<AttenuationSuggestion>, toleranceLu: number = 1): string {
    const lines = [`prog name                 delta   status  change   attenuation      true peak after  edit`];
    for (const s of suggestions) {
        const range = s.current[0] === s.current[1] ? `${s.current[0]}` : `${s.current[0]}..${s.current[1]}`;
        const next =
            s.current[0] === s.current[1]
                ? `${s.current[0] + s.changeCb}`
                : `${s.current[0] + s.changeCb}..${s.current[1] + s.changeCb}`;
        const edit = s.targets.map(t => `${t.where} ${t.value} -> ${t.value + s.changeCb}`).join('; ');
        lines.push(
            `${(s.kind === 'drum' ? `k${s.program}` : String(s.program)).padEnd(4)} ${s.name.padEnd(20)} ${(s.deltaLu > 0 ? '+' : '') + s.deltaLu.toFixed(1)}`.padEnd(
                34
            ) +
                `${s.withinTolerance ? 'ok' : 'adjust'}`.padEnd(8) +
                `${(s.changeCb > 0 ? '+' : '') + s.changeCb} cB`.padEnd(9) +
                `${range} -> ${next}`.padEnd(17) +
                `${s.predictedTruePeak.toFixed(1)} dBTP`.padEnd(17) +
                (edit || 'no InitialAttenuation authored; add it at instrument level')
        );
        for (const w of s.warnings) {
            lines.push(`     warning: ${w}`);
        }
    }
    lines.push(
        '',
        `Target: reference − ${ReferenceOffsetDb} dB; tolerance ±${toleranceLu} LU; ${1 / (AttenuationScale / 10)} cB of InitialAttenuation = 1 dB.`
    );
    return `${lines.join('\n')}\n`;
}

/** How the parts playing one program (or the drum kit) sit in the song mixes of our bank against the reference. */
export interface SongDeviation {
    kind: 'program' | 'drum';
    /** Program number; `-1` for the drum kit. */
    program: number;
    parts: number;
    songs: number;
    /** Median over the parts of songs with two or more sounding parts of share(ours) − share(reference), LU. */
    shareLu: number | undefined;
    /** Median over all parts of level(ours) − (level(reference) − offset), LU: the in-song distance to the target. */
    levelLu: number;
    /** Lowest and highest per-part `levelLu`. */
    levelRange: [number, number];
    /** Keys the parts play, sorted. */
    keys: Array<number>;
}

function median(values: Array<number>): number {
    const s = [...values].sort((a, b) => a - b);
    const m = s.length >> 1;
    return s.length % 2 === 1 ? s[m] : (s[m - 1] + s[m]) / 2;
}

const round2 = (v: number): number => Number(v.toFixed(2));

/**
 * Per program, and for the drum kit, the deviation of the parts' loudness in the song windows of
 * `ours` from `reference` (same songs, rendered with the reference bank). Parts are matched by song
 * and part name; parts silent in either bank are skipped.
 */
export function songDeviations(
    ours: Array<SongLevels>,
    reference: Array<SongLevels>,
    offsetDb: number = ReferenceOffsetDb
): Array<SongDeviation> {
    const groups = new Map<
        number,
        { share: Array<number>; level: Array<number>; songs: Set<string>; keys: Set<number> }
    >();
    for (const song of ours) {
        const ref = reference.find(r => r.song === song.song);
        if (ref === undefined) {
            continue;
        }
        const multi = song.parts.length > 1 && ref.parts.length > 1;
        for (const part of song.parts) {
            const other = ref.parts.find(p => p.part === part.part);
            if (other === undefined) {
                continue;
            }
            const g = groups.get(part.program) ?? { share: [], level: [], songs: new Set(), keys: new Set() };
            if (multi) {
                g.share.push(part.shareLu - other.shareLu);
            }
            g.level.push(part.lufs - other.lufs + offsetDb);
            g.songs.add(song.song);
            for (const k of part.keys) {
                g.keys.add(k);
            }
            groups.set(part.program, g);
        }
    }
    return [...groups.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([program, g]) => ({
            kind: program < 0 ? ('drum' as const) : ('program' as const),
            program,
            parts: g.level.length,
            songs: g.songs.size,
            shareLu: g.share.length > 0 ? round2(median(g.share)) : undefined,
            levelLu: round2(median(g.level)),
            levelRange: [round2(Math.min(...g.level)), round2(Math.max(...g.level))],
            keys: [...g.keys].sort((a, b) => a - b)
        }));
}

export interface SongCheckOptions {
    /** Largest song-based adjustment in LU for a program heard in two or more songs; half of it for one song. Default 1.5. */
    capLu?: number;
    /** Song residuals within this many LU leave the phrase correction unchanged. Default 1. */
    toleranceLu?: number;
}

/** The phrase-based suggestion checked against the song mixes. */
export interface CombinedSuggestion extends AttenuationSuggestion {
    song?: {
        deviation: SongDeviation;
        /** What the songs still deviate from the target after the phrase correction, LU. */
        residualLu: number;
        /** Part of the residual taken into the correction, capped. */
        adjustmentLu: number;
        /** Set when the residual exceeds the cap: the remainder is reported, not corrected. */
        outlier?: string;
    };
    /** Phrase correction plus the song adjustment. */
    combinedCb: number;
}

/**
 * Combines each phrase-based suggestion with the songs: the register phrase gives the correction;
 * the songs' in-song distance to the target minus the phrase delta is the residual the correction
 * leaves in the mixes. A residual beyond the tolerance moves the correction by at most the cap
 * (halved for a program heard in one song only); a residual beyond both is reported as an outlier.
 * The drum kit's residual is its song deviation minus the median phrase delta of the keys the songs
 * play, and applies to every drum key. Suggestions without song parts keep the phrase correction.
 */
export function combineWithSongs(
    suggestions: Array<AttenuationSuggestion>,
    deviations: Array<SongDeviation>,
    options: SongCheckOptions = {}
): Array<CombinedSuggestion> {
    const cap = options.capLu ?? 1.5;
    const tolerance = options.toleranceLu ?? 1;
    const kit = deviations.find(d => d.kind === 'drum');
    const kitKeys = kit === undefined ? [] : suggestions.filter(s => s.kind === 'drum' && kit.keys.includes(s.program));
    const kitPhrase = kitKeys.length > 0 ? median(kitKeys.map(s => s.deltaLu)) : undefined;
    return suggestions.map(s => {
        const deviation =
            s.kind === 'drum' ? kit : deviations.find(d => d.kind === 'program' && d.program === s.program);
        const phrase = s.kind === 'drum' ? kitPhrase : s.deltaLu;
        if (deviation === undefined || phrase === undefined) {
            return { ...s, combinedCb: s.changeCb };
        }
        const residualLu = round2(deviation.levelLu - phrase);
        const limit = deviation.songs > 1 ? cap : cap / 2;
        const adjustmentLu =
            Math.abs(residualLu) <= tolerance ? 0 : round2(Math.max(-limit, Math.min(limit, residualLu)));
        const outlier =
            Math.abs(residualLu) > Math.max(limit, tolerance)
                ? `songs leave ${(residualLu > 0 ? '+' : '') + residualLu.toFixed(1)} LU after the phrase correction, beyond the ${limit} LU cap; check the preset's sound in the songs`
                : undefined;
        return {
            ...s,
            song: { deviation, residualLu, adjustmentLu, ...(outlier ? { outlier } : {}) },
            combinedCb: Math.round(((s.deltaLu + adjustmentLu) * 10) / AttenuationScale)
        };
    });
}

const signed = (v: number, digits: number = 1): string => (v > 0 ? '+' : '') + v.toFixed(digits);

/** The song check of melodic programs, one line each, and the drum kit's in one line, as the calibrate command prints it. */
export function formatSongCheck(combined: Array<CombinedSuggestion>): string {
    const lines = [
        'prog name                 register     phrase  songs/parts  share   in-song (range)        residual  adjust  combined'
    ];
    const kit = combined.filter(c => c.kind === 'drum' && c.song !== undefined);
    const rows = [...combined.filter(c => c.kind === 'program'), ...kit.slice(0, 1)];
    for (const c of rows) {
        const drum = c.kind === 'drum';
        const d = c.song?.deviation;
        const register = drum ? 'kit' : programRegister(c.program).keys.join('/');
        const phrase = drum ? (d === undefined ? '-' : signed(d.levelLu - c.song!.residualLu)) : signed(c.deltaLu);
        const songs = d === undefined ? '-' : `${d.songs}/${d.parts}`;
        const share = d?.shareLu === undefined ? '-' : signed(d.shareLu);
        const inSong =
            d === undefined ? '-' : `${signed(d.levelLu)} (${signed(d.levelRange[0])}..${signed(d.levelRange[1])})`;
        const residual = c.song === undefined ? '-' : signed(c.song.residualLu);
        const adjust = c.song === undefined ? '-' : signed(c.song.adjustmentLu);
        const combinedText = drum ? `${signed(c.song!.adjustmentLu)} LU on every key` : `${signed(c.combinedCb, 0)} cB`;
        lines.push(
            `${(drum ? 'kit' : String(c.program)).padEnd(4)} ${(drum ? 'Drums' : c.name).padEnd(20)} ${register.padEnd(12)} ${phrase.padEnd(7)} ${songs.padEnd(12)} ${share.padEnd(7)} ${inSong.padEnd(22)} ${residual.padEnd(9)} ${adjust.padEnd(7)} ${combinedText}`
        );
        if (c.song?.outlier) {
            lines.push(`     outlier: ${c.song.outlier}`);
        }
    }
    lines.push(
        '',
        'phrase: register-phrase delta to the target; share: median part share in the mix, ours − reference;',
        'in-song: median part level, ours − (reference − offset); residual = in-song − phrase; combined = phrase + capped residual.'
    );
    return `${lines.join('\n')}\n`;
}

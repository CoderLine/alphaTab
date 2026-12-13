import { join } from 'node:path';
import type { BankManifest } from 'src/manifest/Model';
import {
    curlDownloader,
    type Downloader,
    fetchSource,
    loadPartData,
    type RangeReader,
    savePartData
} from 'src/sources/Fetch';
import { driveAmp, equalize } from 'src/sources/Drive';
import {
    findLoop,
    flattenLoop,
    loopLevelJumpDb,
    measureCents,
    measureLevelSlope,
    playedJunctionError
} from 'src/sources/Loop';
import {
    type FetchSpec,
    LoopTailFrames,
    type MasterAnalysis,
    type MasterSpec,
    type MixAlignment,
    type PartData
} from 'src/sources/Model';
import {
    type AlignmentCurve,
    type Audio,
    alignmentCurve,
    crossfadeFrames,
    crossfadeLoop,
    decodeSource,
    deriveMaster,
    detectOnset,
    limitPeaks,
    measureAlignment,
    mixDown,
    mixSources,
    peakDb,
    segmentCorrelation,
    writeMaster
} from 'src/sources/Prepare';

export interface PrepareOptions {
    /** Directory of the fetched source files. */
    sourcesDir: string;
    mastersRoot: string;
    /** Re-run onset, loop and pitch searches and store the results in each part's data file. */
    analyze: boolean;
    download?: Downloader;
    ranges?: RangeReader;
}

export interface PreparedMaster {
    file: string;
    sourceBytes: number;
    downloaded: boolean;
    frames: number;
    channels: number;
    sampleRate: number;
    peakDb: number;
    analysis: MasterAnalysis | undefined;
    /** `playedJunctionError` and `loopLevelJumpDb` of the stored loop before and after `flattenLoop` and `loopCrossfade`. */
    junction?: {
        before: number;
        after: number;
        crossfadeFrames: number;
        correlation: number;
        levelJumpBefore: number;
        levelJumpAfter: number;
    };
}

export class PrepareError extends Error {}

/**
 * Fetches every source file of the manifest's parts and derives their masters. Masters without a
 * stored start, and all masters when `analyze` is set, get their searches run; data files are
 * rewritten with recorded sha256 values and analysis results. Loop crossfades are applied to the
 * stored loop after the searches, so the search always sees the unprocessed master.
 *
 * @throws FetchError on a sha256 mismatch; PrepareError when a master has neither a start nor an analysis spec.
 */
export function prepareSources(manifest: BankManifest, options: PrepareOptions): Array<PreparedMaster> {
    const results: Array<PreparedMaster> = [];
    for (const part of manifest.parts) {
        const set = part.sources;
        if (set === undefined) {
            continue;
        }
        const data = loadPartData(set.dataFile);
        const pending: Array<{ spec: MasterSpec; master: Audio }> = [];
        const download = options.download ?? curlDownloader;
        const decode = (from: FetchSpec): Audio =>
            decodeSource(fetchSource(from, options.sourcesDir, data, download, options.ranges).path);
        try {
            const aligned = alignMixes(set.masters, data, options.analyze, decode);
            for (const spec of set.masters) {
                const fetched = fetchSource(spec.from, options.sourcesDir, data, download, options.ranges);
                const stored = data.masters[spec.file];
                const alignment = aligned.get(spec.file) ?? stored?.mix;
                const source = mixSources([
                    { audio: decodeSource(fetched.path), gainDb: 0 },
                    ...(spec.mix ?? []).map((m, i) => ({
                        audio: decode(m.from),
                        gainDb: m.gainDb ?? 0,
                        delayFrames: m.delayFrames ?? alignment?.[i]?.delayFrames,
                        invert: m.invert ?? alignment?.[i]?.invert
                    }))
                ]);
                let analysis: MasterAnalysis | undefined = stored;
                let start = spec.start ?? stored?.start;
                if (options.analyze || start === undefined) {
                    if (spec.analysis === undefined && spec.start === undefined) {
                        throw new PrepareError(`master ${spec.file}: no start and no analysis spec`);
                    }
                    const a = spec.analysis ?? {};
                    const onset = detectOnset(source.channels, a.onsetDb ?? -50);
                    start = spec.start ?? Math.max(0, onset - (a.preRoll ?? 32));
                    analysis = { start };
                }
                if (alignment !== undefined && analysis !== undefined) {
                    analysis.mix = alignment;
                    data.masters[spec.file] = analysis;
                }
                let master = derived(source, spec, analysis, start!);
                if (analysis !== stored && spec.analysis !== undefined) {
                    const a = spec.analysis;
                    const rate = master.sampleRate;
                    if (a.loop) {
                        const loop = findLoop(master.channels, {
                            from: Math.round(a.loop.from * rate),
                            to: Math.round(a.loop.to * rate),
                            minLength: Math.round(a.loop.minSeconds * rate),
                            maxLength: Math.round(a.loop.maxSeconds * rate),
                            starts: a.loop.starts
                        });
                        if (loop === null) {
                            throw new PrepareError(
                                `master ${spec.file}: no loop candidate in ${a.loop.from}-${a.loop.to} s`
                            );
                        }
                        analysis!.loop = { start: loop.start, end: loop.end, error: Number(loop.error.toFixed(5)) };
                        if (a.loop.trim) {
                            analysis!.length = Math.min(spec.length, loop.end + LoopTailFrames);
                        }
                    }
                    if (a.pitchHz !== undefined) {
                        const from = Math.round((a.loop?.from ?? 0.3) * rate);
                        const to = Math.round((a.loop?.to ?? 1) * rate);
                        const cents = measureCents(mixDown(master.channels), rate, from, to, a.pitchHz);
                        analysis!.cents = Number(cents.toFixed(1));
                    }
                    data.masters[spec.file] = analysis!;
                    master = derived(source, spec, analysis, start!);
                }
                const loop = analysis?.loop;
                let junction: PreparedMaster['junction'];
                if (loop !== undefined) {
                    const before = playedJunctionError(master.channels, loop.start, loop.end);
                    const levelJumpBefore = loopLevelJumpDb(master.channels, master.sampleRate, loop.start, loop.end);
                    if (spec.flattenLoop) {
                        const from = Math.min(
                            loop.start,
                            Math.round((spec.analysis?.loop?.from ?? 0) * master.sampleRate)
                        );
                        const slope = measureLevelSlope(master.channels, master.sampleRate, from, loop.end);
                        analysis!.loopSlopeDb = Number(slope.toFixed(2));
                        data.masters[spec.file] = analysis!;
                        const lead = spec.loopCrossfade
                            ? crossfadeFrames(master, loop.start, loop.end, spec.loopCrossfade)
                            : 0;
                        flattenLoop(master.channels, master.sampleRate, loop.start - lead, loop.end);
                    }
                    const frames = spec.loopCrossfade
                        ? crossfadeFrames(master, loop.start, loop.end, spec.loopCrossfade)
                        : 0;
                    const correlation = segmentCorrelation(master, loop.start, loop.end, frames);
                    if (spec.loopCrossfade) {
                        crossfadeLoop(master, loop.start, loop.end, spec.loopCrossfade);
                    }
                    const after = playedJunctionError(master.channels, loop.start, loop.end);
                    junction = {
                        before,
                        after,
                        crossfadeFrames: frames,
                        correlation,
                        levelJumpBefore,
                        levelJumpAfter: loopLevelJumpDb(master.channels, master.sampleRate, loop.start, loop.end)
                    };
                }
                if (spec.limitDb !== undefined) {
                    limitPeaks(master, spec.limitDb);
                }
                pending.push({ spec, master });
                results.push({
                    file: spec.file,
                    sourceBytes: fetched.bytes,
                    downloaded: fetched.downloaded,
                    frames: master.channels[0].length,
                    channels: master.channels.length,
                    sampleRate: master.sampleRate,
                    peakDb: 0,
                    analysis,
                    junction
                });
            }
            const groupPeak = new Map<string, number>();
            for (const { spec, master } of pending) {
                if (spec.normalize) {
                    const g = spec.normalize.group;
                    groupPeak.set(g, Math.max(groupPeak.get(g) ?? Number.NEGATIVE_INFINITY, peakDb(master)));
                }
            }
            pending.forEach(({ spec, master }, i) => {
                if (spec.normalize) {
                    const gain = 10 ** ((spec.normalize.peakDb - groupPeak.get(spec.normalize.group)!) / 20);
                    for (const ch of master.channels) {
                        for (let k = 0; k < ch.length; k++) {
                            ch[k] *= gain;
                        }
                    }
                }
                writeMaster(join(options.mastersRoot, spec.file), master);
                results[results.length - pending.length + i].peakDb = Number(peakDb(master).toFixed(2));
            });
        } finally {
            savePartData(set.dataFile, data);
        }
    }
    return results;
}

/**
 * Measures the lag and polarity of every mix entry with an `alignGroup` (see `measureAlignment`), one
 * result per group and mix position, when `analyze` is set or a master has no stored result.
 *
 * @returns the results per master file; empty when nothing was measured.
 */
function alignMixes(
    masters: Array<MasterSpec>,
    data: PartData,
    analyze: boolean,
    decode: (from: FetchSpec) => Audio
): Map<string, Array<MixAlignment | null>> {
    const result = new Map<string, Array<MixAlignment | null>>();
    const wanted = masters.filter(m => m.mix?.some(x => x.alignGroup !== undefined));
    if (!analyze && wanted.every(m => data.masters[m.file]?.mix !== undefined)) {
        return result;
    }
    const groups = new Map<string, Array<{ file: string; index: number; curve: AlignmentCurve }>>();
    for (const spec of wanted) {
        result.set(
            spec.file,
            spec.mix!.map(() => null)
        );
        const ref = decode(spec.from);
        spec.mix!.forEach((m, index) => {
            if (m.alignGroup === undefined) {
                return;
            }
            const key = `${m.alignGroup}\u0000${index}`;
            const members = groups.get(key) ?? [];
            members.push({
                file: spec.file,
                index,
                curve: alignmentCurve(ref, decode(m.from), spec.analysis?.onsetDb ?? -50)
            });
            groups.set(key, members);
        });
    }
    for (const members of groups.values()) {
        const r = measureAlignment(members.map(m => m.curve));
        members.forEach((m, i) => {
            result.get(m.file)![m.index] = {
                delayFrames: Number(r.delayFrames.toFixed(3)),
                invert: r.invert,
                correlation: Number(r.correlations[i].toFixed(3))
            };
        });
    }
    return result;
}

/** The master of `spec` derived from `source` (see `deriveMaster`) with its `drive` and `eq` applied. */
function derived(source: Audio, spec: MasterSpec, analysis: MasterAnalysis | undefined, start: number): Audio {
    const master = deriveMaster(source, trimmed(spec, analysis), start);
    const driven = spec.drive ? driveAmp(master, spec.drive) : master;
    return spec.eq ? equalize(driven, spec.eq) : driven;
}

/** The spec with a stored loop trim applied: shorter master, fade-out confined to the tail after the loop. */
function trimmed(spec: MasterSpec, analysis: MasterAnalysis | undefined): MasterSpec {
    if (analysis?.length === undefined) {
        return spec;
    }
    return { ...spec, length: analysis.length, fadeOutFrames: Math.min(spec.fadeOutFrames, LoopTailFrames) };
}

// Transport benchmark page: plays the real web path (worker + AudioWorklet or ScriptProcessor) of
// @coderline/alphasynth on a page WITHOUT cross-origin isolation and measures underruns under main-thread
// jank, messages/s per thread, seek-to-sound, pause-to-silence and cursor behaviour.
// Bundled to transport-page.js by build-transport.mjs; driven by run-transport.mjs (window.__transport.run).

import type { PlaybackPosition } from '@coderline/alphasynth/player/SynthPlayer';
import { AudioEngine } from '@coderline/alphasynth/webaudio/AudioEngine';
import { WebOutputMode, type WebTransportStats } from '@coderline/alphasynth/webaudio/WebAudioOutput';
import { buildScene, SONG_TICKS, TEMPO, TPB } from './scene';

interface RunOptions {
    bankUrl: string;
    outputMode: 'worklet' | 'script';
    /** Jank phases: busy-loop length in ms; each phase lasts `phaseSeconds` with one jank every `jankPeriodMs`. */
    jankMs: number[];
    phaseSeconds: number;
    jankPeriodMs: number;
    steadySeconds: number;
    seeks: number;
}

interface PosSample {
    ctxT: number;
    perfT: number;
    pos: number;
    isSeek: boolean;
    jank: boolean;
}

const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));
const once = (e: { on(cb: () => void): () => void }) =>
    new Promise<void>(r => {
        const off = e.on(() => {
            off();
            r();
        });
    });
const busy = (ms: number) => {
    const end = performance.now() + ms;
    while (performance.now() < end) {
        // main-thread jank
    }
};

async function run(o: RunOptions) {
    const engine = new AudioEngine({
        createWorker: () => new Worker('/transport-worker.js'),
        addWorkletModule: (c: AudioContext) => c.audioWorklet.addModule('/transport-worklet.js'),
        outputMode: o.outputMode === 'worklet' ? WebOutputMode.AudioWorklet : WebOutputMode.ScriptProcessor,
        bufferTimeMs: 500
    });
    const player = engine.player;
    const readyP = once(player.ready);
    await engine.init();
    await readyP;
    const out = engine.output;
    const ctx = out.context as AudioContext;
    const sr = ctx.sampleRate;

    const bank = await (await fetch(o.bankUrl)).arrayBuffer();
    const bankP = once(player.bankLoaded);
    player.loadSoundFont(bank);
    await bankP;
    const midiP = once(player.midiLoaded);
    player.loadMidi(
        // 8 channels x 5 notes (piano / e-piano / guitar): ~61 voices mean, 80 max at 48 kHz.
        buildScene(5, [0, 0, 4, 4, 24, 24, 0, 0]),
        [{ ticks: 0, microsecondsPerBeat: TEMPO }],
        [{ ticks: 0, numerator: 4, denominatorPow: 2 }],
        TPB,
        SONG_TICKS
    );
    await midiP;

    let inJank = false;
    const positions: PosSample[] = [];
    player.positionChanged.on((p: PlaybackPosition) => {
        positions.push({
            ctxT: ctx.currentTime,
            perfT: performance.now(),
            pos: p.currentTime,
            isSeek: p.isSeek,
            jank: inJank
        });
    });

    player.activate();
    await ctx.resume();
    player.play();
    await sleep(2000);

    const stats = () => out.getTransportStats();
    const start: WebTransportStats = await stats();
    const startPerf = performance.now();

    // Steady phase with seeks.
    const seekToSound: number[] = [];
    const flushToSound: number[] = [];
    const seekFirstPos: number[] = [];
    const seekTargetsMs = [30_000, 8_000, 60_000, 20_000, 45_000];
    const steadyStart = (await stats()).consumer;
    const perSeek = (o.steadySeconds * 1000) / Math.max(1, o.seeks);
    for (let i = 0; i < o.seeks; i++) {
        await sleep(perSeek - 300);
        const before = await stats();
        const target = seekTargetsMs[i % seekTargetsMs.length];
        const nPos = positions.length;
        const tSeek = ctx.currentTime;
        player.seek(target / 0.5);
        await sleep(300);
        const after = await stats();
        const c = after.consumer;
        if (c !== null && before.consumer !== null && c.epoch > before.consumer.epoch && c.epochStartTime > 0) {
            seekToSound.push((c.epochStartTime - tSeek) * 1000);
            flushToSound.push((c.epochStartTime - c.lastFlushTime) * 1000);
        } else {
            seekToSound.push(Number.NaN);
            flushToSound.push(Number.NaN);
        }
        // Updates posted before the worker handled the seek may still arrive; start after its seek acknowledgement.
        const later = positions.slice(nPos);
        const ack = later.findIndex(p => p.isSeek);
        const first = ack >= 0 ? later.slice(ack).find(p => !p.isSeek) : undefined;
        seekFirstPos.push(first !== undefined ? first.pos - target : Number.NaN);
    }
    const steadyEnd = (await stats()).consumer;

    // Jank phases.
    const phases: { jankMs: number; underrunQuanta: number; underrunFrames: number; janks: number }[] = [];
    for (const ms of o.jankMs) {
        const s0 = (await stats()).consumer;
        const endAt = performance.now() + o.phaseSeconds * 1000;
        let janks = 0;
        while (performance.now() < endAt) {
            await sleep(o.jankPeriodMs - ms);
            inJank = true;
            busy(ms);
            janks++;
            await sleep(0);
            inJank = false;
        }
        await sleep(300);
        const s1 = (await stats()).consumer;
        phases.push({
            jankMs: ms,
            janks,
            underrunQuanta: s1 !== null && s0 !== null ? s1.underrunQuanta - s0.underrunQuanta : -1,
            underrunFrames: s1 !== null && s0 !== null ? s1.underrunFrames - s0.underrunFrames : -1
        });
    }

    const end: WebTransportStats = await stats();
    const seconds = (performance.now() - startPerf) / 1000;

    // Pause-to-silence: from the main-thread pause call to the end of the consumer's fade.
    const pauseRuns: number[] = [];
    const flushToSilence: number[] = [];
    for (let i = 0; i < 3; i++) {
        const tPause = ctx.currentTime;
        player.pause();
        await sleep(180);
        const s = (await stats()).consumer;
        pauseRuns.push(s !== null ? (s.lastFadeEndTime - tPause) * 1000 : Number.NaN);
        flushToSilence.push(s !== null ? (s.lastFadeEndTime - s.lastFlushTime) * 1000 : Number.NaN);
        player.play();
        await sleep(1200);
    }
    player.pause();

    // Cursor: no backward steps without a seek, no forward step beyond the elapsed audio time + 100 ms.
    let jumps = 0;
    let maxSpreadMs = 0;
    let segment: number[] = [];
    const flush = () => {
        if (segment.length > 2) {
            maxSpreadMs = Math.max(maxSpreadMs, Math.max(...segment) - Math.min(...segment));
        }
        segment = [];
    };
    for (let i = 1; i < positions.length; i++) {
        const a = positions[i - 1];
        const b = positions[i];
        if (b.isSeek || a.isSeek) {
            flush();
            continue;
        }
        const dPos = b.pos - a.pos;
        const dCtx = (b.ctxT - a.ctxT) * 1000;
        if (dPos < -5 || dPos > dCtx + 100) {
            jumps++;
        }
        if (!b.jank && !a.jank && b.perfT - a.perfT < 120) {
            segment.push(b.pos - b.ctxT * 1000);
        } else {
            flush();
        }
    }
    flush();

    const rate = (n: number) => n / seconds;
    const w0 = start.worker;
    const w1 = end.worker;
    const c0 = start.consumer;
    const c1 = end.consumer;
    const wCount = (w: typeof w0) =>
        w !== null && w.cmd === 'alphasynth.transport.workerStats'
            ? w.sinkPosted + w.sinkReceived + w.mainPosted + w.mainReceived
            : 0;
    const result = {
        mode: out.mode === WebOutputMode.AudioWorklet ? 'worklet' : 'script',
        sampleRate: sr,
        crossOriginIsolated: (globalThis as { crossOriginIsolated?: boolean }).crossOriginIsolated ?? false,
        sharedArrayBufferDefined: typeof SharedArrayBuffer !== 'undefined',
        baseLatency: ctx.baseLatency,
        outputLatency: (ctx as AudioContext & { outputLatency?: number }).outputLatency ?? null,
        seconds,
        msgsPerSec: {
            main: rate(end.mainPosted + end.mainReceived - start.mainPosted - start.mainReceived),
            worker: rate(wCount(w1) - wCount(w0)),
            consumer:
                c0 !== null && c1 !== null ? rate(c1.messagesIn + c1.messagesOut - c0.messagesIn - c0.messagesOut) : -1
        },
        framesPlayed: c1?.framesPlayed ?? 0,
        steadyUnderrunQuanta:
            steadyStart !== null && steadyEnd !== null ? steadyEnd.underrunQuanta - steadyStart.underrunQuanta : -1,
        seekToSoundMs: seekToSound,
        flushToSoundMs: flushToSound,
        seekFirstPosErrorMs: seekFirstPos,
        phases,
        pauseToSilenceMs: pauseRuns,
        flushToSilenceMs: flushToSilence,
        chunkMs: (1024 / sr) * 1000,
        cursor: { updates: positions.length, jumps, maxSpreadMs }
    };
    engine.destroy();
    return result;
}

(window as unknown as { __transport: { run: typeof run } }).__transport = { run };

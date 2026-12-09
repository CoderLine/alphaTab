import { PortAudioConsumer } from '@coderline/alphasynth/webaudio/PortAudioConsumer';
import { type IChunkPort, PortAudioSink } from '@coderline/alphasynth/webaudio/PortAudioSink';
import type { WebTransportPortMessage } from '@coderline/alphasynth/webaudio/WebTransportProtocol';
import { describe, expect, it } from 'vitest';

/** Web-only transport pieces (not transpiled): PortAudioConsumer and PortAudioSink, driven synchronously. */

class Posted {
    readonly msgs: WebTransportPortMessage[] = [];
    post = (m: WebTransportPortMessage, _t: Transferable[]): void => {
        this.msgs.push(m);
    };
    ofType(t: string): WebTransportPortMessage[] {
        return this.msgs.filter(m => m.t === t);
    }
}

/** Interleaved stereo chunk: left = base + i, right = -(base + i). */
function chunk(epoch: number, frames: number, base: number): WebTransportPortMessage {
    const data = new Float32Array(frames * 2);
    for (let i = 0; i < frames; i++) {
        data[i * 2] = base + i;
        data[i * 2 + 1] = -(base + i);
    }
    return { t: 'chunk', epoch, frames, buffer: data.buffer };
}

function constChunk(epoch: number, frames: number, value: number): WebTransportPortMessage {
    const data = new Float32Array(frames * 2).fill(value);
    return { t: 'chunk', epoch, frames, buffer: data.buffer };
}

function render(c: PortAudioConsumer, frames: number): { l: Float32Array; r: Float32Array } {
    const l = new Float32Array(frames).fill(99);
    const r = new Float32Array(frames).fill(99);
    c.render(l, r, frames);
    return { l, r };
}

describe('PortAudioConsumer', () => {
    it('plays queued chunks in order, deinterleaved, and returns each chunk with a report once played', () => {
        const p = new Posted();
        const c = new PortAudioConsumer(p.post, () => 0);
        c.receive(chunk(0, 200, 0));
        c.receive(chunk(0, 200, 1000));

        const a = render(c, 128);
        expect(a.l[0]).toBe(0);
        expect(a.l[127]).toBe(127);
        expect(a.r[5]).toBe(-5);
        expect(p.ofType('return').length).toBe(0);

        const b = render(c, 128);
        expect(b.l[71]).toBe(199);
        expect(b.l[72]).toBe(1000);
        expect(b.r[72]).toBe(-1000);
        const returns = p.ofType('return');
        expect(returns.length).toBe(1);
        const ret = returns[0];
        if (ret.t === 'return') {
            expect(ret.epoch).toBe(0);
            expect(ret.played).toBe(200);
            expect(ret.buffer.byteLength).toBe(200 * 2 * 4);
        }
        expect(c.played).toBe(256);
        expect(c.queuedFrames).toBe(144);
    });

    it('returns chunks of an older epoch unplayed', () => {
        const p = new Posted();
        const c = new PortAudioConsumer(p.post, () => 0);
        c.receive({ t: 'flush', epoch: 1, fadeFrames: 128 });
        c.receive(chunk(0, 256, 5));
        expect(p.ofType('return').length).toBe(1);
        expect(c.queuedFrames).toBe(0);

        c.receive(chunk(1, 256, 7));
        const out = render(c, 128);
        expect(out.l[0]).toBe(7);
        expect(c.epoch).toBe(1);
    });

    it('fades the audio being played linearly to silence over fadeFrames, then reports the final count', () => {
        const p = new Posted();
        const c = new PortAudioConsumer(p.post, () => 0);
        c.receive(constChunk(0, 1024, 1));
        c.receive(constChunk(0, 1024, 1));
        c.receive(constChunk(0, 1024, 1));
        render(c, 128);

        c.receive({ t: 'flush', epoch: 1, fadeFrames: 300 });
        // Only the chunk under the playhead is needed for 300 fade frames (896 left in it).
        expect(p.ofType('return').length).toBe(2);
        expect(p.ofType('flushed').length).toBe(0);
        expect(c.isFading).toBe(true);
        c.receive(constChunk(1, 1024, 0.5));

        const out = render(c, 512);
        for (const k of [0, 1, 74, 149, 150, 225, 298, 299]) {
            expect(out.l[k]).toBeCloseTo((300 - 1 - k) / 300, 6);
            expect(out.r[k]).toBeCloseTo((300 - 1 - k) / 300, 6);
        }
        expect(out.l[149]).toBeCloseTo(0.5, 6);
        // New-epoch audio starts right after the fade.
        expect(out.l[300]).toBe(0.5);
        expect(out.l[511]).toBe(0.5);

        const flushed = p.ofType('flushed');
        expect(flushed.length).toBe(1);
        const f = flushed[0];
        if (f.t === 'flushed') {
            expect(f.prevEpoch).toBe(0);
            expect(f.prevPlayed).toBe(128 + 300);
            expect(f.epoch).toBe(1);
            expect(f.played).toBe(0);
        }
        expect(c.played).toBe(212);
        // Every pre-flush chunk is back: 2 at flush + the faded one.
        expect(p.ofType('return').length).toBe(3);
    });

    it('a flush with nothing queued completes at once', () => {
        const p = new Posted();
        const c = new PortAudioConsumer(p.post, () => 0);
        c.receive({ t: 'flush', epoch: 3, fadeFrames: 3528 });
        const f = p.ofType('flushed')[0];
        expect(f.t === 'flushed' && f.prevEpoch === 0 && f.prevPlayed === 0 && f.epoch === 3).toBe(true);
        expect(c.isFading).toBe(false);
    });

    it('underrun outputs silence without advancing the played count; the gap is counted when audio resumes', () => {
        const p = new Posted();
        const c = new PortAudioConsumer(p.post, () => 0);
        c.receive(chunk(0, 128, 1));
        render(c, 128);
        expect(c.played).toBe(128);

        const gap = render(c, 128);
        expect(gap.l.every(v => v === 0)).toBe(true);
        expect(gap.r.every(v => v === 0)).toBe(true);
        render(c, 128);
        expect(c.played).toBe(128);
        expect(c.stats.underrunQuanta).toBe(0);

        c.receive(chunk(0, 128, 1));
        expect(c.stats.underrunQuanta).toBe(2);
        expect(c.stats.underrunFrames).toBe(256);
        render(c, 128);
        expect(c.played).toBe(256);
    });

    it('silence after a flush (end of content, pause) is not an underrun', () => {
        const p = new Posted();
        const c = new PortAudioConsumer(p.post, () => 0);
        c.receive(chunk(0, 128, 1));
        render(c, 256);
        c.receive({ t: 'flush', epoch: 1, fadeFrames: 0 });
        render(c, 256);
        c.receive(chunk(1, 128, 1));
        expect(c.stats.underrunQuanta).toBe(0);
    });
});

class FakePort implements IChunkPort {
    readonly sent: WebTransportPortMessage[] = [];
    onmessage: ((ev: MessageEvent<WebTransportPortMessage>) => void) | null = null;
    postMessage(message: WebTransportPortMessage, _transfer: Transferable[]): void {
        this.sent.push(message);
    }
    reply(message: WebTransportPortMessage): void {
        this.onmessage?.({ data: message } as MessageEvent<WebTransportPortMessage>);
    }
}

function oneShot(frames: number, value: number, fadeFrames: number): WebTransportPortMessage {
    const data = new Float32Array(frames * 2).fill(value);
    return { t: 'oneShot', buffer: data.buffer, frames, fadeFrames };
}

describe('PortAudioConsumer one-shots', () => {
    it('adds the one-shot after the song frames and changes neither played counts nor reports', () => {
        const withOneShot = new Posted();
        const a = new PortAudioConsumer(withOneShot.post, () => 0);
        const without = new Posted();
        const b = new PortAudioConsumer(without.post, () => 0);
        for (const c of [a, b]) {
            c.receive(chunk(0, 256, 0));
            c.receive(chunk(0, 256, 1000));
        }
        a.receive(oneShot(300, 0.25, 64));
        const outA = render(a, 384);
        const outB = render(b, 384);
        for (const k of [0, 100, 299]) {
            expect(outA.l[k]).toBeCloseTo(outB.l[k] + 0.25, 5);
            expect(outA.r[k]).toBeCloseTo(outB.r[k] + 0.25, 5);
        }
        expect(outA.l[300]).toBe(outB.l[300]);
        expect(a.played).toBe(b.played);
        expect(withOneShot.msgs).toEqual(without.msgs);
        expect(a.stats.oneShotFramesPlayed).toBe(300);
    });

    it('sounds while the song is paused and survives a flush', () => {
        const p = new Posted();
        const c = new PortAudioConsumer(p.post, () => 0);
        c.receive(oneShot(1000, 0.5, 64));
        const silent = render(c, 128);
        expect(silent.l[0]).toBe(0.5);
        expect(c.played).toBe(0);
        c.receive({ t: 'flush', epoch: 1, fadeFrames: 128 });
        const after = render(c, 128);
        expect(after.l[127]).toBe(0.5);
        expect(c.played).toBe(0);
        expect(c.isPlayingOneShot).toBe(true);
        const reports = p.ofType('flushed');
        expect(reports.length).toBe(1);
        const f = reports[0];
        expect(f.t === 'flushed' && f.prevPlayed === 0 && f.played === 0).toBe(true);
    });

    it('a new one-shot fades out the sounding one over its fade frames', () => {
        const p = new Posted();
        const c = new PortAudioConsumer(p.post, () => 0);
        c.receive(oneShot(1000, 1, 64));
        render(c, 128);
        c.receive(oneShot(1000, 0.25, 100));
        const out = render(c, 256);
        for (const k of [0, 49, 99]) {
            expect(out.l[k]).toBeCloseTo(0.25 + (100 - 1 - k) / 100, 5);
        }
        expect(out.l[100]).toBe(0.25);
        expect(out.l[255]).toBe(0.25);
    });
});

describe('PortAudioSink', () => {
    it('posts full chunks, bounds writable frames by the pool, and turns returned chunks into credits and reports', () => {
        const port = new FakePort();
        const sink = new PortAudioSink(port, 256, 3);
        const reports: number[][] = [];
        let credits = 0;
        sink.onReport = (e, n) => reports.push([e, n]);
        sink.onCredit = () => credits++;
        expect(sink.writableFrames).toBe(768);

        const block = new Float32Array(256);
        for (let i = 0; i < 128; i++) {
            block[i * 2] = i;
            block[i * 2 + 1] = -i;
        }
        sink.write(block, 128);
        expect(port.sent.length).toBe(0);
        expect(sink.writableFrames).toBe(640);
        sink.write(block, 128);
        expect(port.sent.length).toBe(1);
        const first = port.sent[0];
        expect(first.t).toBe('chunk');
        if (first.t === 'chunk') {
            expect(first.frames).toBe(256);
            const data = new Float32Array(first.buffer);
            expect(data[2 * 130]).toBe(2);
            expect(data[2 * 130 + 1]).toBe(-2);
        }
        sink.write(block, 128);
        sink.commit();
        expect(port.sent.length).toBe(2);
        expect(port.sent[1].t === 'chunk' && port.sent[1].frames === 128).toBe(true);
        expect(sink.writableFrames).toBe(256);

        const back = port.sent[0];
        if (back.t === 'chunk') {
            port.reply({ t: 'return', buffer: back.buffer, epoch: 0, played: 256 });
        }
        expect(sink.writableFrames).toBe(512);
        expect(credits).toBe(1);
        expect(reports).toEqual([[0, 256]]);
    });

    it('transfers a one-shot outside the pool', () => {
        const port = new FakePort();
        const sink = new PortAudioSink(port, 256, 2);
        const samples = new Float32Array(600);
        sink.playOneShot(samples, 300, 441);
        expect(sink.writableFrames).toBe(512);
        expect(port.sent).toEqual([{ t: 'oneShot', buffer: samples.buffer, frames: 300, fadeFrames: 441 }]);
    });

    it('flush drops the partial chunk, posts the fade and starts a new epoch on later chunks', () => {
        const port = new FakePort();
        const sink = new PortAudioSink(port, 256, 2);
        const reports: number[][] = [];
        sink.onReport = (e, n) => reports.push([e, n]);
        sink.write(new Float32Array(256), 128);
        expect(sink.flush(3528)).toBe(1);
        expect(port.sent).toEqual([{ t: 'flush', epoch: 1, fadeFrames: 3528 }]);
        expect(sink.writableFrames).toBe(512);
        sink.write(new Float32Array(512), 256);
        const c = port.sent[1];
        expect(c.t === 'chunk' && c.epoch === 1 && c.frames === 256).toBe(true);

        port.reply({ t: 'flushed', prevEpoch: 0, prevPlayed: 4000, epoch: 1, played: 0 });
        expect(reports).toEqual([
            [0, 4000],
            [1, 0]
        ]);
    });
});

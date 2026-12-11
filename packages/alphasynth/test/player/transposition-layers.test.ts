import type { MidiEvent } from '@coderline/alphasynth/player/MidiTypes';
import { SynthWorkerHandler, type SynthWorkerOutput } from '@coderline/alphasynth/player/SynthWorkerHandler';
import type { AlphaSynthWorkerMessage } from '@coderline/alphasynth/player/SynthWorkerProtocol';
import { AuditRender } from 'test/test-helpers/AuditRender';
import { HostedHandlerOutput } from 'test/test-helpers/HostedHandlerOutput';
import { ScriptedAudioSink } from 'test/test-helpers/ScriptedAudioSink';
import { Sf2Builder } from 'test/test-helpers/Sf2Builder';
import { describe, expect, it } from 'vitest';

/**
 * Worker with a two-zone bank whose zones tell the selected zone apart by
 * pitch: keys 0–63 play a 441 Hz sine tracking the key from root 60, keys
 * 64–127 play an 882 Hz sine at every key (scale tuning 0). The same zones
 * are bank 0 / program 0 and the percussion bank 128 / program 0.
 *
 * MIDI timing is 1 tick = 1 sample (44100 ticks per beat at 1 s per beat).
 *
 * @internal
 */
class TranspositionHarness implements SynthWorkerOutput {
    static readonly rate: number = 44100;
    readonly handler: SynthWorkerHandler = new SynthWorkerHandler();
    readonly sink: ScriptedAudioSink = ScriptedAudioSink.forMilliseconds(100, TranspositionHarness.rate);
    readonly hosted: HostedHandlerOutput;
    private readonly _pending: Array<() => void> = [];
    /** Left channel of every frame played so far. */
    left: Float32Array = new Float32Array(0);

    constructor(events: Array<MidiEvent>) {
        this.hosted = new HostedHandlerOutput(this.handler, TranspositionHarness.rate);
        this.hosted.scheduler = this;
        this.handler.init(this.sink, TranspositionHarness.rate, this.hosted);
        this.sink.attach(this.handler, this.hosted);
        this.send({ cmd: 'alphasynth.loadBank', buffer: TranspositionHarness.bank() });
        this.send({
            cmd: 'alphasynth.loadMidi',
            events: events,
            tempoMap: [{ ticks: 0, microsecondsPerBeat: 1_000_000 }],
            timeSigMap: [{ ticks: 0, numerator: 4, denominatorPow: 2 }],
            ticksPerBeat: 44100,
            durationTicks: 441000
        });
    }

    static bank(): ArrayBuffer {
        const b = new Sf2Builder();
        const low = b.addSample({ data: Sf2Builder.sine(1616, 100), originalPitch: 60 });
        const high = b.addSample({ data: Sf2Builder.sine(1616, 50), originalPitch: 60 });
        const inst = b.addInstrument('zones');
        inst.addZone().keyRange(0, 63).sampleId(low).gen(54, 1);
        inst.addZone().keyRange(64, 127).sampleId(high).gen(54, 1).gen(56, 0);
        b.addPreset('melodic', 0, 0).addZone().instrument(inst.index);
        b.addPreset('drums', 0, 128).addZone().instrument(inst.index);
        return b.toArrayBuffer();
    }

    static note(channel: number, key: number, offTick: number): Array<MidiEvent> {
        return [
            { ticks: 0, type: 'noteOn', channel: channel, key: key, velocity: 100 },
            { ticks: offTick, type: 'noteOff', channel: channel, key: key }
        ];
    }

    send(msg: AlphaSynthWorkerMessage): void {
        this.hosted.send(msg);
        this.runPending();
    }

    sendToMain(_msg: AlphaSynthWorkerMessage): void {}

    /** The host's messages towards the player, in order. */
    get messages(): Array<AlphaSynthWorkerMessage> {
        return this.hosted.messages;
    }

    scheduleMicrotask(callback: () => void): void {
        this._pending.push(callback);
    }

    scheduleTimeout(callback: () => void): void {
        this._pending.push(callback);
    }

    runPending(): void {
        let guard = 0;
        while (this._pending.length > 0 && guard < 1000) {
            this._pending.shift()!();
            guard++;
        }
    }

    /** Plays `frames` frames and appends their left channel to {@link left}. */
    play(frames: number): void {
        const out = new Float32Array(this.left.length + frames);
        out.set(this.left, 0);
        const block = new Float32Array(512 * 2);
        let pos = this.left.length;
        let remaining = frames;
        while (remaining > 0) {
            const n = remaining < 512 ? remaining : 512;
            this.runPending();
            this.sink.consume(n, block);
            for (let i = 0; i < n; i++) {
                out[pos + i] = block[i * 2];
            }
            pos += n;
            remaining -= n;
        }
        this.left = out;
    }

    /** Frequency of the last `frames` frames played. */
    lastHz(frames: number): number {
        return AuditRender.zeroCrossingHz(this.left, TranspositionHarness.rate, this.left.length - frames);
    }

    lastRms(frames: number): number {
        return AuditRender.rms(this.left, this.left.length - frames);
    }

    static song(channel: number, semitones: number): AlphaSynthWorkerMessage {
        const pitches = new Map<number, number>();
        pitches.set(channel, semitones);
        return { cmd: 'alphasynth.applyTranspositionPitches', pitches: pitches };
    }
}

describe('two-layer key-shift transposition (PAR-107)', () => {
    const low = 441;
    const high = 882;

    it('reference: key 60 plays the low zone, key 65 the high zone', () => {
        const h = new TranspositionHarness(TranspositionHarness.note(0, 60, 200000));
        h.send({ cmd: 'alphasynth.play' });
        h.play(8820);
        expect(h.lastHz(4410)).toBeCloseTo(low, -1);
    });

    it('the song layer shifts the key before zone selection', () => {
        const h = new TranspositionHarness(TranspositionHarness.note(0, 60, 200000));
        h.send(TranspositionHarness.song(0, 5));
        h.send({ cmd: 'alphasynth.play' });
        h.play(8820);
        // Key 65 selects the high zone (a +500 cent offset on the low zone would give 588.7 Hz).
        expect(h.lastHz(4410)).toBeCloseTo(high, -1);
    });

    it('song and live layers add', () => {
        const h = new TranspositionHarness(TranspositionHarness.note(0, 60, 200000));
        h.send(TranspositionHarness.song(0, 2));
        h.send({ cmd: 'alphasynth.play' });
        h.play(8820);
        // Key 62 in the low zone: 441 · 2^(2/12).
        expect(h.lastHz(4410)).toBeCloseTo(495.0, -1);

        const h2 = new TranspositionHarness(TranspositionHarness.note(0, 60, 200000));
        h2.send(TranspositionHarness.song(0, 2));
        h2.send({ cmd: 'alphasynth.setChannelTranspositionPitch', channel: 0, semitones: 3 });
        h2.send({ cmd: 'alphasynth.play' });
        h2.play(8820);
        expect(h2.lastHz(4410)).toBeCloseTo(high, -1);
    });

    it('the live layer is skipped on percussion channels, the song layer is not', () => {
        const live = new TranspositionHarness(TranspositionHarness.note(9, 60, 200000));
        live.send({ cmd: 'alphasynth.setChannelTranspositionPitch', channel: 9, semitones: 5 });
        live.send({ cmd: 'alphasynth.play' });
        live.play(8820);
        expect(live.lastHz(4410)).toBeCloseTo(low, -1);

        // Channel 9 of the second port is percussion as well.
        const port2 = new TranspositionHarness(TranspositionHarness.note(25, 60, 200000));
        port2.send({ cmd: 'alphasynth.setPortCount', count: 2 });
        port2.send({ cmd: 'alphasynth.setChannelTranspositionPitch', channel: 25, semitones: 5 });
        port2.send({ cmd: 'alphasynth.play' });
        port2.play(8820);
        expect(port2.lastHz(4410)).toBeCloseTo(low, -1);

        const song = new TranspositionHarness(TranspositionHarness.note(9, 60, 200000));
        song.send(TranspositionHarness.song(9, 5));
        song.send({ cmd: 'alphasynth.play' });
        song.play(8820);
        expect(song.lastHz(4410)).toBeCloseTo(high, -1);
    });

    it('a live change re-pitches the sounding note, and its note-off still releases it', () => {
        // Note-off at 0.5 s; the voice was started unshifted.
        const h = new TranspositionHarness(TranspositionHarness.note(0, 60, 22050));
        h.send({ cmd: 'alphasynth.play' });
        h.play(8820);
        expect(h.lastHz(4410)).toBeCloseTo(low, -1);

        h.send({ cmd: 'alphasynth.setChannelTranspositionPitch', channel: 0, semitones: 12 });
        // Audio rendered before the change is still buffered (100 ms); measure after it.
        h.play(8820);
        expect(h.lastHz(2205)).toBeCloseTo(high, -1);

        // The note-off of key 60 reaches the moved voice: silence after the release.
        h.play(22050);
        expect(h.lastRms(4410)).toBeLessThan(1e-4);
    });

    it('resetChannelStates clears both layers and moves sounding notes back', () => {
        const h = new TranspositionHarness(TranspositionHarness.note(0, 60, 200000));
        h.send(TranspositionHarness.song(0, 1));
        h.send({ cmd: 'alphasynth.setChannelTranspositionPitch', channel: 0, semitones: 1 });
        h.send({ cmd: 'alphasynth.play' });
        h.play(8820);
        expect(h.lastHz(4410)).toBeCloseTo(495.0, -1);

        h.send({ cmd: 'alphasynth.resetChannelStates' });
        h.play(8820);
        expect(h.lastHz(2205)).toBeCloseTo(low, -1);

        const fresh = new TranspositionHarness(TranspositionHarness.note(0, 60, 200000));
        fresh.send(TranspositionHarness.song(0, 2));
        fresh.send({ cmd: 'alphasynth.resetChannelStates' });
        fresh.send({ cmd: 'alphasynth.play' });
        fresh.play(8820);
        expect(fresh.lastHz(4410)).toBeCloseTo(low, -1);
    });
});

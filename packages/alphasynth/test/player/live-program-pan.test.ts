import { VorbisDecoder } from '@coderline/alphasynth/core/audio/ogg/VorbisDecoder';
import { BankSelectMode } from '@coderline/alphasynth/core/core/SynthTypes';
import { AudioExporterCore } from '@coderline/alphasynth/player/AudioExporterCore';
import type { MidiEvent } from '@coderline/alphasynth/player/MidiTypes';
import type { OneShotOptions } from '@coderline/alphasynth/player/OneShotOptions';
import { SynthWorkerHandler, type SynthWorkerOutput } from '@coderline/alphasynth/player/SynthWorkerHandler';
import type { AlphaSynthWorkerMessage } from '@coderline/alphasynth/player/SynthWorkerProtocol';
import { AuditRender } from 'test/test-helpers/AuditRender';
import { HostedHandlerOutput } from 'test/test-helpers/HostedHandlerOutput';
import { OneShotTestData } from 'test/test-helpers/OneShotTestData';
import { ScriptedAudioSink } from 'test/test-helpers/ScriptedAudioSink';
import { Sf2Builder } from 'test/test-helpers/Sf2Builder';
import { TestData } from 'test/test-helpers/TestData';
import { describe, expect, it } from 'vitest';

/**
 * A worker behind its timeline with a bank whose presets tell themselves apart by pitch: key 69 of
 * a preset sounds the given semitones above 441 Hz.
 *
 * | program | bank | semitones |
 * |---|---|---|
 * | 0 | 0 | 0 |
 * | 1 | 0 | 12 |
 * | 2 | 0 | 9 |
 * | 0 | 7 | 5 |
 * | 0 | 128 (percussion) | 3 |
 * | 1 | 128 (percussion) | 7 |
 *
 * MIDI timing is 1 tick = 1 sample (44100 ticks per beat at 1 s per beat).
 *
 * @internal
 */
class LiveMixerHarness implements SynthWorkerOutput {
    static readonly rate: number = 44100;
    /** A length longer than the audio buffered when a live change arrives. */
    static readonly settle: number = 8192;
    readonly handler: SynthWorkerHandler = new SynthWorkerHandler(new VorbisDecoder());
    readonly sink: ScriptedAudioSink = ScriptedAudioSink.forMilliseconds(100, LiveMixerHarness.rate);
    readonly hosted: HostedHandlerOutput;
    private readonly _pending: Array<() => void> = [];
    /** The channels of the frames of the last {@link play}. */
    left: Float32Array = new Float32Array(0);
    right: Float32Array = new Float32Array(0);

    constructor(bank: ArrayBuffer) {
        this.hosted = new HostedHandlerOutput(this.handler, LiveMixerHarness.rate);
        this.hosted.scheduler = this;
        this.handler.init(this.sink, LiveMixerHarness.rate, this.hosted);
        this.sink.attach(this.handler, this.hosted);
        this.send({ cmd: 'alphasynth.setReverbType', type: -1 });
        this.send({ cmd: 'alphasynth.setChorusType', type: -1 });
        this.send({ cmd: 'alphasynth.loadBank', buffer: bank });
    }

    static bank(): ArrayBuffer {
        const b = new Sf2Builder();
        const sine = b.addSample({ data: Sf2Builder.sine(1616, 100), sampleRate: 44100, originalPitch: 69 });
        b.addSimplePreset('p0', 0, 0, sine).gen(54, 1);
        b.addSimplePreset('p1', 1, 0, sine).gen(54, 1).gen(51, 12);
        b.addSimplePreset('p2', 2, 0, sine).gen(54, 1).gen(51, 9);
        b.addSimplePreset('p0b7', 0, 7, sine).gen(54, 1).gen(51, 5);
        b.addSimplePreset('kit0', 0, 128, sine).gen(54, 1).gen(51, 3);
        b.addSimplePreset('kit1', 1, 128, sine).gen(54, 1).gen(51, 7);
        return b.toArrayBuffer();
    }

    static note(channel: number, start: number, end: number): Array<MidiEvent> {
        return [
            { ticks: start, type: 'noteOn', channel: channel, key: 69, velocity: 100 },
            { ticks: end, type: 'noteOff', channel: channel, key: 69 }
        ];
    }

    loadSong(events: Array<MidiEvent>, durationTicks: number): void {
        this.send({
            cmd: 'alphasynth.loadMidi',
            events: events,
            tempoMap: OneShotTestData.tempo(),
            timeSigMap: OneShotTestData.timeSig(),
            ticksPerBeat: 44100,
            durationTicks: durationTicks
        });
    }

    send(msg: AlphaSynthWorkerMessage): void {
        this.hosted.send(msg);
        this.runPending();
    }

    sendToMain(_msg: AlphaSynthWorkerMessage): void {}

    scheduleMicrotask(callback: () => void): void {
        this._pending.push(callback);
    }

    scheduleTimeout(callback: () => void): void {
        this._pending.push(callback);
    }

    runPending(): void {
        let guard = 0;
        while (this._pending.length > 0 && guard < 10000) {
            this._pending.shift()!();
            guard++;
        }
    }

    play(frames: number): void {
        this.left = new Float32Array(frames);
        this.right = new Float32Array(frames);
        const block = new Float32Array(128 * 2);
        for (let pos = 0; pos + 128 <= frames; pos += 128) {
            this.runPending();
            this.sink.consume(128, block);
            for (let i = 0; i < 128; i++) {
                this.left[pos + i] = block[i * 2];
                this.right[pos + i] = block[i * 2 + 1];
            }
        }
    }

    /** The semitones above 441 Hz of the last 4096 frames played. */
    get semitones(): number {
        const mix = new Float32Array(4096);
        const start = this.left.length - mix.length;
        for (let i = 0; i < mix.length; i++) {
            mix[i] = this.left[start + i] + this.right[start + i];
        }
        const hz = AuditRender.zeroCrossingHz(mix, LiveMixerHarness.rate);
        return Math.round((12 * Math.log(hz / 441)) / Math.log(2));
    }

    /** The share of the right channel in the level of the last 1024 frames played: 0 = left, 0.5 = center, 1 = right. */
    get balance(): number {
        const start = this.left.length - 1024;
        const left = AuditRender.rms(this.left, start);
        const right = AuditRender.rms(this.right, start);
        return right / (left + right);
    }

    static program(channel: number, program: number): AlphaSynthWorkerMessage {
        return { cmd: 'alphasynth.setProgram', channel: channel, program: program };
    }

    static pan(channel: number, pan: number): AlphaSynthWorkerMessage {
        return { cmd: 'alphasynth.setPan', channel: channel, pan: pan };
    }
}

describe('live program and pan', () => {
    function expectLive(h: LiveMixerHarness, reason: string): void {
        h.play(16384);
        expect(h.semitones, reason).toBe(12);
        expect(h.balance, reason).toBeGreaterThan(0.95);
    }

    it('a live program applies from the next note, replaces the bank of the song and hides its changes', () => {
        const h = new LiveMixerHarness(LiveMixerHarness.bank());
        const events: Array<MidiEvent> = [{ ticks: 0, type: 'controlChange', channel: 0, cc: 0, value: 7 }];
        for (const e of LiveMixerHarness.note(0, 0, 40000)) {
            events.push(e);
        }
        for (const e of LiveMixerHarness.note(0, 50000, 90000)) {
            events.push(e);
        }
        events.push({ ticks: 95000, type: 'controlChange', channel: 0, cc: 0, value: 0 });
        events.push({ ticks: 95000, type: 'programChange', channel: 0, program: 2 });
        for (const e of LiveMixerHarness.note(0, 100000, 140000)) {
            events.push(e);
        }
        for (const e of LiveMixerHarness.note(0, 150000, 190000)) {
            events.push(e);
        }
        h.loadSong(events, 200000);
        h.send({ cmd: 'alphasynth.play' });
        h.play(16384);
        expect(h.semitones).toBe(5);
        h.send(LiveMixerHarness.program(0, 1));
        h.play(16384);
        expect(h.semitones, 'the sounding note keeps its instrument').toBe(5);
        h.play(80000 - 32768);
        expect(h.semitones, 'the next note').toBe(12);
        h.play(50048);
        expect(h.semitones, 'after a change of the song').toBe(12);
        h.send(LiveMixerHarness.program(0, -1));
        h.play(50048);
        expect(h.semitones, 'the instrument the song has at this position').toBe(9);
    });

    it('the program of a percussion channel selects the drum kit', () => {
        const h = new LiveMixerHarness(LiveMixerHarness.bank());
        h.loadSong(LiveMixerHarness.note(9, 0, 200000), 441000);
        h.send({ cmd: 'alphasynth.play' });
        h.play(16384);
        expect(h.semitones).toBe(3);
        h.send(LiveMixerHarness.program(9, 1));
        h.send({ cmd: 'alphasynth.seek', tick: 0 });
        h.play(16384);
        expect(h.semitones).toBe(7);
    });

    it('a live pan moves the sounding note, hides the pan of the song and returns to it at once', () => {
        const h = new LiveMixerHarness(LiveMixerHarness.bank());
        const events: Array<MidiEvent> = [{ ticks: 0, type: 'controlChange', channel: 0, cc: 10, value: 0 }];
        for (const e of LiveMixerHarness.note(0, 0, 200000)) {
            events.push(e);
        }
        events.push({ ticks: 50000, type: 'controlChange', channel: 0, cc: 10, value: 127 });
        events.push({ ticks: 100000, type: 'controlChange', channel: 0, cc: 121, value: 0 });
        h.loadSong(events, 441000);
        h.send({ cmd: 'alphasynth.play' });
        h.play(LiveMixerHarness.settle);
        expect(h.balance).toBeLessThan(0.05);
        h.send(LiveMixerHarness.pan(0, 64));
        h.play(LiveMixerHarness.settle);
        expect(h.balance).toBeCloseTo(0.5, 2);
        h.play(60032 - 2 * LiveMixerHarness.settle);
        expect(h.balance, 'after a change of the song').toBeCloseTo(0.5, 2);
        h.send(LiveMixerHarness.pan(0, -1));
        h.play(LiveMixerHarness.settle);
        expect(h.balance, 'the pan the song has at this position').toBeGreaterThan(0.95);
        h.send(LiveMixerHarness.pan(0, 0));
        h.play(50048);
        expect(h.balance, 'after the song reset its controllers').toBeLessThan(0.05);
        h.send(LiveMixerHarness.pan(0, -1));
        h.play(LiveMixerHarness.settle);
        expect(h.balance, 'the center the song was reset to').toBeCloseTo(0.5, 2);
    });

    it('program and pan stay through seek, stop, loop, reload, another bank and more channels', () => {
        const h = new LiveMixerHarness(LiveMixerHarness.bank());
        const events: Array<MidiEvent> = [
            { ticks: 0, type: 'controlChange', channel: 0, cc: 10, value: 0 },
            { ticks: 0, type: 'programChange', channel: 0, program: 2 }
        ];
        for (const e of LiveMixerHarness.note(0, 0, 200000)) {
            events.push(e);
        }
        h.send(LiveMixerHarness.program(0, 1));
        h.send(LiveMixerHarness.pan(0, 127));
        h.loadSong(events, 200000);
        h.send({ cmd: 'alphasynth.play' });
        expectLive(h, 'set before the song');
        h.send({ cmd: 'alphasynth.seek', tick: 0 });
        expectLive(h, 'seek');
        h.send({ cmd: 'alphasynth.stop' });
        h.send({ cmd: 'alphasynth.play' });
        expectLive(h, 'stop');
        h.send({ cmd: 'alphasynth.setPlaybackRange', startTick: 0, endTick: 10000 });
        h.send({ cmd: 'alphasynth.setLoopEnabled', enabled: true });
        h.play(16384);
        expectLive(h, 'loop');
        h.send({ cmd: 'alphasynth.setLoopEnabled', enabled: false });
        h.send({ cmd: 'alphasynth.setPlaybackRange', startTick: 0, endTick: 0 });
        h.send({ cmd: 'alphasynth.setPortCount', count: 2 });
        h.loadSong(events, 200000);
        h.send({ cmd: 'alphasynth.play' });
        expectLive(h, 'reload with a second port');
        h.send({ cmd: 'alphasynth.loadBank', buffer: LiveMixerHarness.bank() });
        h.send({ cmd: 'alphasynth.seek', tick: 0 });
        expectLive(h, 'another bank');

        h.send({ cmd: 'alphasynth.resetChannelStates' });
        h.send({ cmd: 'alphasynth.seek', tick: 0 });
        h.play(16384);
        expect(h.semitones).toBe(9);
        expect(h.balance).toBeLessThan(0.05);
    });

    it('program and pan set before the song adds the channel apply', () => {
        const h = new LiveMixerHarness(LiveMixerHarness.bank());
        h.send(LiveMixerHarness.program(20, 1));
        h.send(LiveMixerHarness.pan(20, 127));
        h.send({ cmd: 'alphasynth.setPortCount', count: 2 });
        h.loadSong(LiveMixerHarness.note(20, 0, 200000), 441000);
        h.send({ cmd: 'alphasynth.play' });
        h.play(16384);
        expect(h.semitones).toBe(12);
        expect(h.balance).toBeGreaterThan(0.95);
    });

    it('decodes the SF3 samples of a live program before its notes play', () => {
        const h = new LiveMixerHarness(TestData.loadArrayBuffer('test-data/core/FluidR3Mono_GM.sf3'));
        h.loadSong(LiveMixerHarness.note(0, 0, 200000), 441000);
        expect(h.handler.pendingDecodeRequests).toBe(0);
        // not run to completion: the request is queued by the change, not by a note that stayed silent
        h.hosted.send(LiveMixerHarness.program(0, 40));
        expect(h.handler.pendingDecodeRequests).toBeGreaterThan(0);
        h.runPending();
        h.send({ cmd: 'alphasynth.play' });
        expect(h.handler.activeVoiceCount).toBeGreaterThan(0);

        // a program set before the song is planned with it
        const later = new LiveMixerHarness(TestData.loadArrayBuffer('test-data/core/FluidR3Mono_GM.sf3'));
        later.send(LiveMixerHarness.program(0, 40));
        later.loadSong(LiveMixerHarness.note(0, 0, 200000), 441000);
        later.send({ cmd: 'alphasynth.play' });
        expect(later.handler.activeVoiceCount).toBeGreaterThan(0);
    });

    it('one-shots play the program and pan of their options', () => {
        const h = new LiveMixerHarness(LiveMixerHarness.bank());
        const options: OneShotOptions = OneShotTestData.options();
        options.channelPrograms.set(0, 1);
        options.channelPans.set(0, 127);
        h.send({
            cmd: 'alphasynth.playOneShot',
            events: LiveMixerHarness.note(0, 0, 22050),
            tempoMap: OneShotTestData.tempo(),
            timeSigMap: OneShotTestData.timeSig(),
            ticksPerBeat: 44100,
            durationTicks: 22050,
            portCount: 1,
            options: options
        });
        h.play(16384);
        expect(h.semitones).toBe(12);
        expect(h.balance).toBeGreaterThan(0.95);
    });

    it('exports play the program and pan of their options', () => {
        const events: Array<MidiEvent> = [
            { ticks: 0, type: 'controlChange', channel: 0, cc: 10, value: 0 },
            { ticks: 0, type: 'programChange', channel: 0, program: 2 }
        ];
        for (const e of LiveMixerHarness.note(0, 0, 200000)) {
            events.push(e);
        }
        const programs = new Map<number, number>();
        programs.set(0, 1);
        const pans = new Map<number, number>();
        pans.set(0, 127);
        const core = new AudioExporterCore(
            {
                sampleRate: LiveMixerHarness.rate,
                masterVolume: 16383,
                metronomeVolume: 0,
                channelVolume: new Map<number, number>(),
                channelProgram: programs,
                channelPan: pans,
                channelTransposition: new Map<number, number>(),
                playbackRange: null,
                portCount: 1,
                soundFontBuffers: [],
                playbackSpeed: 1,
                reverbType: -1,
                chorusType: -1,
                masterTuning: 0,
                bankSelectMode: BankSelectMode.Gs,
                syncPoints: []
            },
            null
        );
        core.loadSoundBanks([LiveMixerHarness.bank()]);
        core.loadMidi(events, OneShotTestData.tempo(), OneShotTestData.timeSig(), 44100, 441000);
        core.applyOptions();
        const samples = core.render(8192)!.samples;
        core.destroy();
        const left = new Float32Array(samples.length / 2);
        const right = new Float32Array(samples.length / 2);
        for (let i = 0; i < left.length; i++) {
            left[i] = samples[i * 2];
            right[i] = samples[i * 2 + 1];
        }
        expect(AuditRender.zeroCrossingHz(right, LiveMixerHarness.rate, 4096)).toBeCloseTo(882, -1);
        expect(AuditRender.rms(left, 4096)).toBeLessThan(AuditRender.rms(right, 4096) * 0.05);
    });
});

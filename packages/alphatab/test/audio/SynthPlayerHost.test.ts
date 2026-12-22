import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { AlphaSynthMidiFileHandler } from '@coderline/alphatab/midi/AlphaSynthMidiFileHandler';
import { MidiFile } from '@coderline/alphatab/midi/MidiFile';
import { MidiFileGenerator } from '@coderline/alphatab/midi/MidiFileGenerator';
import { Settings } from '@coderline/alphatab/Settings';
import { PlayerState } from '@coderline/alphatab/synth/PlayerState';
import type { PlayerStateChangedEventArgs } from '@coderline/alphatab/synth/PlayerStateChangedEventArgs';
import type { PositionChangedEventArgs } from '@coderline/alphatab/synth/PositionChangedEventArgs';
import type { SynthPlayerAdapter } from '@coderline/alphatab/synth/player/SynthPlayerAdapter';
import { SynthPlayerFactory } from '@coderline/alphatab/synth/player/SynthPlayerFactory';
import {
    InProcessStart,
    type InProcessSynthOutput,
    InProcessSynthOutputFactory
} from 'test/audio/InProcessSynthOutput';
import { TestPlatform } from 'test/TestPlatform';
import { describe, expect, it } from 'vitest';

/**
 * A player of {@link SynthPlayerFactory.createPlayer} on an in-process renderer, recording its
 * state and position events.
 * @internal
 */
class SynthPlayerHostRig {
    public readonly outputs: InProcessSynthOutputFactory = new InProcessSynthOutputFactory();
    public readonly player: SynthPlayerAdapter;
    public readonly output: InProcessSynthOutput;
    public readonly states: PlayerStateChangedEventArgs[] = [];
    public readonly positions: PositionChangedEventArgs[] = [];
    public ready: number = 0;

    public constructor(sampleRate: number, startMode: InProcessStart, deferReplies: boolean) {
        this.outputs.sampleRate = sampleRate;
        this.outputs.startMode = startMode;
        this.outputs.deferReplies = deferReplies;
        this.player = SynthPlayerFactory.createPlayer(this.outputs, new Settings());
        this.output = this.outputs.last;
        this.player.ready.on(() => {
            this.ready++;
        });
        this.player.stateChanged.on(e => {
            this.states.push(e);
        });
        this.player.positionChanged.on(e => {
            this.positions.push(e);
        });
    }

    /** 120 bpm 4/4, 960 ticks per quarter: one bar = 2000 ms = 3840 ticks, four bars. */
    public static song(): MidiFile {
        const score = ScoreLoader.loadAlphaTex('\\tempo 120 . C4.4*4 | D4.4*4 | E4.4*4 | F4.4*4');
        const midi = new MidiFile();
        new MidiFileGenerator(score, new Settings(), new AlphaSynthMidiFileHandler(midi)).generate();
        return midi;
    }

    public async load(): Promise<void> {
        this.player.loadSoundFont(await TestPlatform.loadFile('test-data/audio/default.sf2'), false);
        this.player.loadMidiFile(SynthPlayerHostRig.song());
        this.output.runPending();
    }
}

describe('SynthPlayerHostTests', () => {
    it('state-and-seek-are-reported-before-the-call-returns', async () => {
        const rig = new SynthPlayerHostRig(44100, InProcessStart.OnConnect, true);
        await rig.load();
        rig.states.splice(0, rig.states.length);

        rig.player.play();
        expect(rig.states.length).toBe(1);
        expect(rig.states[0].state).toBe(PlayerState.Playing);
        expect(rig.player.state).toBe(PlayerState.Playing);

        rig.output.play(500);
        const seeksBefore = rig.positions.filter(p => p.isSeek).length;
        rig.player.tickPosition = 1920;
        const seeks = rig.positions.filter(p => p.isSeek);
        expect(seeks.length).toBe(seeksBefore + 1);
        expect(seeks[seeks.length - 1].currentTick).toBe(1920);
        // 1920 ticks at 960 ticks per quarter and 120 bpm
        expect(seeks[seeks.length - 1].currentTime).toBeCloseTo(1000, 6);
        expect(rig.player.tickPosition).toBe(1920);

        rig.player.pause();
        expect(rig.states.length).toBe(2);
        expect(rig.states[1].state).toBe(PlayerState.Paused);
        expect(rig.player.state).toBe(PlayerState.Paused);
    });

    it('the-renderer-is-moved-by-transport-commands', async () => {
        const rig = new SynthPlayerHostRig(44100, InProcessStart.OnConnect, false);
        await rig.load();
        rig.player.play();
        rig.output.play(300);
        rig.player.pause();
        expect(rig.output.sentOf('alphasynth.play').length).toBe(0);
        expect(rig.output.sentOf('alphasynth.pause').length).toBe(0);
        expect(rig.output.sentOf('alphasynth.transport').length).toBe(2);
        expect(rig.output.sentOf('alphasynth.loadMidi').length).toBe(1);
    });

    it('ready-waits-for-the-renderer', async () => {
        const rig = new SynthPlayerHostRig(44100, InProcessStart.Manual, false);
        expect(rig.player.isReady).toBe(false);
        expect(rig.ready).toBe(0);
        rig.output.start();
        expect(rig.player.isReady).toBe(true);
        expect(rig.ready).toBe(1);
    });

    it('the-timeline-uses-the-sample-rate-of-the-renderer', async () => {
        for (const rate of [44100, 48000]) {
            const rig = new SynthPlayerHostRig(rate, InProcessStart.Manual, false);
            // song and sound font arrive before the renderer is ready
            await rig.load();
            rig.output.start();
            rig.output.runPending();
            rig.player.play();
            rig.output.play(1000);
            // 1000 ms at 120 bpm and 960 ticks per quarter: 1920 ticks, reported at most 50 ms
            // of output and one 441-frame step late
            const tick = rig.player.tickPosition;
            expect(tick).toBeLessThanOrEqual(1920);
            expect(tick).toBeGreaterThan(1920 - 96 - 20);
        }
    });

    it('samples-played-reports-the-frames-of-the-device', async () => {
        const rig = new SynthPlayerHostRig(44100, InProcessStart.OnConnect, true);
        await rig.load();
        let total = 0;
        rig.player.output.samplesPlayed.on(frames => {
            expect(frames).toBeGreaterThan(0);
            total += frames;
        });

        rig.player.play();
        rig.output.play(500);
        // a report comes at most every 50 ms of output and one 441-frame step late
        expect(rig.output.sink.playedFrames).toBe(22050);
        expect(total).toBeLessThanOrEqual(22050);
        expect(total).toBeGreaterThan(22050 - 2205 - 441);

        // a seek starts a new count of the renderer
        const beforeSeek = total;
        rig.player.tickPosition = 13440;
        rig.output.play(5000);
        expect(rig.player.state).toBe(PlayerState.Paused);
        expect(total - beforeSeek).toBe(rig.output.sink.playedFrames - 22050);
    });

    it('a-synthesizer-enabled-again-plays-on-a-new-output', async () => {
        const rig = new SynthPlayerHostRig(44100, InProcessStart.OnConnect, true);
        await rig.load();
        rig.player.isSynthesizerEnabled = false;
        expect(rig.output.destroyed).toBe(true);

        rig.player.isSynthesizerEnabled = true;
        const output = rig.outputs.last;
        expect(rig.outputs.outputs.length).toBe(2);
        expect(output.destroyed).toBe(false);
        output.runPending();
        rig.player.play();
        output.play(500);
        expect(output.sink.peak).toBeGreaterThan(0.01);
        // 500 ms at 120 bpm and 960 ticks per quarter: 960 ticks, reported at most 50 ms late
        expect(rig.player.tickPosition).toBeGreaterThan(960 - 96 - 20);
    });
});

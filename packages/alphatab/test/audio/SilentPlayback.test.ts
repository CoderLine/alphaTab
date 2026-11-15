import { TransportAction } from '@coderline/alphasynth/player/TransportAction';
import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { AlphaSynthMidiFileHandler } from '@coderline/alphatab/midi/AlphaSynthMidiFileHandler';
import { AlphaTabMetronomeEvent, type MidiEvent, MidiEventType } from '@coderline/alphatab/midi/MidiEvent';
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
    InProcessSynthOutputFactory,
    type ManualSynthTime
} from 'test/audio/InProcessSynthOutput';
import { TestPlatform } from 'test/TestPlatform';
import { describe, expect, it } from 'vitest';

/**
 * A synthesized player of {@link SynthPlayerFactory.createPlayer} on an in-process renderer whose
 * audio device consumes frames only when the test plays them, and a platform clock that moves only
 * when the test advances it. Records the player's events.
 * @internal
 */
class SilentPlaybackRig {
    public readonly outputs: InProcessSynthOutputFactory = new InProcessSynthOutputFactory();
    public readonly player: SynthPlayerAdapter;
    public readonly output: InProcessSynthOutput;
    public readonly time: ManualSynthTime;
    public readonly states: PlayerStateChangedEventArgs[] = [];
    public readonly positions: PositionChangedEventArgs[] = [];
    public readonly events: MidiEvent[] = [];
    public readyForPlayback: number = 0;

    public constructor() {
        this.outputs.startMode = InProcessStart.OnConnect;
        this.player = SynthPlayerFactory.createPlayer(this.outputs, new Settings());
        this.output = this.outputs.last;
        this.time = this.outputs.time;
        this.player.readyForPlayback.on(() => {
            this.readyForPlayback++;
        });
        this.player.stateChanged.on(e => {
            this.states.push(e);
        });
        this.player.positionChanged.on(e => {
            this.positions.push(e);
        });
        this.player.midiEventsPlayed.on(e => {
            for (const ev of e.events) {
                this.events.push(ev);
            }
        });
    }

    /** 120 bpm 4/4, 960 ticks per quarter: one quarter = 500 ms = 960 ticks, four bars of quarters. */
    public loadSong(): void {
        const score = ScoreLoader.loadAlphaTex('\\tempo 120 . C4.4*4 | D4.4*4 | E4.4*4 | F4.4*4');
        const midi = new MidiFile();
        new MidiFileGenerator(score, new Settings(), new AlphaSynthMidiFileHandler(midi)).generate();
        this.player.loadMidiFile(midi);
        this.output.runPending();
    }

    public async loadSoundFont(): Promise<void> {
        this.player.loadSoundFont(await TestPlatform.loadFile('test-data/audio/default.sf2'), false);
        this.output.runPending();
    }

    /** The song positions reported so far that are not seeks. */
    public moves(): PositionChangedEventArgs[] {
        return this.positions.filter(p => !p.isSeek);
    }

    public noteOnTicks(): number[] {
        return this.events.filter(e => e.type === MidiEventType.NoteOn).map(e => e.tick);
    }

    public clicks(): number {
        return this.events.filter(e => e instanceof AlphaTabMetronomeEvent).length;
    }
}

describe('SilentPlaybackTests', () => {
    it('positions-and-events-move-on-the-platform-clock-every-50-ms', () => {
        const rig = new SilentPlaybackRig();
        rig.loadSong();
        rig.player.midiEventsPlayedFilter = [MidiEventType.NoteOn];
        expect(rig.player.play()).toBe(true);
        expect(rig.player.state).toBe(PlayerState.Playing);

        // the ticks at 50, 100, ..., 950 ms; the one due at 1000 ms runs with the next advance
        rig.time.advance(1000);
        const moves = rig.moves();
        expect(moves.length).toBe(19);
        for (let i = 0; i < moves.length; i++) {
            // 120 bpm, 960 ticks per quarter: 1920 ticks per second, 96 per 50 ms
            expect(moves[i].currentTime).toBeCloseTo((i + 1) * 50, 6);
            expect(Math.abs(moves[i].currentTick - (i + 1) * 96)).toBeLessThanOrEqual(1);
        }
        // the quarters at 0 and 500 ms have been played, the one at 1000 ms not yet
        expect(rig.noteOnTicks()).toEqual([0, 960]);

        rig.time.advance(500);
        expect(rig.moves().length).toBe(29);
        // 1450 ms: 2784 ticks
        expect(Math.abs(rig.player.tickPosition - 2784)).toBeLessThanOrEqual(1);
        expect(rig.noteOnTicks()).toEqual([0, 960, 1920]);
        expect(rig.player.state).toBe(PlayerState.Playing);
    });

    it('a-suspended-audio-context-does-not-freeze-a-silent-player', () => {
        const rig = new SilentPlaybackRig();
        rig.loadSong();
        rig.player.play();
        // the audio device consumes nothing, as a suspended audio context
        rig.time.advance(2010);
        expect(Math.abs(rig.player.tickPosition - 3840)).toBeLessThanOrEqual(1);
        expect(rig.output.sink.playedFrames).toBe(0);
        expect(rig.output.sentOf('alphasynth.transport').length).toBe(0);

        rig.player.pause();
        rig.time.advance(1000);
        expect(Math.abs(rig.player.tickPosition - 3840)).toBeLessThanOrEqual(1);
        rig.player.play();
        rig.time.advance(510);
        expect(Math.abs(rig.player.tickPosition - 3840 - 960)).toBeLessThanOrEqual(1);
        expect(rig.output.sentOf('alphasynth.transport').length).toBe(0);
    });

    it('a-count-in-runs-on-the-platform-clock', () => {
        const rig = new SilentPlaybackRig();
        rig.loadSong();
        rig.player.countInVolume = 1;
        rig.player.midiEventsPlayedFilter = [MidiEventType.AlphaTabMetronome];
        rig.player.play();
        expect(rig.states.length).toBe(1);

        // one bar at 120 bpm 4/4: 2000 ms with clicks at 0, 500, 1000 and 1500 ms
        rig.time.advance(1560);
        expect(rig.clicks()).toBe(4);
        expect(rig.moves().length).toBe(0);
        expect(rig.player.tickPosition).toBe(0);
        expect(rig.states.length).toBe(1);

        rig.time.advance(410);
        expect(rig.states.length).toBe(1);
        expect(rig.player.tickPosition).toBe(0);

        // the count-in ends at 2000 ms: alphaTab re-enters the playing state, the song starts
        rig.time.advance(500);
        expect(rig.states.length).toBe(2);
        expect(rig.states[1].state).toBe(PlayerState.Playing);
        expect(rig.states[1].stopped).toBe(false);
        // the song's own metronome event of its first beat follows the four clicks
        expect(rig.clicks()).toBe(5);
        // the song's ticks at 2050, ..., 2450 ms: 450 ms of song
        expect(rig.moves().length).toBe(9);
        expect(rig.moves()[0].currentTime).toBeCloseTo(50, 6);
        expect(Math.abs(rig.player.tickPosition - 864)).toBeLessThanOrEqual(1);
    });

    it('readiness-waits-for-song-and-sound-font', async () => {
        const rig = new SilentPlaybackRig();
        expect(rig.player.isReady).toBe(true);
        expect(rig.player.isReadyForPlayback).toBe(false);
        rig.loadSong();
        expect(rig.player.isReadyForPlayback).toBe(false);
        rig.player.play();
        rig.time.advance(500);
        expect(rig.player.tickPosition).toBeGreaterThan(0);
        expect(rig.player.isReadyForPlayback).toBe(false);
        expect(rig.readyForPlayback).toBe(0);

        await rig.loadSoundFont();
        expect(rig.player.isReadyForPlayback).toBe(true);
        expect(rig.readyForPlayback).toBe(1);
    });

    it('the-first-sound-font-joins-a-playing-player-without-a-pause', async () => {
        const rig = new SilentPlaybackRig();
        rig.loadSong();
        rig.player.play();
        rig.time.advance(1000);
        const joinTick = rig.player.tickPosition;
        rig.states.splice(0, rig.states.length);
        // the API sets the channel volumes when the player is ready for playback
        rig.player.readyForPlayback.on(() => {
            rig.player.setChannelVolume(0, 0.5);
        });

        await rig.loadSoundFont();
        expect(rig.states.length).toBe(0);
        expect(rig.player.state).toBe(PlayerState.Playing);
        expect(rig.readyForPlayback).toBe(1);
        // 950 ms on the platform clock
        expect(Math.abs(joinTick - 1824)).toBeLessThanOrEqual(1);

        // the renderer gets the bank, the volumes, then a seek to the timeline's tick and a play without count-in
        const sent = rig.output.sent;
        const transports = rig.output.sentOf('alphasynth.transport');
        expect(transports.length).toBe(2);
        const bank = sent.indexOf(rig.output.sentOf('alphasynth.loadBank')[0]);
        const volume = sent.indexOf(rig.output.sentOf('alphasynth.setVolume')[0]);
        const seek = sent.indexOf(transports[0]);
        expect(bank).toBeGreaterThanOrEqual(0);
        expect(volume).toBeGreaterThan(bank);
        expect(seek).toBeGreaterThan(volume);
        const first = transports[0];
        const second = transports[1];
        expect(first.cmd === 'alphasynth.transport' && second.cmd === 'alphasynth.transport').toBe(true);
        if (first.cmd === 'alphasynth.transport' && second.cmd === 'alphasynth.transport') {
            expect(first.action).toBe(TransportAction.Seek);
            expect(first.tick).toBe(joinTick);
            expect(second.action).toBe(TransportAction.Play);
        }

        // the position holds until the renderer reports played frames
        const movesAtJoin = rig.moves().length;
        rig.time.advance(500);
        expect(rig.player.tickPosition).toBe(joinTick);
        expect(rig.moves().length).toBe(movesAtJoin);

        // then it follows the frames the device played, audibly, and never moves back
        rig.output.play(1000);
        expect(rig.player.state).toBe(PlayerState.Playing);
        expect(rig.states.length).toBe(0);
        expect(rig.output.sink.peak).toBeGreaterThan(0);
        const moves = rig.moves();
        expect(moves.length).toBeGreaterThan(movesAtJoin);
        let last = 0;
        for (const p of moves) {
            expect(p.currentTick).toBeGreaterThanOrEqual(last);
            last = p.currentTick;
        }
        // 1000 ms of audio: 1920 ticks, reported at most 50 ms of output and one 441-frame step late
        const tick = rig.player.tickPosition;
        expect(tick).toBeLessThanOrEqual(joinTick + 1920);
        expect(tick).toBeGreaterThan(joinTick + 1920 - 96 - 20);
    });

    it('a-second-sound-font-pauses-a-playing-player', async () => {
        const rig = new SilentPlaybackRig();
        await rig.loadSoundFont();
        rig.loadSong();
        rig.player.play();
        rig.output.play(500);
        expect(rig.player.state).toBe(PlayerState.Playing);
        rig.states.splice(0, rig.states.length);

        await rig.loadSoundFont();
        expect(rig.states.length).toBe(1);
        expect(rig.states[0].state).toBe(PlayerState.Paused);
        expect(rig.player.state).toBe(PlayerState.Paused);
    });
});

import { AudioExporterCore } from '@coderline/alphasynth/player/AudioExporterCore';
import type { MediaLineFollower } from '@coderline/alphasynth/player/MediaLineFollower';
import type { TimelinePlayerOutput } from '@coderline/alphasynth/player/TimelinePlayerOutput';
import {
    EventEmitter,
    EventEmitterOfT,
    type IEventEmitter,
    type IEventEmitterOfT
} from '@coderline/alphatab/EventEmitter';
import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { AlphaSynthMidiFileHandler } from '@coderline/alphatab/midi/AlphaSynthMidiFileHandler';
import { MidiEventType } from '@coderline/alphatab/midi/MidiEvent';
import { MidiFile } from '@coderline/alphatab/midi/MidiFile';
import { MidiFileGenerator } from '@coderline/alphatab/midi/MidiFileGenerator';
import { BackingTrack } from '@coderline/alphatab/model/BackingTrack';
import type { Score } from '@coderline/alphatab/model/Score';
import { PlayerMode } from '@coderline/alphatab/PlayerSettings';
import { Settings } from '@coderline/alphatab/Settings';
import type { BackingTrackSyncPoint } from '@coderline/alphatab/synth/IAlphaSynth';
import { AudioExportOptions } from '@coderline/alphatab/synth/IAudioExporter';
import type { IBackingTrackSynthOutput } from '@coderline/alphatab/synth/IBackingTrackSynthOutput';
import type { ISynthOutput, ISynthOutputDevice } from '@coderline/alphatab/synth/ISynthOutput';
import { SynthMidiConverter } from '@coderline/alphatab/synth/player/SynthMidiConverter';
import {
    type ISynthPlayerOutput,
    type SynthPlayerAdapter,
    SynthPlayerOutputView
} from '@coderline/alphatab/synth/player/SynthPlayerAdapter';
import { SynthPlayerAudioExporter } from '@coderline/alphatab/synth/player/SynthPlayerAudioExporter';
import {
    type IPlayerClock,
    type ISynthPlayerOutputFactory,
    SynthPlayerFactory
} from '@coderline/alphatab/synth/player/SynthPlayerFactory';
import { InProcessStart, InProcessSynthOutput, ManualSynthTime } from 'test/audio/InProcessSynthOutput';
import { TestPlatform } from 'test/TestPlatform';
import { describe, expect, it } from 'vitest';

/**
 * The synthesizer played together with a backing track that alphaTab rendered itself: a stem of
 * the guitar track is the backing track, the guitar is muted in the player and the synthesizer
 * plays the bass following a simulated media clock. What the device plays plus the stem at the
 * media time of each frame must equal the export of the whole song on the media's time axis,
 * sample by sample.
 *
 * The material makes the comparison exact: at 48 kHz and 125, 150, 100 or 90 BPM every beat
 * starts on a multiple of the 128-frame render block (and of the export's 64-frame block), and
 * the notes are moved one tick (20 to 33 frames) after their beat, so every note starts inside
 * the first half of a render block in both renders. A follower more than one tick early or more
 * than about 2 ms late moves notes into other blocks and the comparison fails. Each step keeps
 * the media on a multiple of the render block.
 */
describe('MixedPlaybackExactTests', () => {
    /** 4 bars and an empty one at 125 BPM: a quarter is 480 ms, 23040 frames, 180 render blocks. */
    function songTex(tempi: number[], syncMs: number[]): string {
        const guitar = [
            ':8 E4 G4 B4 G4 E4 G4 B4 G4',
            'A4 C5 E5 C5 A4 C5 E5 C5',
            'D4 F#4 A4 F#4 D4 F#4 A4 F#4',
            'E4 G4 B4 G4 E4 B4 E5 B4',
            'r.1'
        ];
        const bass = [':4 E2 E2 G2 E2', 'A2 A2 C3 A2', 'D2 D2 F#2 D2', 'E2 B2 E2 E2', 'r.1'];
        const guitarBars: string[] = [];
        for (let i = 0; i < guitar.length; i++) {
            guitarBars.push(i > 0 && tempi[i] !== tempi[i - 1] ? `\\tempo ${tempi[i]} ${guitar[i]}` : guitar[i]);
        }
        const sync: string[] = [];
        for (let bar = 0; bar < syncMs.length; bar++) {
            sync.push(`\\sync ${bar} 0 ${syncMs[bar]}`);
        }
        return `
            \\tempo ${tempi[0]}
            .
            \\track "Guitar"
            \\instrument 25
            ${guitarBars.join(' | ')}
            \\track "Bass"
            \\instrument 33
            ${bass.join(' | ')}
            .
            ${sync.join(' ')}`;
    }

    const plainTempi: number[] = [125, 125, 125, 125, 125];
    const changedTempi: number[] = [125, 150, 100, 90, 90];

    /** The bar starts of {@link changedTempi} in milliseconds, all on multiples of 128 frames at 48 kHz. */
    const changedBarStarts: number[] = [0, 1920, 3520, 5920, (5920 * 3 + 8000) / 3];

    it('identity-sync-points', async () => {
        const song = MixedExactSong.create(songTex(plainTempi, []));
        const soundFont = await MixedExactRig.soundFont();
        const audio = MixedExactAudio.render(song, song, [], 0, soundFont, true);
        const rig = MixedExactRig.create(song, soundFont, true);
        rig.play();
        rig.run(7000);
        // from 1 s on: the start (media seen moving after ~50 ms, then 200 ms pre-roll) has passed
        audio.expectExact(rig, 'play', MixedExactTimes.ms(1000), MixedExactTimes.ms(7000));
        expect(rig.follower.starts).toBe(1);
        expect(rig.follower.restarts).toBe(0);
        rig.destroy();
    });

    it('non-trivial-sync-points', async () => {
        // the backing track is the guitar of a copy with other tempi; the sync points map the original onto it
        const song = MixedExactSong.create(songTex(plainTempi, changedBarStarts));
        const recording = MixedExactSong.create(songTex(changedTempi, []));
        const soundFont = await MixedExactRig.soundFont();
        const audio = MixedExactAudio.render(song, recording, song.syncPoints, 0, soundFont, true);
        const rig = MixedExactRig.create(song, soundFont, true);
        rig.play();
        rig.run(8500);
        audio.expectExact(rig, 'play', MixedExactTimes.ms(1000), MixedExactTimes.ms(8500));
        expect(rig.follower.starts).toBe(1);
        expect(rig.follower.restarts).toBe(0);
        rig.destroy();
    });

    /** A backing track beginning with 400 ms of silence, the sync points shifted by it. */
    function leadingSilenceSong(): MixedExactSong {
        const shifted: number[] = [];
        for (let bar = 0; bar < plainTempi.length; bar++) {
            shifted.push(400 + bar * 1920);
        }
        return MixedExactSong.create(songTex(plainTempi, shifted));
    }

    it('leading-silence-with-shifted-sync-points', async () => {
        const song = leadingSilenceSong();
        const soundFont = await MixedExactRig.soundFont();
        const audio = MixedExactAudio.render(song, song, song.syncPoints, MixedExactTimes.ms(400), soundFont, true);
        // the export starts at the song start, the media time of the first sync point
        expect(audio.fullStart).toBe(MixedExactTimes.ms(400));
        const rig = MixedExactRig.create(song, soundFont, true);
        rig.play();
        // loading the backing track places the media at 0, play() at the song start
        expect(rig.media.seekTimes).toEqual([0, 400]);
        rig.run(3000);
        audio.expectExact(rig, 'play', MixedExactTimes.ms(1400), MixedExactTimes.ms(3400));
        expect(rig.follower.starts).toBe(1);
        expect(rig.follower.restarts).toBe(0);
        rig.destroy();
    });

    it('media-moved-into-leading-silence-waits-for-the-song-start', async () => {
        const song = leadingSilenceSong();
        const soundFont = await MixedExactRig.soundFont();
        const audio = MixedExactAudio.render(song, song, song.syncPoints, MixedExactTimes.ms(400), soundFont, true);
        const rig = MixedExactRig.create(song, soundFont, true);
        rig.play();
        rig.run(2000);
        // the listener moves the audio element back into the silence (96 ms, a multiple of the
        // render block): the synthesizer stays silent until the media reaches the song start, then
        // plays the song from its start
        const jumpAt = rig.wallFrame;
        rig.media.frame = 36 * MixedExactTimes.StepFrames;
        rig.run(4000);
        audio.expectExact(rig, 'from the silence', MixedExactTimes.ms(300), MixedExactTimes.ms(4100), jumpAt);
        expect(rig.follower.starts).toBe(2);
        expect(rig.follower.restarts).toBe(0);
        rig.destroy();
    });

    it('seek-restarts-once-and-aligns', async () => {
        const song = MixedExactSong.create(songTex(plainTempi, changedBarStarts));
        const recording = MixedExactSong.create(songTex(changedTempi, []));
        const soundFont = await MixedExactRig.soundFont();
        // effects off: a restart drops the reverb of what was played before its pre-roll, which
        // stays above the tolerance for longer than the compared window
        const audio = MixedExactAudio.render(song, recording, song.syncPoints, 0, soundFont, false);
        const rig = MixedExactRig.create(song, soundFont, false);
        rig.play();
        rig.run(1500);
        audio.expectExact(rig, 'before seek', MixedExactTimes.ms(1000), MixedExactTimes.ms(1500));
        // the user seeks to the start of bar 3 (media 3520 ms)
        rig.player.timePosition = 2 * 1920;
        // loading the backing track and play() placed the media at the start before
        expect(rig.media.seekTimes).toEqual([0, 0, 3520]);
        const seekAt = rig.mediaFrame;
        rig.run(3000);
        // notes begun up to 200 ms before the seek target sound from where they are; older ones are missing
        audio.expectExact(rig, 'after seek', seekAt + MixedExactTimes.ms(1000), seekAt + MixedExactTimes.ms(3000));
        expect(rig.follower.starts).toBe(2);
        expect(rig.follower.restarts).toBe(0);
        rig.destroy();
    });

    it('sync-point-change-while-playing-keeps-the-media-and-aligns', async () => {
        const song = MixedExactSong.create(songTex(plainTempi, changedBarStarts));
        const recording = MixedExactSong.create(songTex(changedTempi, []));
        const soundFont = await MixedExactRig.soundFont();
        // effects off, see seek-restarts-once-and-aligns
        const audio = MixedExactAudio.render(song, recording, song.syncPoints, 0, soundFont, false);
        // the player starts with sync points of the score tempo, which do not fit the recording
        const plain = MixedExactSong.create(songTex(plainTempi, [0, 1920, 3840, 5760, 7680]));
        const rig = MixedExactRig.create(plain, soundFont, false);
        rig.play();
        rig.run(3000);
        const seeks = rig.media.seekTimes.length;
        const restarts = rig.follower.restarts;
        rig.player.updateSyncPoints(song.syncPoints);
        rig.renderer.runPending();
        // media 3000 ms lies in bar 1, which the recording plays in 1600 ms: song 3216 ms, tick 6432
        expect(rig.media.seekTimes.length).toBe(seeks);
        expect(Math.abs(rig.player.tickPosition - 6432)).toBeLessThan(100);
        const changeAt = rig.mediaFrame;
        rig.run(3000);
        audio.expectExact(
            rig,
            'after change',
            changeAt + MixedExactTimes.ms(1000),
            changeAt + MixedExactTimes.ms(3000)
        );
        // the synthesizer restarts once at the song time of the media on the new axis
        expect(rig.follower.starts).toBe(1);
        expect(rig.follower.restarts).toBe(restarts + 1);
        rig.destroy();
    });

    it('synthesizer-without-media-plays-along-the-sync-points', async () => {
        // mode 5 without backing-track audio: the synthesizer drives the time on its own transport
        const song = MixedExactSong.create(songTex(plainTempi, changedBarStarts));
        const soundFont = await MixedExactRig.soundFont();
        // the bass only: its quarters stay on the render blocks of both renders, whose events start
        // at block boundaries (64 frames in the export, 128 live)
        const audio = MixedExactAudio.renderAlong(song, soundFont);
        const rig = MixedExactRig.createWithoutMedia(song, soundFont);
        rig.play();
        rig.run(3520);
        // the sync points put bar 2 (tick 7680) at 3520 ms; the score tempo would be at tick 7040
        expect(Math.abs(rig.player.tickPosition - 7680)).toBeLessThan(250);
        // the reported time is the score time of the tick, as with a media: 2 bars at 125 BPM
        expect(Math.abs(rig.player.timePosition - 3840)).toBeLessThan(125);
        rig.run(8500 - 3520);
        audio.expectExactAlone(rig, MixedExactTimes.ms(500), MixedExactTimes.ms(8500));
        expect(rig.follower.starts).toBe(0);
        rig.destroy();
    });

    it('speed-change-starts-once-and-aligns', async () => {
        const song = MixedExactSong.create(songTex(plainTempi, []));
        const soundFont = await MixedExactRig.soundFont();
        // effects off: the start at the new speed drops the reverb of what was played before, see
        // seek-restarts-once-and-aligns
        const audio = MixedExactAudio.render(song, song, [], 0, soundFont, false);
        const half = MixedExactAudio.renderSong(song, 0.5, soundFont, false);
        const rig = MixedExactRig.create(song, soundFont, false);
        rig.play();
        rig.run(1920);
        audio.expectExact(rig, 'before speed change', MixedExactTimes.ms(1000), MixedExactTimes.ms(1920));
        const starts = rig.follower.starts;

        // at the start of bar 2 the media and the song slow down to half speed
        rig.player.playbackSpeed = 0.5;
        expect(rig.media.playbackRate).toBe(0.5);
        const slowAt = rig.wallFrame;
        rig.run(1000 / 3);
        // a speed change is a new media line: the follower starts once at the new speed
        expect(rig.follower.starts).toBe(starts + 1);
        // an even number of steps in all: the media stays on a multiple of the render block
        rig.run(2880 - 1000 / 3);
        // the notes begun before the change end within 1 s; from then on the device plays the song at half speed
        half.expectExactAtSpeed(rig, slowAt + MixedExactTimes.ms(1000), slowAt + MixedExactTimes.ms(2880));

        rig.player.playbackSpeed = 1;
        const fastAt = rig.mediaFrame;
        rig.run(1000 / 3);
        expect(rig.follower.starts).toBe(starts + 2);
        rig.run(2000);
        audio.expectExact(
            rig,
            'after speed change',
            fastAt + MixedExactTimes.ms(1000),
            fastAt + MixedExactTimes.ms(2000)
        );
        // no further start and no restart for a difference
        expect(rig.follower.starts).toBe(starts + 2);
        expect(rig.follower.restarts).toBe(0);
        rig.destroy();
    });
});

/**
 * Frame and millisecond conversions at the sample rate of {@link MixedPlaybackExactTests}.
 * @internal
 */
class MixedExactTimes {
    public static readonly SampleRate: number = 48000;
    /** The frames the device plays per step, one render block. */
    public static readonly StepFrames: number = 128;

    /** The frames of `ms` milliseconds. */
    public static ms(ms: number): number {
        return Math.round((ms * MixedExactTimes.SampleRate) / 1000);
    }
}

/**
 * A song of {@link MixedPlaybackExactTests}: its MIDI with every note one tick after its beat,
 * its sync points and the channels of its guitar (the stem) and bass (the synthesizer).
 * @internal
 */
class MixedExactSong {
    public readonly score: Score;
    public readonly midi: MidiFile;
    public readonly syncPoints: BackingTrackSyncPoint[];
    public readonly transpositionPitches: Map<number, number>;
    public readonly guitarChannels: number[];
    public readonly bassChannels: number[];

    public constructor(
        score: Score,
        midi: MidiFile,
        syncPoints: BackingTrackSyncPoint[],
        transpositionPitches: Map<number, number>
    ) {
        this.score = score;
        this.midi = midi;
        this.syncPoints = syncPoints;
        this.transpositionPitches = transpositionPitches;
        const guitar = score.tracks[0].playbackInfo;
        const bass = score.tracks[1].playbackInfo;
        this.guitarChannels = [guitar.primaryChannel, guitar.secondaryChannel];
        this.bassChannels = [bass.primaryChannel, bass.secondaryChannel];
    }

    public static create(tex: string): MixedExactSong {
        const score = ScoreLoader.loadAlphaTex(tex);
        const generated = new MidiFile();
        const generator = new MidiFileGenerator(score, new Settings(), new AlphaSynthMidiFileHandler(generated));
        generator.applyTranspositionPitches = false;
        generator.generate();
        const midi = new MidiFile();
        midi.format = generated.format;
        midi.division = generated.division;
        for (const e of generated.events) {
            if (e.type === MidiEventType.NoteOn || e.type === MidiEventType.NoteOff) {
                e.tick += 1;
            }
            midi.addEvent(e);
        }
        return new MixedExactSong(score, midi, generator.syncPoints, generator.transpositionPitches);
    }
}

/**
 * An offline render: interleaved samples and the media frame of the first one.
 * @internal
 */
class MixedExactExport {
    public readonly samples: Float32Array;
    public readonly startFrame: number;

    public constructor(samples: Float32Array, startFrame: number) {
        this.samples = samples;
        this.startFrame = startFrame;
    }
}

/**
 * The reference audio of a scenario: the export of the whole song on the media's time axis and
 * the backing track (a stem of the guitar), or an export of the bass alone at another speed.
 * @internal
 */
class MixedExactAudio {
    /** Interleaved samples of the export of the whole song, starting at {@link fullStart}. */
    public readonly full: Float32Array;
    /** The media frame of the first frame of {@link full}: the media time sync points give the song start. */
    public fullStart: number = 0;
    /** Interleaved samples of the backing track, or of the bass alone for {@link expectExactAtSpeed}. */
    public readonly stem: Float32Array;

    public constructor(full: Float32Array, stem: Float32Array) {
        this.full = full;
        this.stem = stem;
    }

    /**
     * Exports `song` with `syncPoints` (all tracks) and the guitar of `recording` (no sync points)
     * preceded by `leadFrames` frames of silence as the backing track, with the export's default
     * effects or with the effects off.
     */
    public static render(
        song: MixedExactSong,
        recording: MixedExactSong,
        syncPoints: BackingTrackSyncPoint[],
        leadFrames: number,
        soundFont: Uint8Array,
        effects: boolean
    ): MixedExactAudio {
        const full = MixedExactAudio._export(song, syncPoints, [], 1, soundFont, effects);
        const guitar = MixedExactAudio._export(recording, [], recording.bassChannels, 1, soundFont, effects).samples;
        const stem = new Float32Array(guitar.length + leadFrames * 2);
        stem.set(guitar, leadFrames * 2);
        const audio = new MixedExactAudio(full.samples, stem);
        audio.fullStart = full.startFrame;
        return audio;
    }

    /** Exports the bass of `song` along its sync points, as {@link full}. */
    public static renderAlong(song: MixedExactSong, soundFont: Uint8Array): MixedExactAudio {
        const bass = MixedExactAudio._export(song, song.syncPoints, song.guitarChannels, 1, soundFont, true);
        const audio = new MixedExactAudio(bass.samples, new Float32Array(0));
        audio.fullStart = bass.startFrame;
        return audio;
    }

    /** Exports the bass of `song` alone at `speed` (no sync points). */
    public static renderSong(
        song: MixedExactSong,
        speed: number,
        soundFont: Uint8Array,
        effects: boolean
    ): MixedExactAudio {
        return new MixedExactAudio(
            new Float32Array(0),
            MixedExactAudio._export(song, [], song.guitarChannels, speed, soundFont, effects).samples
        );
    }

    /**
     * Renders `song` offline as alphaTab's audio export does (its option mapping, the engine's
     * export core), with `silentChannels` at volume 0, with the export's effects or with the
     * effects off.
     */
    private static _export(
        song: MixedExactSong,
        syncPoints: BackingTrackSyncPoint[],
        silentChannels: number[],
        speed: number,
        soundFont: Uint8Array,
        effects: boolean
    ): MixedExactExport {
        const options = new AudioExportOptions();
        options.sampleRate = MixedExactTimes.SampleRate;
        options.masterVolume = 1;
        options.metronomeVolume = 0;
        options.useSyncPoints = syncPoints.length > 0;
        options.soundFonts = [soundFont];
        for (const channel of silentChannels) {
            options.trackVolume.set(channel, 0);
        }
        const converted = SynthMidiConverter.fromMidiFile(song.midi);
        const synthOptions = SynthPlayerAudioExporter.buildOptions(
            options,
            converted,
            syncPoints,
            song.transpositionPitches
        );
        // alphaTab's export has neither a speed nor an effects option
        synthOptions.playbackSpeed = speed;
        if (!effects) {
            synthOptions.reverbType = -1;
            synthOptions.chorusType = -1;
        }
        const core = new AudioExporterCore(synthOptions, null);
        core.loadSoundBanks(synthOptions.soundFontBuffers);
        core.loadMidi(
            converted.events,
            converted.tempoMap,
            converted.timeSigMap,
            converted.ticksPerBeat,
            converted.durationTicks
        );
        core.applyOptions();
        const chunks: Float32Array[] = [];
        let length = 0;
        let startFrame = 0;
        for (let i = 0; i < 1000; i++) {
            const chunk = core.render(24000);
            if (!chunk) {
                break;
            }
            if (i === 0) {
                startFrame = MixedExactTimes.ms(chunk.currentTimeMs);
            }
            chunks.push(chunk.samples);
            length += chunk.samples.length;
        }
        core.destroy();
        const samples = new Float32Array(length);
        let offset = 0;
        for (const chunk of chunks) {
            samples.set(chunk, offset);
            offset += chunk.length;
        }
        return new MixedExactExport(samples, startFrame);
    }

    /**
     * Expects backing track plus played audio to equal the full export at every frame the device
     * played from device frame `fromWall` on while the media was between the media frames
     * `fromMedia` and `toMedia`.
     */
    public expectExact(
        rig: MixedExactRig,
        label: string,
        fromMedia: number,
        toMedia: number,
        fromWall: number = 0
    ): void {
        let compared = 0;
        let maxDiff = 0;
        let firstDiff = -1;
        let peak = 0;
        const played = rig.played;
        for (let f = fromWall; f < rig.wallFrame; f++) {
            const m = rig.mediaFrameAt(f);
            if (m < fromMedia || m >= toMedia || m < 0) {
                continue;
            }
            const r = m - this.fullStart;
            for (let c = 0; c < 2; c++) {
                const reference = r >= 0 && r * 2 + c < this.full.length ? this.full[r * 2 + c] : 0;
                const stem = m * 2 + c < this.stem.length ? this.stem[m * 2 + c] : 0;
                const synth = reference - stem;
                const diff = Math.abs(stem + played[f * 2 + c] - reference);
                peak = Math.max(peak, Math.abs(synth));
                if (diff > maxDiff) {
                    maxDiff = diff;
                }
                if (diff > MixedExactAudio.Tolerance && firstDiff < 0) {
                    firstDiff = m;
                }
            }
            compared++;
        }
        expect(compared, `${label}: frames compared`).toBeGreaterThan((toMedia - fromMedia) / 2);
        // the synthesizer's part is audible in the window
        expect(peak, `${label}: synthesizer peak`).toBeGreaterThan(0.05);
        expect(firstDiff, `${label}: first media frame off by ${maxDiff}`).toBe(-1);
    }

    /**
     * Expects the device alone to play {@link full}, aligned at the first audible frame, from
     * export frame `from` to `to`.
     */
    public expectExactAlone(rig: MixedExactRig, from: number, to: number): void {
        const played = rig.played;
        let deviceStart = -1;
        for (let f = 0; f * 2 < played.length && deviceStart < 0; f++) {
            if (Math.abs(played[f * 2]) > 1e-6 || Math.abs(played[f * 2 + 1]) > 1e-6) {
                deviceStart = f;
            }
        }
        let exportStart = -1;
        for (let f = 0; f * 2 < this.full.length && exportStart < 0; f++) {
            if (Math.abs(this.full[f * 2]) > 1e-6 || Math.abs(this.full[f * 2 + 1]) > 1e-6) {
                exportStart = f;
            }
        }
        const offset = deviceStart - exportStart;
        // the song starts with the play, within the first render steps
        expect(offset).toBeGreaterThanOrEqual(0);
        expect(offset).toBeLessThan(MixedExactTimes.ms(50));
        let maxDiff = 0;
        let firstDiff = -1;
        let peak = 0;
        let compared = 0;
        for (let e = from; e < to; e++) {
            const f = e + offset;
            if (f >= rig.wallFrame || e * 2 + 1 >= this.full.length) {
                break;
            }
            for (let c = 0; c < 2; c++) {
                const reference = this.full[e * 2 + c];
                const diff = Math.abs(played[f * 2 + c] - reference);
                peak = Math.max(peak, Math.abs(reference));
                maxDiff = Math.max(maxDiff, diff);
                if (diff > MixedExactAudio.Tolerance && firstDiff < 0) {
                    firstDiff = e;
                }
            }
            compared++;
        }
        expect(compared, 'alone: frames compared').toBeGreaterThan((to - from) / 2);
        expect(peak, 'alone: peak').toBeGreaterThan(0.05);
        expect(firstDiff, `alone: first export frame off by ${maxDiff}`).toBe(-1);
    }

    /**
     * Expects the device to play the bass export at the speed of {@link renderSong} between the
     * wall frames `fromWall` and `toWall`, aligned at the media frame heard at `fromWall`.
     */
    public expectExactAtSpeed(rig: MixedExactRig, fromWall: number, toWall: number): void {
        const rate = rig.rateAt(fromWall);
        const start = Math.round(rig.mediaFrameAt(fromWall) / rate);
        let maxDiff = 0;
        let firstDiff = -1;
        let peak = 0;
        for (let f = fromWall; f < toWall; f++) {
            const e = start + (f - fromWall);
            for (let c = 0; c < 2; c++) {
                const reference = e * 2 + c < this.stem.length ? this.stem[e * 2 + c] : 0;
                const diff = Math.abs(rig.played[f * 2 + c] - reference);
                peak = Math.max(peak, Math.abs(reference));
                maxDiff = Math.max(maxDiff, diff);
                if (diff > MixedExactAudio.Tolerance && firstDiff < 0) {
                    firstDiff = f;
                }
            }
        }
        expect(peak, 'at speed: synthesizer peak').toBeGreaterThan(0.05);
        expect(firstDiff, `at speed: first wall frame off by ${maxDiff}`).toBe(-1);
    }

    /** Float32 rounding of summing two renders, far below a note shifted by one block. */
    public static readonly Tolerance: number = 1e-4;
}

/**
 * A backing track on a simulated media clock: it plays at {@link playbackRate} while playing,
 * seeks at once and reports its time when the rig says so.
 * @internal
 */
class MixedExactMedia implements IBackingTrackSynthOutput {
    /** The media position in frames. */
    public frame: number = 0;
    public playing: boolean = false;
    public readonly seekTimes: number[] = [];

    public timeUpdate: IEventEmitterOfT<number> = new EventEmitterOfT<number>();
    public backingTrackDuration: number = 9000;
    public playbackRate: number = 1;
    public masterVolume: number = 1;
    public sampleRate: number = MixedExactTimes.SampleRate;

    public get timeMs(): number {
        return (this.frame * 1000) / MixedExactTimes.SampleRate;
    }

    public report(): void {
        (this.timeUpdate as EventEmitterOfT<number>).trigger(this.timeMs);
    }

    public seekTo(time: number): void {
        this.frame = MixedExactTimes.ms(time);
        this.seekTimes.push(time);
    }

    public readonly ended: IEventEmitter = new EventEmitter();
    public loadBackingTrack(_backingTrack: BackingTrack): void {}
    public open(_bufferTimeInMilliseconds: number): void {
        (this.ready as EventEmitter).trigger();
    }
    public play(): void {
        this.playing = true;
    }
    public destroy(): void {}
    public pause(): void {
        this.playing = false;
    }
    public addSamples(_samples: Float32Array): void {}
    public resetSamples(): void {}
    public activate(): void {}

    public ready: IEventEmitter = new EventEmitter();
    public samplesPlayed: IEventEmitterOfT<number> = new EventEmitterOfT<number>();
    public sampleRequest: IEventEmitter = new EventEmitter();

    public async enumerateOutputDevices(): Promise<ISynthOutputDevice[]> {
        return [] as ISynthOutputDevice[];
    }
    public async setOutputDevice(_device: ISynthOutputDevice | null): Promise<void> {}
    public async getOutputDevice(): Promise<ISynthOutputDevice | null> {
        return null;
    }
}

/**
 * Creates the in-process renderer of the player at 48 kHz, its clock and the host's clock on
 * one {@link ManualSynthTime}.
 * @internal
 */
class MixedExactOutputFactory implements ISynthPlayerOutputFactory {
    public readonly time: ManualSynthTime = new ManualSynthTime();
    public readonly outputs: InProcessSynthOutput[] = [];

    public createClock(): IPlayerClock {
        return this.time.createClock();
    }

    public createAudioOutput(_settings: Settings): ISynthPlayerOutput {
        return this._create();
    }

    public createSilentOutput(_sampleRate: number): ISynthPlayerOutput {
        return this._create();
    }

    public createOutputView(host: TimelinePlayerOutput): ISynthOutput {
        return new SynthPlayerOutputView(host);
    }

    private _create(): InProcessSynthOutput {
        const output = new InProcessSynthOutput(MixedExactTimes.SampleRate);
        output.startMode = InProcessStart.OnConnect;
        output.handler.clock = this.time.createClock();
        output.sink.recordPlayed = true;
        this.outputs.push(output);
        return output;
    }
}

/**
 * A player in `EnabledBackingTrackWithSynthesizer` on a {@link MixedExactMedia}, the guitar
 * muted. Each step plays one render block on the device: the clock moves 128 frames, the
 * media with it at its rate, the media reports its time every 18 to 20 steps (about 50 ms)
 * and the device consumes 128 frames. The media frame heard at each device frame is logged.
 * @internal
 */
class MixedExactRig {
    public readonly outputs: MixedExactOutputFactory = new MixedExactOutputFactory();
    public readonly media: MixedExactMedia = new MixedExactMedia();
    public readonly player: SynthPlayerAdapter;
    /** The device frames played so far. */
    public wallFrame: number = 0;
    private readonly _stepMedia: number[] = [];
    private readonly _stepRate: number[] = [];
    private _step: number = 0;
    private _nextReport: number = 19;
    private static readonly _reportSteps: number[] = [19, 18, 20, 19];

    public constructor() {
        const settings = new Settings();
        settings.player.playerMode = PlayerMode.EnabledBackingTrackWithSynthesizer;
        this.player = SynthPlayerFactory.createExternalPlayer(this.outputs, this.media, settings, this.media.ended);
    }

    public static async soundFont(): Promise<Uint8Array> {
        return await TestPlatform.loadFile('test-data/audio/default.sf2');
    }

    /** The player on `song`, the guitar muted, with the player's default effects or with the effects off. */
    public static create(song: MixedExactSong, soundFont: Uint8Array, effects: boolean): MixedExactRig {
        const rig = new MixedExactRig();
        rig.media.backingTrackDuration = 9000;
        rig.player.loadMidiFile(song.midi);
        // the song has a backing track, so the player follows the media
        const backingTrack = new BackingTrack();
        backingTrack.rawAudioFile = new Uint8Array(4);
        song.score.backingTrack = backingTrack;
        rig.player.loadBackingTrack(song.score);
        rig.player.updateSyncPoints(song.syncPoints);
        for (const channel of song.guitarChannels) {
            rig.player.setChannelMute(channel, true);
        }
        rig.player.loadSoundFont(soundFont, false);
        if (!effects) {
            rig.player.player.setReverbType(-1);
            rig.player.player.setChorusType(-1);
        }
        rig.renderer.runPending();
        return rig;
    }

    /** The player on `song`, the guitar muted, with a backing track without audio: no media is present. */
    public static createWithoutMedia(song: MixedExactSong, soundFont: Uint8Array): MixedExactRig {
        const rig = new MixedExactRig();
        rig.player.loadMidiFile(song.midi);
        song.score.backingTrack = new BackingTrack();
        rig.player.loadBackingTrack(song.score);
        rig.player.updateSyncPoints(song.syncPoints);
        for (const channel of song.guitarChannels) {
            rig.player.setChannelMute(channel, true);
        }
        rig.player.loadSoundFont(soundFont, false);
        rig.renderer.runPending();
        return rig;
    }

    public get renderer(): InProcessSynthOutput {
        return this.outputs.outputs[0];
    }

    public get follower(): MediaLineFollower {
        return this.renderer.handler.mediaLineFollower;
    }

    /** The interleaved samples the device played, from the first step on. */
    public get played(): number[] {
        return this.renderer.sink.played;
    }

    /** The media frame now. */
    public get mediaFrame(): number {
        return this.media.frame;
    }

    public play(): void {
        this.player.play();
        this.renderer.runPending();
    }

    /** Plays `ms` milliseconds (rounded up to whole steps). */
    public run(ms: number): void {
        const steps = Math.ceil(MixedExactTimes.ms(ms) / MixedExactTimes.StepFrames);
        for (let i = 0; i < steps; i++) {
            this._runStep();
        }
    }

    private _runStep(): void {
        const frames = MixedExactTimes.StepFrames;
        const rate = this.media.playing ? this.media.playbackRate : 0;
        this._stepMedia.push(this.media.frame);
        this._stepRate.push(rate);
        this.outputs.time.advance((frames * 1000) / MixedExactTimes.SampleRate);
        this.media.frame += frames * rate;
        // the device played the step's frames before the media reports the time at its end
        const renderer = this.renderer;
        renderer.runPending();
        renderer.sink.consume(frames);
        renderer.runPending();
        this.wallFrame += frames;
        this._step++;
        if (this._step >= this._nextReport) {
            this._nextReport = this._step + MixedExactRig._reportSteps[this._step % MixedExactRig._reportSteps.length];
            if (this.media.playing) {
                this.media.report();
                renderer.runPending();
            }
        }
    }

    /** The media frame heard at device frame `f`; -1 while the media did not play. */
    public mediaFrameAt(f: number): number {
        const step = Math.floor(f / MixedExactTimes.StepFrames);
        const rate = this._stepRate[step];
        if (rate === 0) {
            return -1;
        }
        return this._stepMedia[step] + (f - step * MixedExactTimes.StepFrames) * rate;
    }

    /** The media rate at device frame `f`. */
    public rateAt(f: number): number {
        return this._stepRate[Math.floor(f / MixedExactTimes.StepFrames)];
    }

    public destroy(): void {
        this.player.destroy();
    }
}

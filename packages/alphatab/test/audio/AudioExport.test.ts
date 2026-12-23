import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { AlphaSynthMidiFileHandler } from '@coderline/alphatab/midi/AlphaSynthMidiFileHandler';
import { NoteOffEvent, NoteOnEvent, ProgramChangeEvent, TempoChangeEvent } from '@coderline/alphatab/midi/MidiEvent';
import { MidiFile, MidiFileFormat, MidiTrack } from '@coderline/alphatab/midi/MidiFile';
import { MidiFileGenerator } from '@coderline/alphatab/midi/MidiFileGenerator';
import type { Score } from '@coderline/alphatab/model/Score';
import { Settings } from '@coderline/alphatab/Settings';
import { ExternalMediaSynthOutput } from '@coderline/alphatab/synth/ExternalMediaSynthOutput';
import type { IAlphaSynth } from '@coderline/alphatab/synth/IAlphaSynth';
import { type AudioExportChunk, AudioExportOptions } from '@coderline/alphatab/synth/IAudioExporter';
import { SynthPlayerFactory } from '@coderline/alphatab/synth/player/SynthPlayerFactory';
import { InProcessSynthOutputFactory } from 'test/audio/InProcessSynthOutput';
import { TestPlatform } from 'test/TestPlatform';
import { describe, expect, it } from 'vitest';

/**
 * The chunks of a complete audio export and their samples joined.
 * @internal
 */
class ExportedAudio {
    public readonly chunks: AudioExportChunk[];
    public readonly samples: Float32Array;
    public readonly sampleRate: number;

    public constructor(chunks: AudioExportChunk[], sampleRate: number) {
        this.chunks = chunks;
        this.sampleRate = sampleRate;
        let length = 0;
        for (const chunk of chunks) {
            length += chunk.samples.length;
        }
        this.samples = new Float32Array(length);
        let offset = 0;
        for (const chunk of chunks) {
            this.samples.set(chunk.samples, offset);
            offset += chunk.samples.length;
        }
    }

    public get frames(): number {
        return this.samples.length / 2;
    }

    /** The largest absolute sample value in the given time range. */
    public peak(startMillis: number, endMillis: number): number {
        const start = Math.max(0, Math.floor((startMillis * this.sampleRate) / 1000) * 2);
        const end = Math.min(this.samples.length, Math.floor((endMillis * this.sampleRate) / 1000) * 2);
        let max = 0;
        for (let i = start; i < end; i++) {
            max = Math.max(max, Math.abs(this.samples[i]));
        }
        return max;
    }

    public rms(): number {
        let sum = 0;
        for (let i = 0; i < this.samples.length; i++) {
            sum += this.samples[i] * this.samples[i];
        }
        return Math.sqrt(sum / this.samples.length);
    }
}

describe('AudioExportTests', () => {
    async function exportAudio(
        score: Score,
        prepareOptions: (options: AudioExportOptions) => void,
        synth: IAlphaSynth | null = null,
        withSoundFont: boolean = true,
        chunkMillis: number = 300
    ): Promise<ExportedAudio> {
        const midi: MidiFile = new MidiFile();
        const generator: MidiFileGenerator = new MidiFileGenerator(
            score,
            new Settings(),
            new AlphaSynthMidiFileHandler(midi)
        );
        generator.applyTranspositionPitches = false;
        generator.generate();

        const options = new AudioExportOptions();
        options.masterVolume = 1;
        options.metronomeVolume = 0;
        options.sampleRate = 44100;
        if (withSoundFont) {
            options.soundFonts = [await TestPlatform.loadFile('test-data/audio/default.sf2')];
        }
        prepareOptions(options);

        const exporter = SynthPlayerFactory.createAudioExporter(new InProcessSynthOutputFactory(), synth);
        await exporter.initialize(options, midi, generator.syncPoints, generator.transpositionPitches);
        const chunks: AudioExportChunk[] = [];
        for (let i = 0; i < 1000; i++) {
            const chunk = await exporter.render(chunkMillis);
            if (!chunk) {
                break;
            }
            chunks.push(chunk);
        }
        exporter.destroy();
        return new ExportedAudio(chunks, options.sampleRate);
    }

    /** One 4/4 bar of eighths at 120 bpm: 2000ms, 3840 ticks. */
    const eighthsTex = `
        \\tempo 120
        .
        \\ts 4 4
        :8 C4 * 8
    `;

    function expectContiguousChunks(audio: ExportedAudio, endTick: number, endTime: number) {
        let time = 0;
        let previousTick = 0;
        for (const chunk of audio.chunks) {
            expect(chunk.currentTime).toBeCloseTo(time, 6);
            expect(chunk.currentTick).toBeGreaterThan(previousTick);
            expect(chunk.endTick).toBe(endTick);
            expect(chunk.endTime).toBeCloseTo(endTime, 6);
            time += (chunk.samples.length / 2 / audio.sampleRate) * 1000;
            previousTick = chunk.currentTick;
        }
        // the export ends with the block containing the end of the song (64 frames)
        const last = audio.chunks[audio.chunks.length - 1];
        expect(last.currentTick).toBeGreaterThanOrEqual(endTick);
        expect(audio.frames).toBeGreaterThanOrEqual((endTime * audio.sampleRate) / 1000);
        expect(audio.frames).toBeLessThan((endTime * audio.sampleRate) / 1000 + 64);
    }

    it('export-test', async () => {
        const audio = await exportAudio(ScoreLoader.loadAlphaTex(eighthsTex), _options => {});

        // 300ms chunks: 13248 frames (rounded up to whole 64-frame blocks)
        expect(audio.chunks.length).toBe(7);
        expect(audio.chunks[0].samples.length).toBe(13248 * 2);
        expectContiguousChunks(audio, 3840, 2000);

        // every eighth (250ms) is attacked again
        for (let i = 0; i < 8; i++) {
            const onset = audio.peak(i * 250, i * 250 + 50);
            expect(onset, `eighth ${i}`).toBeGreaterThan(0.025);
            expect(onset, `eighth ${i}`).toBeLessThan(1);
            if (i > 0) {
                expect(onset, `eighth ${i}`).toBeGreaterThan(audio.peak(i * 250 - 30, i * 250) * 1.3);
            }
        }
    });

    it('export-long-chunk', async () => {
        const audio = await exportAudio(ScoreLoader.loadAlphaTex(eighthsTex), _options => {}, null, true, 5000);

        // one chunk covers the requested time, here the whole 2000ms song
        expect(audio.chunks.length).toBe(1);
        expectContiguousChunks(audio, 3840, 2000);
    });
    it('export-with-presets-of-loaded-soundfont', async () => {
        const output = new InProcessSynthOutputFactory();
        const synth = SynthPlayerFactory.createPlayer(output, new Settings());
        synth.loadSoundFont(await TestPlatform.loadFile('test-data/audio/default.sf2'), false);

        const midi = new MidiFile();
        midi.format = MidiFileFormat.MultiTrack;
        midi.division = 960;
        const track = new MidiTrack();
        track.addEvent(new ProgramChangeEvent(0, 0, 0, 24));
        track.addEvent(new TempoChangeEvent(0, 500000));
        track.addEvent(new NoteOnEvent(0, 0, 0, 60, 100));
        track.addEvent(new NoteOffEvent(0, 960, 0, 60, 64));
        midi.tracks.push(track);

        const options = new AudioExportOptions();
        options.sampleRate = 44100;
        options.masterVolume = 1;
        const exporter = SynthPlayerFactory.createAudioExporter(output, synth);
        await exporter.initialize(options, midi, [], new Map<number, number>());

        const chunk = await exporter.render(250);
        exporter.destroy();
        synth.destroy();
        expect(chunk).toBeTruthy();
        let peak = 0;
        for (let i = 0; i < chunk!.samples.length; i++) {
            peak = Math.max(peak, Math.abs(chunk!.samples[i]));
        }
        expect(peak).toBeGreaterThan(0.025);
    });

    it('export-uses-only-the-program-and-balance-of-the-options', async () => {
        const score = ScoreLoader.loadAlphaTex(eighthsTex);
        const channel = score.tracks[0].playbackInfo.primaryChannel;
        const synth = SynthPlayerFactory.createPlayer(new InProcessSynthOutputFactory(), new Settings());
        synth.loadSoundFont(await TestPlatform.loadFile('test-data/audio/default.sf2'), false);
        synth.setChannelBalance(channel, 0);
        synth.setChannelProgram(channel, 40);

        const song = await exportAudio(score, _options => {}, synth, false);
        const reference = await exportAudio(score, _options => {});
        let differences = 0;
        for (let i = 0; i < reference.samples.length; i++) {
            if (song.samples[i] !== reference.samples[i]) {
                differences++;
            }
        }
        expect(differences).toBe(0);

        const right = await exportAudio(
            score,
            options => {
                options.trackBalance.set(channel, 16);
                options.trackProgram.set(channel, 40);
            },
            synth,
            false
        );
        synth.destroy();
        let leftEnergy = 0;
        let rightEnergy = 0;
        for (let i = 0; i < right.samples.length; i += 2) {
            leftEnergy += right.samples[i] * right.samples[i];
            rightEnergy += right.samples[i + 1] * right.samples[i + 1];
        }
        // the reverb is on both sides
        expect(leftEnergy).toBeLessThan(rightEnergy * 0.1);
        // the violin holds each eighth, the piano has faded by half
        expect(right.peak(200, 240) / right.peak(0, 100)).toBeGreaterThan(
            (reference.peak(200, 240) / reference.peak(0, 100)) * 1.2
        );
    });

    it('export-silent-with-metronome', async () => {
        const score = ScoreLoader.loadAlphaTex(eighthsTex);
        const halfVolume = (options: AudioExportOptions) => {
            for (const t of score.tracks) {
                options.trackVolume.set(t.index, 0.5);
            }
        };
        const full = await exportAudio(score, _options => {});
        const half = await exportAudio(score, halfVolume);
        const withMetronome = await exportAudio(score, options => {
            halfVolume(options);
            options.metronomeVolume = 1;
        });

        expectContiguousChunks(withMetronome, 3840, 2000);
        expect(half.rms() / full.rms()).toBeCloseTo(0.5, 2);

        // the metronome adds a click on every quarter, the first one accented
        expect(withMetronome.frames).toBe(half.frames);
        const difference = new Float32Array(withMetronome.samples.length);
        for (let i = 0; i < difference.length; i++) {
            difference[i] = withMetronome.samples[i] - half.samples[i];
        }
        const click = (startMillis: number, endMillis: number): number => {
            const start = Math.floor((startMillis * 44100) / 1000) * 2;
            const end = Math.floor((endMillis * 44100) / 1000) * 2;
            let max = 0;
            for (let i = start; i < end; i++) {
                max = Math.max(max, Math.abs(difference[i]));
            }
            return max;
        };
        const accent = click(0, 50);
        expect(accent).toBeGreaterThan(0.025);
        for (let beat = 1; beat < 4; beat++) {
            const onset = click(beat * 500, beat * 500 + 50);
            expect(onset, `beat ${beat}`).toBeGreaterThan(0.0125);
            expect(onset, `beat ${beat}`).toBeLessThan(accent);
        }
        for (let beat = 0; beat < 4; beat++) {
            expect(click(beat * 500 + 100, beat * 500 + 500), `after beat ${beat}`).toBeLessThan(0.005);
        }
    });

    it('export-sync-points', async () => {
        const data = await TestPlatform.loadFile('test-data/audio/syncpoints-testfile.gp');
        const score = ScoreLoader.loadScoreFromBytes(data, new Settings());

        // the sheet plays 48000ms, the backing track ends with the last sync point at 42005.44ms
        const sheet = await exportAudio(score, _options => {});
        const synced = await exportAudio(score, options => {
            options.useSyncPoints = true;
        });
        expectContiguousChunks(sheet, 61440, 48000);
        expectContiguousChunks(synced, 61440, 42005.44217687073);
        expect(synced.peak(0, 42000)).toBeGreaterThan(0.0125);
        expect(synced.rms()).toBeGreaterThan(sheet.rms() * 0.9);
    });

    it('export-without-sound-fonts-external-media', async () => {
        const score = ScoreLoader.loadAlphaTex(eighthsTex);
        const reference = await exportAudio(score, _options => {});

        // the player of an external media or backing track loads no sound fonts
        const outputs = new InProcessSynthOutputFactory();
        const externalPlayer = SynthPlayerFactory.createExternalPlayer(
            outputs,
            new ExternalMediaSynthOutput(),
            new Settings()
        );
        const exports = [
            await exportAudio(score, _options => {}, null, false),
            await exportAudio(score, _options => {}, externalPlayer, false)
        ];
        externalPlayer.destroy();

        // silence of the song length, reported like a regular export
        for (const audio of exports) {
            expect(audio.chunks.length).toBe(reference.chunks.length);
            for (let i = 0; i < audio.chunks.length; i++) {
                const chunk = audio.chunks[i];
                const expected = reference.chunks[i];
                expect(chunk.samples.length).toBe(expected.samples.length);
                expect(chunk.currentTime).toBe(expected.currentTime);
                expect(chunk.currentTick).toBe(expected.currentTick);
                expect(chunk.endTime).toBe(expected.endTime);
                expect(chunk.endTick).toBe(expected.endTick);
            }
            expectContiguousChunks(audio, 3840, 2000);
            expect(audio.peak(0, 3000)).toBe(0);
        }
    });

    it('export-default-volume-within-full-scale', async () => {
        // canon.gp5 has 9 tracks; its first minute holds its loudest passage, 1.93 times full scale without
        // the output gain
        const score = ScoreLoader.loadScoreFromBytes(
            await TestPlatform.loadFile('test-data/guitarpro5/canon.gp5'),
            new Settings()
        );
        const midi = new MidiFile();
        const generator = new MidiFileGenerator(score, new Settings(), new AlphaSynthMidiFileHandler(midi));
        generator.applyTranspositionPitches = false;
        generator.generate();

        const options = new AudioExportOptions();
        options.metronomeVolume = 0;
        options.sampleRate = 44100;
        options.soundFonts = [await TestPlatform.loadFile('../alphasynth/test-data/core/sonivox.sf2')];

        const exporter = SynthPlayerFactory.createAudioExporter(new InProcessSynthOutputFactory(), null);
        await exporter.initialize(options, midi, generator.syncPoints, generator.transpositionPitches);
        const chunk = await exporter.render(60000);
        exporter.destroy();

        let peak = 0;
        for (let i = 0; i < chunk!.samples.length; i++) {
            peak = Math.max(peak, Math.abs(chunk!.samples[i]));
        }
        expect(peak).toBeLessThanOrEqual(1);
        expect(peak).toBeGreaterThan(0.25);
    });
});

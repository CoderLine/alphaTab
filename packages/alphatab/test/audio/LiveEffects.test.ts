import { AudioExporterCore } from '@coderline/alphasynth/player/AudioExporterCore';
import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { AlphaSynthMidiFileHandler } from '@coderline/alphatab/midi/AlphaSynthMidiFileHandler';
import { MidiFile } from '@coderline/alphatab/midi/MidiFile';
import { MidiFileGenerator } from '@coderline/alphatab/midi/MidiFileGenerator';
import { Settings } from '@coderline/alphatab/Settings';
import { AudioExportOptions } from '@coderline/alphatab/synth/IAudioExporter';
import { SynthMidiConverter } from '@coderline/alphatab/synth/player/SynthMidiConverter';
import { SynthPlayerAudioExporter } from '@coderline/alphatab/synth/player/SynthPlayerAudioExporter';
import { SynthPlayerFactory } from '@coderline/alphatab/synth/player/SynthPlayerFactory';
import { InProcessStart, InProcessSynthOutputFactory } from 'test/audio/InProcessSynthOutput';
import { TestPlatform } from 'test/TestPlatform';
import { describe, expect, it } from 'vitest';

/**
 * Live playback renders with the effects of alphaTab's audio export: what the device plays of a
 * short bass line, and the one-shot of the same MIDI, equal its export with the export's default
 * effects sample by sample. At 48 kHz and 125 BPM every note starts on a multiple of the render
 * block in both renders.
 */
describe('LiveEffectsTests', () => {
    it('synthesized-playback-renders-the-export-effects', async () => {
        const midi = LiveEffectsAudio.song();
        const soundFont = await TestPlatform.loadFile('test-data/audio/default.sf2');
        const outputs = new InProcessSynthOutputFactory();
        outputs.sampleRate = LiveEffectsAudio.SampleRate;
        outputs.startMode = InProcessStart.OnConnect;
        const player = SynthPlayerFactory.createPlayer(outputs, new Settings());
        const output = outputs.last;
        output.sink.recordPlayed = true;
        player.loadSoundFont(soundFont, false);
        player.loadMidiFile(midi);
        output.runPending();
        player.play();
        output.runPending();
        output.play(3000, 128);

        const live: Float32Array = new Float32Array(output.sink.played.length);
        for (let i = 0; i < live.length; i++) {
            live[i] = output.sink.played[i];
        }
        LiveEffectsAudio.expectExportEffects(live, midi, soundFont, 'played');
        player.destroy();
    });

    it('one-shot-renders-the-export-effects', async () => {
        const midi = LiveEffectsAudio.song();
        const soundFont = await TestPlatform.loadFile('test-data/audio/default.sf2');
        const outputs = new InProcessSynthOutputFactory();
        outputs.sampleRate = LiveEffectsAudio.SampleRate;
        outputs.startMode = InProcessStart.OnConnect;
        const player = SynthPlayerFactory.createPlayer(outputs, new Settings());
        const output = outputs.last;
        player.loadSoundFont(soundFont, false);
        player.loadMidiFile(midi);
        output.runPending();
        player.playOneTimeMidiFile(midi);
        output.runPending();
        output.play(100, 128);

        expect(output.sink.oneShots.length).toBe(1);
        LiveEffectsAudio.expectExportEffects(output.sink.oneShots[0], midi, soundFont, 'one-shot');
        player.destroy();
    });
});

/**
 * The song and the export renders of {@link LiveEffectsTests}.
 * @internal
 */
class LiveEffectsAudio {
    public static readonly SampleRate: number = 48000;
    /** The frames compared: the two bars of notes and the start of the empty bar. */
    public static readonly Frames: number = 48000 * 2 + 24000;
    /** Float32 rounding, far below the reverb's share of the signal. */
    public static readonly Tolerance: number = 1e-4;

    /** Two bars of bass at 125 BPM and an empty bar. */
    public static song(): MidiFile {
        const score = ScoreLoader.loadAlphaTex('\\tempo 125 . \\instrument 33 :4 E2 E2 G2 E2 | A2 A2 C3 A2 | r.1');
        const midi = new MidiFile();
        const generator = new MidiFileGenerator(score, new Settings(), new AlphaSynthMidiFileHandler(midi));
        generator.applyTranspositionPitches = false;
        generator.generate();
        return midi;
    }

    /**
     * Expects `samples` to equal the export of `midi` with the export's default effects, and the
     * effects to be audible: the export without them differs.
     */
    public static expectExportEffects(
        samples: Float32Array,
        midi: MidiFile,
        soundFont: Uint8Array,
        label: string
    ): void {
        const wet = LiveEffectsAudio._export(midi, soundFont, true);
        const dry = LiveEffectsAudio._export(midi, soundFont, false);
        const n = LiveEffectsAudio.Frames * 2;
        expect(samples.length, `${label}: samples`).toBeGreaterThanOrEqual(n);
        let effects = 0;
        let maxDiff = 0;
        let firstDiff = -1;
        for (let i = 0; i < n; i++) {
            effects = Math.max(effects, Math.abs(wet[i] - dry[i]));
            const diff = Math.abs(samples[i] - wet[i]);
            maxDiff = Math.max(maxDiff, diff);
            if (diff > LiveEffectsAudio.Tolerance && firstDiff < 0) {
                firstDiff = i;
            }
        }
        expect(effects, `${label}: effects audible in the export`).toBeGreaterThan(0.0025);
        expect(firstDiff, `${label}: first sample off by ${maxDiff}`).toBe(-1);
    }

    /** Renders `midi` as alphaTab's audio export does, with its default effects or with the effects off. */
    private static _export(midi: MidiFile, soundFont: Uint8Array, effects: boolean): Float32Array {
        const options = new AudioExportOptions();
        options.sampleRate = LiveEffectsAudio.SampleRate;
        options.masterVolume = 1;
        options.metronomeVolume = 0;
        options.soundFonts = [soundFont];
        const converted = SynthMidiConverter.fromMidiFile(midi);
        const synthOptions = SynthPlayerAudioExporter.buildOptions(options, converted, [], new Map<number, number>());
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
        const samples = new Float32Array(LiveEffectsAudio.Frames * 2);
        let offset = 0;
        for (let i = 0; i < 100 && offset < samples.length; i++) {
            const chunk = core.render(24000);
            if (!chunk) {
                break;
            }
            const count = Math.min(chunk.samples.length, samples.length - offset);
            for (let j = 0; j < count; j++) {
                samples[offset + j] = chunk.samples[j];
            }
            offset += count;
        }
        core.destroy();
        return samples;
    }
}

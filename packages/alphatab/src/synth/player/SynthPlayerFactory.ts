import { SynthPlayer } from '@coderline/alphasynth/player/SynthPlayer';
import type { IEventEmitter } from '@coderline/alphatab/EventEmitter';
import type { Settings } from '@coderline/alphatab/Settings';
import { SynthPlayerAdapter, type ISynthPlayerOutput } from '@coderline/alphatab/synth/player/SynthPlayerAdapter';
import { SynthPlayerAudioExporter } from '@coderline/alphatab/synth/player/SynthPlayerAudioExporter';
import type { IBackingTrackSynthOutput } from '@coderline/alphatab/synth/IBackingTrackSynthOutput';
import type { IAlphaSynth } from '@coderline/alphatab/synth/IAlphaSynth';
import type { IAudioExporterWorker } from '@coderline/alphatab/synth/IAudioExporter';

/**
 * Creates the alphasynth outputs of a platform: the synthesis thread host plus,
 * for synthesized playback, the audio device it plays on.
 * @internal
 */
export interface ISynthPlayerOutputFactory {
    /**
     * An output playing the synthesized audio on the platform's audio device.
     */
    createAudioOutput(settings: Settings): ISynthPlayerOutput;

    /**
     * An output whose rendered audio is played by nobody: external-clock playback
     * (backing track, external media) and audio exports need the synthesis
     * thread's sequencer but no audio device.
     */
    createSilentOutput(sampleRate: number): ISynthPlayerOutput;
}

/**
 * Builds the players and audio exporters of the UI facades on alphasynth. The
 * platform contributes the outputs through an {@link ISynthPlayerOutputFactory};
 * loading the default sound font stays with the facade.
 * @internal
 */
export class SynthPlayerFactory {
    /**
     * The sample rate of the silent outputs created for audio exports; the export
     * renders at the sample rate of its options.
     */
    public static readonly ExportWorkerSampleRate: number = 44100;

    /**
     * A player rendering synthesized audio on the platform's audio device.
     */
    public static createPlayer(outputs: ISynthPlayerOutputFactory, settings: Settings): SynthPlayerAdapter {
        return new SynthPlayerAdapter(
            outputs.createAudioOutput(settings),
            null,
            settings.player.bufferTimeInMilliseconds
        );
    }

    /**
     * A player following the clock of `output` (backing track or external media).
     * @param mediaEnded Fired by the platform when the media of `output` played to its end;
     * the player then stops (see {@link SynthPlayerAdapter.onExternalMediaEnded}).
     */
    public static createExternalPlayer(
        outputs: ISynthPlayerOutputFactory,
        output: IBackingTrackSynthOutput,
        settings: Settings,
        mediaEnded: IEventEmitter | null = null
    ): SynthPlayerAdapter {
        const player = new SynthPlayerAdapter(
            outputs.createSilentOutput(output.sampleRate),
            output,
            settings.player.bufferTimeInMilliseconds
        );
        if (mediaEnded) {
            mediaEnded.on(() => {
                player.onExternalMediaEnded();
            });
        }
        return player;
    }

    /**
     * An audio exporter rendering on the synthesis thread of `synth` when it is an
     * alphasynth player (its loaded sound fonts serve exports without own ones),
     * otherwise on a synthesis thread created for and released with the exporter.
     */
    public static createAudioExporter(
        outputs: ISynthPlayerOutputFactory,
        synth: IAlphaSynth | null
    ): IAudioExporterWorker {
        if (synth instanceof SynthPlayerAdapter) {
            return new SynthPlayerAudioExporter(synth.player, null);
        }
        const output = outputs.createSilentOutput(SynthPlayerFactory.ExportWorkerSampleRate);
        const player = new SynthPlayer();
        player.setBankSelectMode(SynthPlayerAdapter.BankSelect);
        player.connect(output);
        return new SynthPlayerAudioExporter(player, output);
    }
}

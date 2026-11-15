import type { ITickingClock } from '@coderline/alphasynth/player/ITickingClock';
import { SynthPlayer } from '@coderline/alphasynth/player/SynthPlayer';
import { TimelineClockSource } from '@coderline/alphasynth/player/TimelineClockSource';
import { TimelinePlayerOutput } from '@coderline/alphasynth/player/TimelinePlayerOutput';
import type { IEventEmitter } from '@coderline/alphatab/EventEmitter';
import { PlayerMode } from '@coderline/alphatab/PlayerSettings';
import type { Settings } from '@coderline/alphatab/Settings';
import type { IAlphaSynth } from '@coderline/alphatab/synth/IAlphaSynth';
import type { IAudioExporterWorker } from '@coderline/alphatab/synth/IAudioExporter';
import type { IBackingTrackSynthOutput } from '@coderline/alphatab/synth/IBackingTrackSynthOutput';
import { type ISynthPlayerOutput, SynthPlayerAdapter } from '@coderline/alphatab/synth/player/SynthPlayerAdapter';
import { SynthPlayerAudioExporter } from '@coderline/alphatab/synth/player/SynthPlayerAudioExporter';

/**
 * The platform clock of a player: its time and a periodic tick on the thread that created it, as
 * alphasynth's {@link ITickingClock}.
 * @internal
 */
export interface IPlayerClock extends ITickingClock {}

/**
 * Creates the alphasynth outputs of a platform: the synthesis thread host plus,
 * for synthesized playback, the audio device it plays on, and the clock of each
 * player.
 * @internal
 */
export interface ISynthPlayerOutputFactory {
    /**
     * An output playing the synthesized audio on the platform's audio device.
     */
    createAudioOutput(settings: Settings): ISynthPlayerOutput;

    /**
     * An output whose rendered audio is played by nobody: audio exports render on
     * the synthesis thread but need no audio device.
     */
    createSilentOutput(sampleRate: number): ISynthPlayerOutput;

    /**
     * A clock for one player, ticking on the calling thread: it moves a player following a media
     * between media updates, and a synthesized player while no sound font is loaded.
     */
    createClock(): IPlayerClock;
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
     * A player rendering synthesized audio on the platform's audio device. Its position lives in
     * the calling thread ({@link TimelinePlayerOutput}) and follows the frames the device played,
     * and the platform clock while no sound font is loaded: state changes and seeks are reported
     * before the call causing them returns.
     */
    public static createPlayer(outputs: ISynthPlayerOutputFactory, settings: Settings): SynthPlayerAdapter {
        const renderer = outputs.createAudioOutput(settings);
        const host = new TimelinePlayerOutput(
            TimelineClockSource.Renderer,
            renderer.sampleRate,
            outputs.createClock(),
            () => renderer,
            true
        );
        return new SynthPlayerAdapter(host, null, settings.player.bufferTimeInMilliseconds);
    }

    /**
     * Whether `settings` select a player that plays the synthesized song together with a
     * backing track or external media (`EnabledBackingTrackWithSynthesizer`,
     * `EnabledExternalMediaWithSynthesizer`). The facades load their default sound font for
     * these players.
     */
    public static rendersSongWithMedia(settings: Settings): boolean {
        const mode = settings.player.playerMode;
        return (
            mode === PlayerMode.EnabledBackingTrackWithSynthesizer ||
            mode === PlayerMode.EnabledExternalMediaWithSynthesizer
        );
    }

    /**
     * A player following the time of `output` (backing track or external media). Its
     * position lives in the calling thread ({@link TimelinePlayerOutput}): a media
     * time update has moved the player's position when it returns, and between updates
     * the position follows the media on a tick of the platform's clock. New subscribers
     * of its state, position and range events get the current value at once.
     *
     * The platform's audio output is created only when something is to be heard: for the
     * one-time playback (`playBeat`, `playNote`) on its first use, and, when
     * {@link rendersSongWithMedia}, for the song once a sound font is loaded.
     * @param mediaEnded Fired by the platform when the media of `output` played to its end;
     * the song then finishes or the player stops (see {@link SynthPlayerAdapter.onExternalMediaEnded}).
     */
    public static createExternalPlayer(
        outputs: ISynthPlayerOutputFactory,
        output: IBackingTrackSynthOutput,
        settings: Settings,
        mediaEnded: IEventEmitter | null = null
    ): SynthPlayerAdapter {
        const host = new TimelinePlayerOutput(
            TimelineClockSource.Media,
            output.sampleRate,
            outputs.createClock(),
            () => outputs.createAudioOutput(settings),
            SynthPlayerFactory.rendersSongWithMedia(settings)
        );
        const player = new SynthPlayerAdapter(host, output, settings.player.bufferTimeInMilliseconds, true);
        if (mediaEnded) {
            mediaEnded.on(() => {
                player.onExternalMediaEnded();
            });
        }
        return player;
    }

    /**
     * An audio exporter rendering on the synthesis thread of `synth` when it is an
     * alphasynth player of synthesized playback (its loaded sound fonts serve exports
     * without own ones), otherwise on a synthesis thread created for and released with
     * the exporter: a player following a media renders nothing.
     */
    public static createAudioExporter(
        outputs: ISynthPlayerOutputFactory,
        synth: IAlphaSynth | null
    ): IAudioExporterWorker {
        if (synth instanceof SynthPlayerAdapter && !synth.followsMedia) {
            return new SynthPlayerAudioExporter(synth.player, null);
        }
        const output = outputs.createSilentOutput(SynthPlayerFactory.ExportWorkerSampleRate);
        const player = new SynthPlayer();
        player.setBankSelectMode(SynthPlayerAdapter.BankSelect);
        player.connect(output);
        return new SynthPlayerAudioExporter(player, output);
    }
}

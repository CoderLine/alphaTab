import type { ITickingClock } from '@coderline/alphasynth/player/ITickingClock';
import { TimelinePlayerOutput } from '@coderline/alphasynth/player/TimelinePlayerOutput';
import { AlphaTabError, AlphaTabErrorType } from '@coderline/alphatab/AlphaTabError';
import type { IEventEmitter } from '@coderline/alphatab/EventEmitter';
import { PlayerMode } from '@coderline/alphatab/PlayerSettings';
import type { Settings } from '@coderline/alphatab/Settings';
import { ExternalMediaSynthOutput } from '@coderline/alphatab/synth/ExternalMediaSynthOutput';
import type { IAlphaSynth } from '@coderline/alphatab/synth/IAlphaSynth';
import type { IAudioExporterWorker } from '@coderline/alphatab/synth/IAudioExporter';
import type { IBackingTrackSynthOutput } from '@coderline/alphatab/synth/IBackingTrackSynthOutput';
import type { ISynthOutput } from '@coderline/alphatab/synth/ISynthOutput';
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
     * What `IAlphaSynth.output` returns for a player on `host` without media.
     */
    createOutputView(host: TimelinePlayerOutput): ISynthOutput;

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
     * A player rendering synthesized audio on the platform's audio device. Its position lives in
     * the calling thread ({@link TimelinePlayerOutput}) and follows the frames the device played,
     * and the platform clock while no sound font is loaded: state changes and seeks are reported
     * before the call causing them returns.
     */
    public static createPlayer(outputs: ISynthPlayerOutputFactory, settings: Settings): SynthPlayerAdapter {
        // the host needs the sample rate of its first renderer; a synthesizer enabled again gets a new one
        const initial = outputs.createAudioOutput(settings);
        let unused: ISynthPlayerOutput | null = initial;
        const host = new TimelinePlayerOutput(
            false,
            initial.sampleRate,
            outputs.createClock(),
            () => {
                const renderer = unused ?? outputs.createAudioOutput(settings);
                unused = null;
                return renderer;
            },
            true
        );
        return new SynthPlayerAdapter(host, null, settings.player.bufferTimeInMilliseconds, false, outputs);
    }

    /**
     * The synthesizer switch of the preset `mode`: enabled for `EnabledSynthesizer`,
     * `EnabledBackingTrackWithSynthesizer` and `EnabledExternalMediaWithSynthesizer`.
     */
    public static isSynthesizerEnabledByMode(mode: PlayerMode): boolean {
        return (
            mode === PlayerMode.EnabledSynthesizer ||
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
     * one-time playback (`playBeat`, `playNote`) on its first use, and, while the synthesizer is
     * enabled (initially by the mode of `settings`, {@link isSynthesizerEnabledByMode}), for the
     * song once a sound font is loaded.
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
            true,
            output.sampleRate,
            outputs.createClock(),
            () => outputs.createAudioOutput(settings),
            SynthPlayerFactory.isSynthesizerEnabledByMode(settings.player.playerMode)
        );
        const player = new SynthPlayerAdapter(host, output, settings.player.bufferTimeInMilliseconds, true, outputs);
        if (mediaEnded) {
            mediaEnded.on(() => {
                player.onExternalMediaEnded();
            });
        }
        return player;
    }

    /**
     * An audio exporter rendering on the synthesis thread of `synth` when it is an
     * alphasynth player without media (its loaded sound fonts serve exports without own
     * ones), otherwise on a synthesis thread created for and released with the exporter.
     * The exporter of the UI facades (`IUiFacade.createWorkerAudioExporter`).
     */
    public static createAudioExporter(
        outputs: ISynthPlayerOutputFactory,
        synth: IAlphaSynth | null
    ): IAudioExporterWorker {
        if (synth instanceof SynthPlayerAdapter && !synth.hasMedia) {
            return new SynthPlayerAudioExporter(synth.player, null);
        }
        return SynthPlayerAudioExporter.createSilent(outputs);
    }

    /**
     * The player of `settings.player.playerMode` (`AlphaSynth.createWithPlatformOutput`): a synthesizer
     * player ({@link createPlayer}) for `EnabledSynthesizer` and `EnabledAutomatic`, the player of
     * `createBackingTrackPlayer` for the backing-track modes and an external-media player
     * ({@link createExternalPlayer}) for the external-media modes.
     * @param outputs Creates the platform's outputs; called only for an enabled mode.
     * @param createBackingTrackPlayer Creates the player of the platform's backing-track output; it returns
     * `null` where the platform has none.
     * @throws AlphaTabError for `PlayerMode.Disabled` and for the backing-track modes without a
     * backing-track player.
     */
    public static createForPlayerMode(
        outputs: () => ISynthPlayerOutputFactory,
        settings: Settings,
        createBackingTrackPlayer: (outputs: ISynthPlayerOutputFactory, settings: Settings) => IAlphaSynth | null
    ): IAlphaSynth {
        switch (settings.player.playerMode) {
            case PlayerMode.EnabledSynthesizer:
            case PlayerMode.EnabledAutomatic:
                return SynthPlayerFactory.createPlayer(outputs(), settings);
            case PlayerMode.EnabledBackingTrack:
            case PlayerMode.EnabledBackingTrackWithSynthesizer: {
                const player = createBackingTrackPlayer(outputs(), settings);
                if (player === null) {
                    throw new AlphaTabError(
                        AlphaTabErrorType.General,
                        'This platform has no backing-track output: use PlayerMode.EnabledExternalMedia with an IExternalMediaHandler'
                    );
                }
                return player;
            }
            case PlayerMode.EnabledExternalMedia:
            case PlayerMode.EnabledExternalMediaWithSynthesizer:
                return SynthPlayerFactory.createExternalPlayer(outputs(), new ExternalMediaSynthOutput(), settings);
            default:
                throw new AlphaTabError(
                    AlphaTabErrorType.General,
                    'PlayerMode.Disabled has no player: set settings.player.playerMode to an enabled mode'
                );
        }
    }
}

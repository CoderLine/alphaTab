import type { IEventEmitter, IEventEmitterOfT } from '@coderline/alphatab/EventEmitter';

/**
 * Represents a output device on which the synth can send the audio to.
 * @public
 */
export interface ISynthOutputDevice {
    /**
     * The ID to uniquely identify the device.
     */
    readonly deviceId: string;

    /**
     * A string describing the device.
     */
    readonly label: string;

    /**
     * Gets a value indicating whether the device is the default output device.
     */
    readonly isDefault: boolean;
}

/**
 * This is the base interface for output devices which can
 * request and playback audio samples.
 * @remarks
 * For synthesized playback the synthesizer renders and plays the audio through its own audio output:
 * `IAlphaSynth.output` of a synthesizer forwards only {@link sampleRate}, {@link activate}, {@link destroy}
 * and the output device selection to it. Its {@link ready} fires right away, and its {@link samplesPlayed} fires
 * while the device plays the song. In the browser it is an `IWebAudioSynthOutput`, which gives access to the
 * audio context and to the node the sound goes to. For backing tracks and external
 * media (`IBackingTrackSynthOutput`) the player drives the output through {@link ISynthOutput.open}, {@link play},
 * {@link pause}, {@link destroy} and the output device selection, plus the members of `IBackingTrackSynthOutput`.
 *
 * The push members {@link addSamples}, {@link resetSamples}, {@link sampleRequest} and {@link samplesPlayed}
 * do not carry the audio of alphaTab's players: they never call the methods and do not listen to the events.
 * Custom outputs can implement the methods empty and never fire the events. Only an `AlphaSynth` created with
 * its constructor plays through them.
 * @public
 */
export interface ISynthOutput {
    /**
     * Gets the sample rate required by the output.
     */
    readonly sampleRate: number;

    /**
     * Called when the output should be opened.
     */
    open(bufferTimeInMilliseconds: number): void;

    /**
     * Called when the output should start the playback.
     */
    play(): void;

    /**
     * Requests the output to destroy itself.
     */
    destroy(): void;

    /**
     * Called when the output should stop the playback.
     */
    pause(): void;

    /**
     * Called when samples have been synthesized and should be added to the playback buffer.
     * alphaTab's players never call this method, only an `AlphaSynth` created with its constructor does.
     * @param samples
     */
    addSamples(samples: Float32Array): void;

    /**
     * Called when the samples in the output buffer should be reset. This is needed for instance when seeking to another position.
     * alphaTab's players never call this method, only an `AlphaSynth` created with its constructor does.
     */
    resetSamples(): void;

    /**
     * Activates the output component.
     */
    activate(): void;

    /**
     * Fired when the output has been successfully opened and is ready to play samples.
     */
    readonly ready: IEventEmitter;

    /**
     * Fired when the device has played audio, with the number of samples per channel played since the last event.
     * The output of a synthesizer fires it about every 50 milliseconds while the song or its count-in plays;
     * playback without a loaded SoundFont and one-time playback do not fire it. For the playback position use
     * `IAlphaSynth.positionChanged`, which follows the audio the user hears.
     * alphaTab's players do not listen to the event of a custom output, only an `AlphaSynth` created with its
     * constructor does.
     */
    readonly samplesPlayed: IEventEmitterOfT<number>;

    /**
     * Fired when the output needs more samples to be played. alphaTab's players do not listen to this event, only an `AlphaSynth` created with its constructor does.
     */
    readonly sampleRequest: IEventEmitter;

    /**
     * Loads and lists the available output devices. Will request permissions if needed.
     * @async
     */
    enumerateOutputDevices(): Promise<ISynthOutputDevice[]>;

    /**
     * Changes the output device which should be used for playing the audio.
     * @async
     * @param device The output device to use, or null to switch to the default device.
     */
    setOutputDevice(device: ISynthOutputDevice | null): Promise<void>;

    /**
     * The currently configured output device if changed via {@link setOutputDevice}.
     * @async
     * @returns The custom configured output device which was set via {@link setOutputDevice} or `null`
     * if the default outputDevice is used.
     * The output device might change dynamically if devices are connected/disconnected (e.g. bluetooth headset).
     */
    getOutputDevice(): Promise<ISynthOutputDevice | null>;
}

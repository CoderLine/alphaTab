import {
    EventEmitter,
    EventEmitterOfT,
    type IEventEmitter,
    type IEventEmitterOfT
} from '@coderline/alphatab/EventEmitter';
import type { BackingTrack } from '@coderline/alphatab/model/BackingTrack';
import type { IBackingTrackSynthOutput } from '@coderline/alphatab/synth/IBackingTrackSynthOutput';
import type { ISynthOutputDevice } from '@coderline/alphatab/synth/ISynthOutput';

/**
 * A custom handler for integrating alphaTab with an external media source.
 * @public
 */
export interface IExternalMediaHandler {
    /**
     * The total duration of the backing track in milliseconds.
     */
    readonly backingTrackDuration: number;
    /**
     * The playback rate at which the output should playback.
     */
    playbackRate: number;
    /**
     * The volume at which the output should play (0-1)
     */
    masterVolume: number;
    /**
     * Instructs the output to seek to the given time position.
     * @param time The absolute time in milliseconds of the media (media time): the song position mapped
     * through the sync points, not the song's own time, and not scaled by the {@link playbackRate}.
     */
    seekTo(time: number): void;

    /**
     * Instructs the external media to start the playback.
     */
    play(): void;
    /**
     * Instructs the external media to pause the playback.
     */
    pause(): void;
}

/**
 * A output handling the playback via an external media.
 * @remarks
 * In the external media modes, {@link IAlphaSynth.output} of the API object's player is this output. JavaScript
 * needs no cast; other languages cast it, in TypeScript
 * `api.player!.output as alphaTab.synth.IExternalMediaSynthOutput`.
 *
 * The output exists once the API object is constructed or `updateSettings()` returned with such a mode, so the
 * {@link handler} can be set right after. It belongs to one player: after a change to another kind of media, read
 * the output again and set the handler again. A change between the two external media modes keeps it.
 * @public
 */
export interface IExternalMediaSynthOutput extends IBackingTrackSynthOutput {
    /**
     * The handler to which the media control will be delegated.
     */
    handler: IExternalMediaHandler | undefined;
    /**
     * Updates the playback position from the external media source. When it returns, the player's tick
     * and time position are current.
     * @param currentTime The current time in the external media in milliseconds (media time), not scaled by the
     * playback rate: the sync points map it to the song tick; a jump away from the expected time is reported as
     * a seek.
     */
    updatePosition(currentTime: number): void;
}

/**
 * The {@link IExternalMediaSynthOutput} of the external media player mode: forwards the
 * playback control to the attached {@link IExternalMediaHandler} and reports the media time it is
 * given. Seeks, the playback rate and the volume set before a handler is attached are applied when
 * it is attached.
 * @internal
 */
export class ExternalMediaSynthOutput implements IExternalMediaSynthOutput {
    // fake rate
    public readonly sampleRate: number = 44100;

    private _seekPosition: number = 0;

    private _handler?: IExternalMediaHandler;
    private _playbackRate: number = 1;
    private _isPlaybackRateSet: boolean = false;
    private _masterVolume: number = 1;
    private _isMasterVolumeSet: boolean = false;

    public get handler(): IExternalMediaHandler | undefined {
        return this._handler;
    }

    public set handler(value: IExternalMediaHandler | undefined) {
        if (value) {
            if (this._seekPosition !== 0) {
                value.seekTo(this._seekPosition);
                this._seekPosition = 0;
            }
            if (this._isPlaybackRateSet) {
                value.playbackRate = this._playbackRate;
            }
            if (this._isMasterVolumeSet) {
                value.masterVolume = this._masterVolume;
            }
        }

        this._handler = value;
        (this.handlerChanged as EventEmitter).trigger();
    }

    /**
     * Fired after {@link handler} was set, so the player knows whether a media is present.
     * @internal
     */
    public readonly handlerChanged: IEventEmitter = new EventEmitter();

    public get backingTrackDuration() {
        return this.handler?.backingTrackDuration ?? 0;
    }

    public get playbackRate(): number {
        return this.handler?.playbackRate ?? this._playbackRate;
    }

    public set playbackRate(value: number) {
        this._playbackRate = value;
        this._isPlaybackRateSet = true;
        const handler = this.handler;
        if (handler) {
            handler.playbackRate = value;
        }
    }

    public get masterVolume(): number {
        return this.handler?.masterVolume ?? this._masterVolume;
    }

    public set masterVolume(value: number) {
        this._masterVolume = value;
        this._isMasterVolumeSet = true;
        const handler = this.handler;
        if (handler) {
            handler.masterVolume = value;
        }
    }

    public seekTo(time: number): void {
        const handler = this.handler;
        if (handler) {
            handler.seekTo(time);
        } else {
            this._seekPosition = time;
        }
    }

    public loadBackingTrack(_backingTrack: BackingTrack) {}

    public open(_bufferTimeInMilliseconds: number): void {
        (this.ready as EventEmitter).trigger();
    }

    public updatePosition(currentTime: number) {
        (this.timeUpdate as EventEmitterOfT<number>).trigger(currentTime);
    }

    public play(): void {
        this.handler?.play();
    }
    public destroy(): void {}

    public pause(): void {
        this.handler?.pause();
    }

    public addSamples(_samples: Float32Array): void {}
    public resetSamples(): void {}
    public activate(): void {}

    public readonly ready: IEventEmitter = new EventEmitter();
    public readonly samplesPlayed: IEventEmitterOfT<number> = new EventEmitterOfT<number>();
    public readonly timeUpdate: IEventEmitterOfT<number> = new EventEmitterOfT<number>();
    public readonly sampleRequest: IEventEmitter = new EventEmitter();

    public async enumerateOutputDevices(): Promise<ISynthOutputDevice[]> {
        const empty: ISynthOutputDevice[] = [];
        return empty;
    }
    public async setOutputDevice(_device: ISynthOutputDevice | null): Promise<void> {}

    public async getOutputDevice(): Promise<ISynthOutputDevice | null> {
        return null;
    }
}

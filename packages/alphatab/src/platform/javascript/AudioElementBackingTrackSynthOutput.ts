import {
    EventEmitter,
    EventEmitterOfT,
    type IEventEmitter,
    type IEventEmitterOfT
} from '@coderline/alphatab/EventEmitter';
import { Logger } from '@coderline/alphatab/Logger';
import type { BackingTrack } from '@coderline/alphatab/model/BackingTrack';
import { WebAudioHelper } from '@coderline/alphatab/platform/javascript/WebAudioHelper';
import type { Settings } from '@coderline/alphatab/Settings';
import type { IAlphaSynth } from '@coderline/alphatab/synth/IAlphaSynth';
import type { IBackingTrackSynthOutput } from '@coderline/alphatab/synth/IBackingTrackSynthOutput';
import type { ISynthOutputDevice } from '@coderline/alphatab/synth/ISynthOutput';
import {
    type ISynthPlayerOutputFactory,
    SynthPlayerFactory
} from '@coderline/alphatab/synth/player/SynthPlayerFactory';

/**
 * A {@link IBackingTrackSynthOutput} which uses a HTMLAudioElement as playback mechanism.
 * Allows the access to the element for further custom usage.
 * @target web
 * @public
 */
export interface IAudioElementBackingTrackSynthOutput extends IBackingTrackSynthOutput {
    /**
     * The audio element used for playing the backing track.
     * @remarks
     * Direct interaction with the element might not result in correct alphaTab behavior.
     */
    readonly audioElement: HTMLAudioElement;
}

/**
 * @target web
 * @internal
 */
export class AudioElementBackingTrackSynthOutput implements IAudioElementBackingTrackSynthOutput {
    /**
     * Creates a backing track player which plays through a new audio element output.
     * The player falls back to paused when the browser refuses to start the audio,
     * and the end of the audio ends the song or stops the player
     * (see `SynthPlayerAdapter.onExternalMediaEnded`).
     */
    public static createPlayer(outputs: ISynthPlayerOutputFactory, settings: Settings): IAlphaSynth {
        const output = new AudioElementBackingTrackSynthOutput();
        const player = SynthPlayerFactory.createExternalPlayer(outputs, output, settings, output.ended);
        output.playRejected.on(() => player.pause());
        return player;
    }

    // fake rate
    public readonly sampleRate: number = 44100;

    public audioElement!: HTMLAudioElement;
    private _updateInterval: number = 0;

    public get backingTrackDuration(): number {
        const duration = this.audioElement.duration ?? 0;
        return Number.isFinite(duration) ? duration * 1000 : 0;
    }

    public get playbackRate(): number {
        return this.audioElement.playbackRate;
    }

    public set playbackRate(value: number) {
        this.audioElement.playbackRate = value;
    }

    public get masterVolume(): number {
        return this.audioElement.volume;
    }

    public set masterVolume(value: number) {
        // audio elements throw for volumes above 1
        this.audioElement.volume = Math.min(value, 1);
    }

    public seekTo(time: number): void {
        this.audioElement.currentTime = time / 1000;
    }

    public loadBackingTrack(backingTrack: BackingTrack) {
        if (this.audioElement?.src) {
            URL.revokeObjectURL(this.audioElement.src);
        }

        const blob = new Blob([backingTrack.rawAudioFile! as Uint8Array<ArrayBuffer>]);
        // https://html.spec.whatwg.org/multipage/media.html#loading-the-media-resource
        // Step 8. resets the playbackRate, we need to remember and restore it.
        const playbackRate = this.audioElement.playbackRate;
        this.audioElement.src = URL.createObjectURL(blob);
        this.audioElement.playbackRate = playbackRate;
    }

    public open(_bufferTimeInMilliseconds: number): void {
        const audioElement = document.createElement('audio');
        audioElement.style.display = 'none';
        document.body.appendChild(audioElement);
        audioElement.addEventListener('seeked', () => {
            this._updatePosition();
        });
        audioElement.addEventListener('timeupdate', () => {
            this._updatePosition();
        });
        audioElement.addEventListener('ended', () => {
            // a seek from the last time update (a loop restart) keeps the element playing
            if (audioElement.paused || audioElement.ended) {
                (this.ended as EventEmitter).trigger();
            }
        });
        this.audioElement = audioElement;
        (this.ready as EventEmitter).trigger();
    }

    private _updatePosition() {
        const timePos = this.audioElement.currentTime * 1000;
        (this.timeUpdate as EventEmitterOfT<number>).trigger(timePos);
    }

    public play(): void {
        this.audioElement.play().catch((e: unknown) => {
            // a pause() or source change before playback started interrupts the pending play request
            if ((e as DOMException)?.name === 'AbortError') {
                return;
            }
            Logger.warning('BackingTrack', 'Starting audio playback failed', e);
            (this.playRejected as EventEmitter).trigger();
        });
        this._updateInterval = window.setInterval(() => {
            this._updatePosition();
        }, 50);
    }
    public destroy(): void {
        const audioElement = this.audioElement;
        if (audioElement) {
            document.body.removeChild(audioElement);
        }
    }

    public pause(): void {
        this.audioElement.pause();
        window.clearInterval(this._updateInterval);
    }

    public addSamples(_samples: Float32Array): void {
        // nobody will call this
    }
    public resetSamples(): void {
        // nobody will call this
    }
    public activate(): void {
        // nobody will call this
    }

    /**
     * Fired when the browser refuses to start the audio playback, e.g. because of autoplay rules.
     * Not fired when the play request is interrupted by a pause or source change.
     */
    public readonly playRejected: IEventEmitter = new EventEmitter();

    /**
     * Fired when the audio element played the backing track to its end.
     */
    public readonly ended: IEventEmitter = new EventEmitter();

    public readonly ready: IEventEmitter = new EventEmitter();
    public readonly samplesPlayed: IEventEmitterOfT<number> = new EventEmitterOfT<number>();
    public readonly timeUpdate: IEventEmitterOfT<number> = new EventEmitterOfT<number>();
    public readonly sampleRequest: IEventEmitter = new EventEmitter();

    public async enumerateOutputDevices(): Promise<ISynthOutputDevice[]> {
        return WebAudioHelper.enumerateOutputDevices();
    }
    public async setOutputDevice(device: ISynthOutputDevice | null): Promise<void> {
        if (!(await WebAudioHelper.checkSinkIdSupport())) {
            return;
        }

        // https://developer.mozilla.org/en-US/docs/Web/API/AudioContext/setSinkId
        if (!device) {
            await this.audioElement.setSinkId('');
        } else {
            await this.audioElement.setSinkId(device.deviceId);
        }
    }

    public async getOutputDevice(): Promise<ISynthOutputDevice | null> {
        if (!(await WebAudioHelper.checkSinkIdSupport())) {
            return null;
        }

        // https://developer.mozilla.org/en-US/docs/Web/API/AudioContext/sinkId
        const sinkId = this.audioElement.sinkId;

        if (typeof sinkId !== 'string' || sinkId === '' || sinkId === 'default') {
            return null;
        }

        // fast path -> cached devices list
        let device = WebAudioHelper.findKnownDevice(sinkId);
        if (device) {
            return device;
        }

        // slow path -> enumerate devices
        const allDevices = await this.enumerateOutputDevices();
        device = allDevices.find(d => d.deviceId === sinkId);
        if (device) {
            return device;
        }

        Logger.warning('WebAudio', 'Could not find output device in device list', sinkId, allDevices);
        return null;
    }
}

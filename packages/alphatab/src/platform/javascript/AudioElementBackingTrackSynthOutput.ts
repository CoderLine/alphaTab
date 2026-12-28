import { AlphaTabError, AlphaTabErrorType } from '@coderline/alphatab/AlphaTabError';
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
     *
     * On iPhones the `currentTime` of the element is 0 until the first playback, and setting it before
     * blocks the playback. Use `api.timePosition` to read and set the position.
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
     * @param onError Receives an {@link AlphaTabErrorType.BackingTrack} error once per audio file the
     * browser cannot play.
     */
    public static createPlayer(
        outputs: ISynthPlayerOutputFactory,
        settings: Settings,
        onError: (error: AlphaTabError) => void
    ): IAlphaSynth {
        const output = new AudioElementBackingTrackSynthOutput(onError);
        const player = SynthPlayerFactory.createExternalPlayer(outputs, output, settings, output.ended);
        output.playRejected.on(() => player.pause());
        output.failed.on(() => player.onMediaFailed());
        return player;
    }

    private readonly _onError: (error: AlphaTabError) => void;

    public constructor(onError: (error: AlphaTabError) => void) {
        this._onError = onError;
    }

    // fake rate
    public readonly sampleRate: number = 44100;

    public audioElement!: HTMLAudioElement;
    private _updateInterval: number = 0;
    private readonly _listeners: AbortController = new AbortController();
    private _file?: Uint8Array;
    private _reportedFile?: Uint8Array;
    /**
     * The time in seconds the audio starts at, until the audio element has it. iPhones load sound data
     * only on a press of play; a time set on the element before that, even without a source, blocks the
     * playback.
     */
    private _startTime: number | null = 0;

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
        if (this._startTime !== null) {
            this._startTime = time / 1000;
        } else {
            this.audioElement.currentTime = time / 1000;
        }
    }

    private _applyStartTime(): void {
        if (this._startTime !== null && this.audioElement.src) {
            this.audioElement.currentTime = this._startTime;
            this._startTime = null;
        }
    }

    public loadBackingTrack(backingTrack: BackingTrack) {
        if (this.audioElement?.src) {
            URL.revokeObjectURL(this.audioElement.src);
        }

        const file = backingTrack.rawAudioFile ?? new Uint8Array(0);
        this._file = backingTrack.rawAudioFile;
        const blob = new Blob([file as Uint8Array<ArrayBuffer>], {
            type: AudioElementBackingTrackSynthOutput._mimeType(file)
        });
        this._load(0, () => {
            this.audioElement.src = URL.createObjectURL(blob);
        });
    }

    private _load(startTime: number, load: () => void): void {
        // https://html.spec.whatwg.org/multipage/media.html#loading-the-media-resource
        // Step 8. resets the playbackRate, we need to remember and restore it.
        const playbackRate = this.audioElement.playbackRate;
        load();
        this.audioElement.playbackRate = playbackRate;
        this._startTime = startTime;
    }

    /**
     * The media type of an audio file, empty when unknown. Safari 17 and 18 refuse audio without a type.
     */
    private static _mimeType(file: Uint8Array): string {
        const text = (offset: number) => String.fromCharCode(...file.subarray(offset, offset + 4));
        let start = 0;
        if (text(0).startsWith('ID3')) {
            // the tag can also stand before FLAC and AAC; its size has 7 bits per byte
            start = 10 + ((file[6] << 21) | (file[7] << 14) | (file[8] << 7) | file[9]);
        }
        switch (text(start)) {
            case 'OggS':
                return 'audio/ogg';
            case 'fLaC':
                return 'audio/flac';
            case 'RIFF':
                return text(8) === 'WAVE' ? 'audio/wav' : '';
            case 'FORM':
                return text(8).startsWith('AIF') ? 'audio/aiff' : '';
        }
        if (text(4) === 'ftyp') {
            return 'audio/mp4';
        }
        const isFrame = file[start] === 0xff && file[start + 1] >= 0xe0;
        // layer bits 00 are AAC
        const isAac = isFrame && (file[start + 1] & 0x06) === 0;
        return (isFrame || start > 0) && !isAac ? 'audio/mpeg' : '';
    }

    public open(_bufferTimeInMilliseconds: number): void {
        const audioElement = document.createElement('audio');
        audioElement.style.display = 'none';
        document.body.appendChild(audioElement);
        const options = { signal: this._listeners.signal };
        audioElement.addEventListener('seeked', () => this._updatePosition(), options);
        audioElement.addEventListener('timeupdate', () => this._updatePosition(), options);
        audioElement.addEventListener('loadeddata', () => this._applyStartTime(), options);
        audioElement.addEventListener('error', () => this._onAudioError(), options);
        const onEnded = () => {
            // a seek from the last time update (a loop restart) keeps the element playing
            if (audioElement.paused || audioElement.ended) {
                (this.ended as EventEmitter).trigger();
            }
        };
        audioElement.addEventListener('ended', onEnded, options);
        this.audioElement = audioElement;
        (this.ready as EventEmitter).trigger();
    }

    private _updatePosition() {
        const timePos = (this._startTime ?? this.audioElement.currentTime) * 1000;
        (this.timeUpdate as EventEmitterOfT<number>).trigger(timePos);
    }

    private _onAudioError(): void {
        (this.failed as EventEmitter).trigger();
        if (this._file && this._reportedFile !== this._file) {
            this._reportedFile = this._file;
            const error = this.audioElement.error;
            this._onError(
                new AlphaTabError(
                    AlphaTabErrorType.BackingTrack,
                    `The browser cannot play the backing track (media error ${error?.code}: ${error?.message})`
                )
            );
        }
    }

    public play(): void {
        const audioElement = this.audioElement;
        if (audioElement.error) {
            (this.failed as EventEmitter).trigger();
            return;
        }
        this._applyStartTime();
        audioElement.play().catch((e: unknown) => {
            const name = (e as DOMException)?.name;
            // a pause() or source change before playback started interrupts the pending play request,
            // and the error event of the element reports audio which cannot be played
            if (name === 'AbortError' || audioElement.error) {
                return;
            }
            Logger.warning('BackingTrack', 'Starting audio playback failed', e);
            if (name === 'NotAllowedError' && audioElement.readyState < audioElement.HAVE_CURRENT_DATA) {
                // the time already set would block the next play request on iPhones
                this._load(this._startTime ?? audioElement.currentTime, () => audioElement.load());
            }
            (this.playRejected as EventEmitter).trigger();
        });
        this._updateInterval = window.setInterval(() => {
            this._updatePosition();
        }, 50);
    }
    public destroy(): void {
        const audioElement = this.audioElement;
        if (audioElement) {
            this._listeners.abort();
            URL.revokeObjectURL(audioElement.src);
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
     * Fired when the audio element reports that it cannot play the backing track, and again on every
     * play request while that audio is loaded.
     */
    public readonly failed: IEventEmitter = new EventEmitter();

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

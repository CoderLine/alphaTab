import type { ISynthClock } from '@coderline/alphasynth/player/ISynthClock';
import type { MediaLine } from '@coderline/alphasynth/player/MediaClock';
import { PlaybackMode } from '@coderline/alphasynth/player/PlaybackMode';
import { PlaybackTimeline, type PlaybackTimelineOutput } from '@coderline/alphasynth/player/PlaybackTimeline';
import type { SynthOutputDevice } from '@coderline/alphasynth/player/SynthOutputDevice';
import type { AlphaSynthWorkerMessage } from '@coderline/alphasynth/player/SynthWorkerProtocol';
import { Logger } from '@coderline/alphatab/Logger';
import { InProcessWorkQueue } from '@coderline/alphatab/synth/player/InProcessWorkQueue';
import type { ISynthPlayerOutput } from '@coderline/alphatab/synth/player/SynthPlayerAdapter';
import type { IPlayerClock } from '@coderline/alphatab/synth/player/SynthPlayerFactory';

/**
 * The {@link ISynthPlayerOutput} of the players following a media (backing track, external
 * media): it hosts alphasynth's {@link PlaybackTimeline} in the calling thread and owns the
 * renderer, the platform's synthesis output, which it creates only when something is to be
 * heard.
 *
 * Delivery is synchronous in both directions and runs to completion on an
 * {@link InProcessWorkQueue}: the timeline's replies reach {@link onMessage} at once, and a
 * message arriving while the timeline is busy (from a callback it triggered) is handled after
 * the current work, before the outermost call returns. The ticks of the {@link IPlayerClock} and
 * the renderer's replies are queued as work as well. The timeline starts and reports `ready`
 * when a callback is first assigned to {@link onMessage}.
 *
 * Messages are routed by what they concern. Transport, song position, sync points, media times,
 * the played-events filter and the speed go to the timeline, which alone answers the player.
 * Mixer messages and one-shots go to the renderer; the last mixer message of each kind (per
 * channel where it has one) is kept. Sound fonts are validated and kept by the timeline, and
 * the renderer gets a copy; as the renderer numbers its banks itself, removals are translated
 * through a map from the timeline's bank ids to the renderer's. A renderer created late gets the
 * kept mixer state, then the kept sound fonts, so it sounds like one that existed from the
 * start. The renderer's replies are consumed here.
 *
 * Without song rendering (`EnabledBackingTrack`, `EnabledExternalMedia`) the renderer exists only
 * for one-shots: the first one-shot while sound fonts are kept creates it, and `releaseOneShot`
 * destroys it with its thread and device. Without kept sound fonts a one-shot logs a warning and
 * creates nothing. With song rendering (`EnabledBackingTrackWithSynthesizer`,
 * `EnabledExternalMediaWithSynthesizer`) the first kept sound font creates the renderer in
 * {@link PlaybackMode.ExternalClockMixed}; it gets the song, the sync points, the backing-track
 * duration and every media line the timeline publishes, and `releaseOneShot` releases only its
 * one-shot synthesizer. {@link activate} and {@link setOutputDevice} apply to the renderer, also
 * to one created later.
 * @internal
 */
export class MediaTimelinePlayerOutput implements ISynthPlayerOutput, PlaybackTimelineOutput {
    public readonly sampleRate: number;

    private readonly _timeline: PlaybackTimeline = new PlaybackTimeline();
    private readonly _clock: IPlayerClock;
    private readonly _queue: InProcessWorkQueue = new InProcessWorkQueue();
    private readonly _onTick: () => void;
    private readonly _tickWork: () => void;
    private readonly _createRenderer: (() => ISynthPlayerOutput) | null;
    private readonly _rendersSong: boolean;
    private _onMessage: ((msg: AlphaSynthWorkerMessage) => void) | null = null;
    private _destroyed: boolean = false;

    private _renderer: ISynthPlayerOutput | null = null;
    /** The renderer's id of each bank, by the timeline's id. */
    private readonly _rendererBankIds: Map<number, number> = new Map<number, number>();
    /** Timeline ids of the banks sent to the renderer whose `bankInfo` has not arrived, in load order. */
    private readonly _pendingBankIds: number[] = [];
    /** Pending banks removed before the renderer answered. */
    private readonly _removedPendingBankIds: Set<number> = new Set<number>();
    /** The last mixer message of each kind, in the order they were last sent. */
    private readonly _mixer: Map<string, AlphaSynthWorkerMessage> = new Map<string, AlphaSynthWorkerMessage>();
    private _song: AlphaSynthWorkerMessage | null = null;
    private _syncPoints: AlphaSynthWorkerMessage | null = null;
    private _backingTrackDuration: AlphaSynthWorkerMessage | null = null;
    private _line: MediaLine | null = null;
    private _activated: boolean = false;
    private _device: SynthOutputDevice | null = null;
    private _deviceSet: boolean = false;
    /** Counts the device requests, so an application can tell whether a later one arrived meanwhile. */
    private _deviceGeneration: number = 0;

    /**
     * @param sampleRate The sample rate of the timeline's tick↔sample conversion.
     * @param clock The clock of this player; it ticks on the calling thread.
     * @param createRenderer Creates the platform's synthesis output; without it nothing but the
     * media is ever heard.
     * @param rendersSong Whether the renderer plays the song with the media.
     */
    public constructor(
        sampleRate: number,
        clock: IPlayerClock,
        createRenderer: (() => ISynthPlayerOutput) | null = null,
        rendersSong: boolean = false
    ) {
        this.sampleRate = sampleRate;
        this._clock = clock;
        this._createRenderer = createRenderer;
        this._rendersSong = rendersSong && createRenderer !== null;
        this._tickWork = () => {
            this._timeline.tick();
        };
        this._onTick = () => {
            this._queue.enqueue(this._tickWork);
        };
    }

    /**
     * The bytes of the sound fonts the timeline keeps, in load order. They stay owned by the
     * timeline; callers copy them before transferring.
     */
    public get loadedBankBuffers(): ArrayBuffer[] {
        return this._timeline.loadedBankBuffers;
    }

    /** The timeline hosted by this output. */
    public get timeline(): PlaybackTimeline {
        return this._timeline;
    }

    /** The renderer, while it exists. */
    public get renderer(): ISynthPlayerOutput | null {
        return this._renderer;
    }

    /** Whether the renderer plays the song with the media. */
    public get rendersSong(): boolean {
        return this._rendersSong;
    }

    public get clock(): ISynthClock {
        return this._clock;
    }

    public get onMessage(): ((msg: AlphaSynthWorkerMessage) => void) | null {
        return this._onMessage;
    }

    public set onMessage(value: ((msg: AlphaSynthWorkerMessage) => void) | null) {
        this._onMessage = value;
        if (value !== null && !this._queue.isStarted && !this._destroyed) {
            this._queue.start(() => {
                this._timeline.init(this.sampleRate, this);
            });
        }
    }

    public sendMessage(msg: AlphaSynthWorkerMessage, _transfer: ArrayBuffer[]): void {
        this._queue.enqueue(() => {
            this._route(msg);
        });
    }

    public startTicking(intervalMs: number): void {
        if (!this._destroyed) {
            this._clock.startTicking(intervalMs, this._onTick);
        }
    }

    public stopTicking(): void {
        this._clock.stopTicking();
    }

    public publishMediaLine(line: MediaLine): void {
        this._line = line;
        if (this._rendersSong) {
            this._renderer?.sendMessage({ cmd: 'alphasynth.mediaLine', line: line }, []);
        }
    }

    public activate(): void {
        this._activated = true;
        this._renderer?.activate();
    }

    public async enumerateOutputDevices(): Promise<SynthOutputDevice[]> {
        const renderer = this._renderer;
        if (renderer !== null) {
            return await renderer.enumerateOutputDevices();
        }
        const empty: SynthOutputDevice[] = [];
        return empty;
    }

    /** Plays the renderer on `device`, also a renderer created later. */
    public async setOutputDevice(device: SynthOutputDevice | null): Promise<void> {
        this._device = device;
        this._deviceSet = true;
        this._deviceGeneration++;
        const renderer = this._renderer;
        if (renderer !== null) {
            await this._applyLatestDevice(renderer);
        }
    }

    public async getOutputDevice(): Promise<SynthOutputDevice | null> {
        const renderer = this._renderer;
        if (renderer !== null) {
            return await renderer.getOutputDevice();
        }
        return this._device;
    }

    public destroy(): void {
        this._destroyed = true;
        this._onMessage = null;
        this._clock.stopTicking();
        this._timeline.destroy();
        this._queue.destroy();
        this._destroyRenderer();
    }

    public sendToMain(msg: AlphaSynthWorkerMessage): void {
        if (msg.cmd === 'alphasynth.bankInfo') {
            this._onBankKept(msg.bankId);
        }
        const onMessage = this._onMessage;
        if (onMessage !== null) {
            onMessage(msg);
        }
    }

    public scheduleMicrotask(callback: () => void): void {
        this._queue.schedule(callback);
    }

    public scheduleTimeout(callback: () => void): void {
        this._queue.schedule(callback);
    }

    // ─── routing ─────────────────────────────────────────────────────

    private _route(msg: AlphaSynthWorkerMessage): void {
        switch (msg.cmd) {
            case 'alphasynth.setVolume':
                this._keepMixer(`${msg.cmd}:${msg.channel}`, msg);
                break;
            case 'alphasynth.setMute':
                this._keepMixer(`${msg.cmd}:${msg.channel}`, msg);
                break;
            case 'alphasynth.setSolo':
                this._keepMixer(`${msg.cmd}:${msg.channel}`, msg);
                break;
            case 'alphasynth.setChannelTranspositionPitch':
                this._keepMixer(`${msg.cmd}:${msg.channel}`, msg);
                break;
            case 'alphasynth.setMetronome':
            case 'alphasynth.setCountIn':
            case 'alphasynth.setPortCount':
            case 'alphasynth.setMasterVolume':
            case 'alphasynth.setReverbType':
            case 'alphasynth.setChorusType':
            case 'alphasynth.setInterpolationMode':
            case 'alphasynth.setBankSelectMode':
            case 'alphasynth.setMasterTuning':
            case 'alphasynth.applyTranspositionPitches':
                this._keepMixer(msg.cmd, msg);
                break;
            case 'alphasynth.resetChannelStates':
                this._dropChannelStates();
                this._renderer?.sendMessage(msg, []);
                break;
            case 'alphasynth.decodeSamples':
                this._renderer?.sendMessage(msg, []);
                break;
            case 'alphasynth.setLogLevel':
                this._keepMixer(msg.cmd, msg);
                this._timeline.handleMessage(msg);
                break;
            case 'alphasynth.playOneShot':
                this._playOneShot(msg);
                break;
            case 'alphasynth.releaseOneShot':
                if (this._rendersSong) {
                    this._renderer?.sendMessage(msg, []);
                } else {
                    this._destroyRenderer();
                }
                break;
            case 'alphasynth.removeBank':
                this._timeline.handleMessage(msg);
                this._removeRendererBank(msg.bankId);
                break;
            case 'alphasynth.loadMidi':
                this._timeline.handleMessage(msg);
                if (this._rendersSong) {
                    this._song = msg;
                    this._renderer?.sendMessage(msg, []);
                }
                break;
            case 'alphasynth.updateSyncPoints':
                this._timeline.handleMessage(msg);
                if (this._rendersSong) {
                    this._syncPoints = msg;
                    this._renderer?.sendMessage(msg, []);
                }
                break;
            case 'alphasynth.setBackingTrackDuration':
                this._timeline.handleMessage(msg);
                if (this._rendersSong) {
                    this._backingTrackDuration = msg;
                    this._renderer?.sendMessage(msg, []);
                }
                break;
            case 'alphasynth.destroy':
                this._timeline.handleMessage(msg);
                this._destroyRenderer();
                break;
            default:
                this._timeline.handleMessage(msg);
                break;
        }
    }

    /** Keeps `msg` as the last of its kind (moved behind all others) and sends it to the renderer. */
    private _keepMixer(key: string, msg: AlphaSynthWorkerMessage): void {
        this._mixer.delete(key);
        this._mixer.set(key, msg);
        this._renderer?.sendMessage(msg, []);
    }

    /** Forgets the kept mute, solo and transposition state, as `resetChannelStates` resets it. */
    private _dropChannelStates(): void {
        const dropped: string[] = [];
        for (const [key, msg] of this._mixer) {
            if (
                msg.cmd === 'alphasynth.setMute' ||
                msg.cmd === 'alphasynth.setSolo' ||
                msg.cmd === 'alphasynth.setChannelTranspositionPitch' ||
                msg.cmd === 'alphasynth.applyTranspositionPitches'
            ) {
                dropped.push(key);
            }
        }
        for (const key of dropped) {
            this._mixer.delete(key);
        }
    }

    private _playOneShot(msg: AlphaSynthWorkerMessage): void {
        let renderer = this._renderer;
        if (renderer === null) {
            if (this._createRenderer === null || this._timeline.loadedBankBuffers.length === 0) {
                Logger.warning('AlphaSynth', 'One-time playback ignored: no sound font is loaded');
                return;
            }
            renderer = this._startRenderer();
        }
        renderer.sendMessage(msg, []);
    }

    // ─── sound fonts ─────────────────────────────────────────────────

    /** The timeline kept the sound font `bankId`: the renderer gets a copy, or is created with it. */
    private _onBankKept(bankId: number): void {
        if (this._destroyed) {
            return;
        }
        const renderer = this._renderer;
        if (renderer !== null) {
            const index = this._timeline.loadedBankIds.indexOf(bankId);
            if (index >= 0) {
                this._sendBank(renderer, bankId, this._timeline.loadedBankBuffers[index]);
            }
        } else if (this._rendersSong) {
            this._startRenderer();
        }
    }

    private _sendBank(renderer: ISynthPlayerOutput, bankId: number, buffer: ArrayBuffer): void {
        const copy = buffer.slice(0);
        this._pendingBankIds.push(bankId);
        renderer.sendMessage({ cmd: 'alphasynth.loadBank', buffer: copy }, [copy]);
    }

    private _removeRendererBank(bankId: number): void {
        const rendererId = this._rendererBankIds.get(bankId);
        if (rendererId !== undefined) {
            this._rendererBankIds.delete(bankId);
            this._renderer?.sendMessage({ cmd: 'alphasynth.removeBank', bankId: rendererId }, []);
        } else if (this._pendingBankIds.indexOf(bankId) >= 0) {
            this._removedPendingBankIds.add(bankId);
        }
    }

    // ─── renderer ────────────────────────────────────────────────────

    /** Creates the renderer and brings it to the kept state: mixer, sound fonts, song and line. */
    private _startRenderer(): ISynthPlayerOutput {
        const renderer = this._createRenderer!();
        this._renderer = renderer;
        renderer.onMessage = (msg: AlphaSynthWorkerMessage) => {
            this._queue.enqueue(() => {
                this._onRendererMessage(renderer, msg);
            });
        };
        if (this._rendersSong) {
            renderer.sendMessage({ cmd: 'alphasynth.setPlaybackMode', mode: PlaybackMode.ExternalClockMixed }, []);
        }
        for (const msg of this._mixer.values()) {
            renderer.sendMessage(msg, []);
        }
        const buffers = this._timeline.loadedBankBuffers;
        const ids = this._timeline.loadedBankIds;
        for (let i = 0; i < buffers.length; i++) {
            this._sendBank(renderer, ids[i], buffers[i]);
        }
        if (this._rendersSong) {
            if (this._song !== null) {
                renderer.sendMessage(this._song, []);
            }
            if (this._backingTrackDuration !== null) {
                renderer.sendMessage(this._backingTrackDuration, []);
            }
            if (this._syncPoints !== null) {
                renderer.sendMessage(this._syncPoints, []);
            }
            if (this._line !== null) {
                renderer.sendMessage({ cmd: 'alphasynth.mediaLine', line: this._line }, []);
            }
        }
        if (this._activated) {
            renderer.activate();
        }
        if (this._deviceSet) {
            this._applyDevice(renderer);
        }
        return renderer;
    }

    private async _applyDevice(renderer: ISynthPlayerOutput): Promise<void> {
        try {
            await this._applyLatestDevice(renderer);
        } catch (e) {
            Logger.warning('AlphaSynth', 'The output device could not be applied to the synthesizer', e);
        }
    }

    /**
     * Applies the latest requested device to `renderer`, again whenever a later request arrived
     * while applying: applications run concurrently on some platforms, and the one finishing last
     * decides the device.
     */
    private async _applyLatestDevice(renderer: ISynthPlayerOutput): Promise<void> {
        let generation = -1;
        while (generation !== this._deviceGeneration && renderer === this._renderer) {
            generation = this._deviceGeneration;
            await renderer.setOutputDevice(this._device);
        }
    }

    /** Takes a reply of the renderer: `bankInfo` fills the bank-id map, everything else is consumed. */
    private _onRendererMessage(renderer: ISynthPlayerOutput, msg: AlphaSynthWorkerMessage): void {
        if (renderer !== this._renderer || this._pendingBankIds.length === 0) {
            return;
        }
        if (msg.cmd === 'alphasynth.bankInfo') {
            const bankId = this._pendingBankIds.shift()!;
            if (this._removedPendingBankIds.has(bankId)) {
                this._removedPendingBankIds.delete(bankId);
                renderer.sendMessage({ cmd: 'alphasynth.removeBank', bankId: msg.bankId }, []);
            } else {
                this._rendererBankIds.set(bankId, msg.bankId);
            }
        } else if (msg.cmd === 'alphasynth.soundFontLoadFailed') {
            const bankId = this._pendingBankIds.shift()!;
            this._removedPendingBankIds.delete(bankId);
        }
    }

    /** Destroys the renderer with its thread, device and parsed sound fonts. */
    private _destroyRenderer(): void {
        const renderer = this._renderer;
        if (renderer === null) {
            return;
        }
        this._renderer = null;
        renderer.sendMessage({ cmd: 'alphasynth.destroy' }, []);
        renderer.onMessage = null;
        renderer.destroy();
        this._rendererBankIds.clear();
        this._pendingBankIds.splice(0, this._pendingBankIds.length);
        this._removedPendingBankIds.clear();
    }
}

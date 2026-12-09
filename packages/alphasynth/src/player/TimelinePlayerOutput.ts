import { InProcessWorkQueue } from '@coderline/alphasynth/player/InProcessWorkQueue';
import type { ISynthClock } from '@coderline/alphasynth/player/ISynthClock';
import type { ISynthRendererOutput } from '@coderline/alphasynth/player/ISynthRendererOutput';
import type { ITickingClock } from '@coderline/alphasynth/player/ITickingClock';
import type { ITimelineClockInput } from '@coderline/alphasynth/player/ITimelineClockInput';
import { Logger } from '@coderline/alphasynth/player/Logger';
import type { MediaLine } from '@coderline/alphasynth/player/MediaClock';
import { MediaClockInput } from '@coderline/alphasynth/player/MediaClockInput';
import { PlaybackTimeline, type PlaybackTimelineOutput } from '@coderline/alphasynth/player/PlaybackTimeline';
import { PlayedFramesClockInput } from '@coderline/alphasynth/player/PlayedFramesClockInput';
import type { SynthOutputDevice } from '@coderline/alphasynth/player/SynthOutputDevice';
import type { AlphaSynthWorkerMessage } from '@coderline/alphasynth/player/SynthWorkerProtocol';
import { TimelineClockSource } from '@coderline/alphasynth/player/TimelineClockSource';
import { WallClockInput } from '@coderline/alphasynth/player/WallClockInput';

/**
 * The {@link ISynthOutput} a {@link SynthPlayer} connects to: it hosts the player's
 * {@link PlaybackTimeline} in the calling thread, gives it its clock input and owns the renderer,
 * the platform's synthesis output.
 *
 * Delivery is synchronous in both directions and runs to completion on an
 * {@link InProcessWorkQueue}: the timeline's replies reach {@link onMessage} at once, and a
 * message arriving while the timeline is busy (from a callback it triggered) is handled after
 * the current work, before the outermost call returns. The ticks of the {@link ITickingClock} and
 * the renderer's replies are queued as work as well.
 *
 * Two parameters make a player. The clock source ({@link TimelineClockSource}) says what moves the
 * timeline, and whether the renderer plays the song says what is heard. With the media as clock
 * the timeline starts and reports `ready` when a callback is first assigned to {@link onMessage}
 * and follows the media's times through a {@link MediaClockInput}. With the renderer as clock the
 * renderer is created with this output and plays the song; the timeline starts when the renderer
 * reports `ready` (and a callback is assigned), at the renderer's sample rate, and follows the
 * frames the renderer played through a {@link PlayedFramesClockInput}; what the player sends
 * before waits in the queue.
 *
 * With the renderer as clock and a platform clock, the timeline moves on the platform clock
 * through a {@link WallClockInput} while the renderer holds no sound font, and the renderer gets
 * no transport command: a player with nothing to hear moves also while the audio device consumes
 * no frames. When the renderer reports its first loaded sound font, the switch to the
 * {@link PlayedFramesClockInput} is queued behind the forwarded `bankLoaded`, so what the player
 * sends in reaction reaches the renderer first. A paused timeline only moves the renderer to its
 * tick, if the platform clock moved it; a playing one keeps its state and position, the renderer
 * gets a seek to the timeline's tick and a play without count-in, and the position holds until
 * the renderer's first report. A count-in of the platform clock in progress ends first. When the renderer's last sound font is
 * removed, a playing renderer is paused and the platform clock takes over from the position.
 * Without a platform clock (the deprecated `AlphaSynth`) the renderer's played frames move the
 * timeline also without a sound font.
 *
 * Messages are routed by what they concern. Transport, song position, sync points, media times,
 * the played-events filter and the speed go to the timeline, which alone answers the player about
 * them; with the renderer as clock the renderer also gets the song, the playback range, the loop
 * flag, the count-in volume and the events filter, which it needs to render ahead. Mixer messages
 * and one-shots go to the renderer.
 *
 * Sound fonts have one owner. With the renderer as clock it is the renderer: sound-font and audio
 * export messages go to it and its replies reach the player unchanged; its other replies are
 * consumed. With the media as clock the timeline validates and keeps the sound fonts and the
 * renderer gets a copy; as the renderer numbers its banks itself, removals are translated through
 * a map from the timeline's bank ids to the renderer's. The last mixer message of each kind (per
 * channel where it has one) is kept, and a renderer created late gets the kept mixer state, then
 * the kept sound fonts, so it sounds like one that existed from the start. All replies of such a
 * renderer are consumed.
 *
 * With the media as clock and without song rendering (`EnabledBackingTrack`,
 * `EnabledExternalMedia`) the renderer exists only for one-shots: the first one-shot while sound
 * fonts are kept creates it, and `releaseOneShot` destroys it with its thread and device. Without
 * kept sound fonts a one-shot logs a warning and creates nothing. With song rendering
 * (`EnabledBackingTrackWithSynthesizer`, `EnabledExternalMediaWithSynthesizer`) the first kept
 * sound font creates the renderer; its first message is the media's current line, which makes it
 * follow lines instead of transport commands, then it gets the kept mixer state and sound fonts,
 * the song, the backing-track duration, the sync points and the line again, then every media line
 * the timeline publishes, and
 * `releaseOneShot` releases only its one-shot synthesizer. {@link activate} and
 * {@link setOutputDevice} apply to the renderer, also to one created later.
 *
 * With song rendering and a platform clock, the synthesizer also plays while no media is present
 * ({@link setMediaPresent}): a {@link WallClockInput} then moves the timeline on the platform clock
 * at the playback speed, through the sync points, and its line is published to the renderer like a
 * media line, so the song plays in the timing the sync points describe and is heard where the
 * timeline is. When a media becomes present, the {@link MediaClockInput} takes over at the
 * timeline's position: the media is sent there (`externalSeek`) and, while playing, the media
 * clock plays from it; when it is gone again, the platform clock continues from the position.
 *
 * With the renderer as clock, the output latency the renderer reports
 * (`alphasynth.setOutputLatency`, sent by outputs counting frames before they are heard) goes to
 * the {@link PlayedFramesClockInput}, so the timeline describes what is heard.
 *
 * @public
 */
export class TimelinePlayerOutput implements ISynthRendererOutput, PlaybackTimelineOutput {
    private readonly _clockSource: TimelineClockSource;
    private readonly _sampleRate: number;
    private readonly _timeline: PlaybackTimeline = new PlaybackTimeline();
    private readonly _clock: ITickingClock | null;
    private readonly _queue: InProcessWorkQueue = new InProcessWorkQueue();
    private readonly _onTick: () => void;
    private readonly _tickWork: () => void;
    private readonly _createRenderer: (() => ISynthRendererOutput) | null;
    private readonly _rendersSong: boolean;
    private readonly _playedInput: PlayedFramesClockInput | null;
    private readonly _wallInput: WallClockInput | null;
    /** The ids of the banks the renderer holds, with the renderer as clock. */
    private readonly _rendererBanks: Set<number> = new Set<number>();
    /** Whether the renderer reported a loaded sound font it still holds. */
    private _rendererHasSound: boolean = false;
    /** The switch to the renderer's clock waits for the platform clock's count-in to end. */
    private _joinPending: boolean = false;
    /** The input following the media, with the media as clock. */
    private _mediaInput: MediaClockInput | null = null;
    /** The input on the platform clock while no media is present, with the media as clock and song rendering. */
    private readonly _ownInput: WallClockInput | null;
    private _mediaPresent: boolean = true;
    /** Counts the lines of {@link _ownInput}; their ids are negative, so they never equal a media clock's. */
    private _ownLines: number = 0;
    private _onMessage: ((msg: AlphaSynthWorkerMessage) => void) | null = null;
    private _destroyed: boolean = false;

    private _renderer: ISynthRendererOutput | null = null;
    private _rendererReady: boolean = false;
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
     * @param clockSource What moves the timeline.
     * @param sampleRate The sample rate of the timeline's tick↔sample conversion with the media as
     * clock; with the renderer as clock the renderer's sample rate is used.
     * @param clock The platform clock of this player; it ticks on the calling thread. A host
     * following a media needs one.
     * @param createRenderer Creates the platform's synthesis output; without it nothing but the
     * media is ever heard. With the renderer as clock it is called once, here.
     * @param rendersSong Whether the renderer plays the song; always with the renderer as clock.
     */
    public constructor(
        clockSource: TimelineClockSource,
        sampleRate: number,
        clock: ITickingClock | null,
        createRenderer: (() => ISynthRendererOutput) | null,
        rendersSong: boolean
    ) {
        this._clockSource = clockSource;
        this._sampleRate = sampleRate;
        this._clock = clock;
        this._createRenderer = createRenderer;
        this._rendersSong = createRenderer !== null && (rendersSong || clockSource === TimelineClockSource.Renderer);
        this._tickWork = () => {
            this._timeline.tick();
        };
        this._onTick = () => {
            this._queue.enqueue(this._tickWork);
        };
        if (clockSource === TimelineClockSource.Renderer && createRenderer !== null) {
            this._playedInput = new PlayedFramesClockInput(this._timeline, this);
            this._wallInput =
                clock !== null
                    ? new WallClockInput(this._timeline, this, () => {
                          this._onWallCountInEnded();
                      })
                    : null;
            this._startRenderer();
        } else {
            this._playedInput = null;
            this._wallInput = null;
        }
        if (clockSource === TimelineClockSource.Media && this._rendersSong && clock !== null) {
            const own = new WallClockInput(this._timeline, this, () => {});
            own.onLineChanged = () => {
                this._publishOwnLine();
            };
            this._ownInput = own;
        } else {
            this._ownInput = null;
        }
    }

    /**
     * Whether a media is present to follow, with the media as clock; initially `true`. While it
     * is `false` and the renderer plays the song, the timeline moves on the platform clock with the
     * sync points as tempo map; a host without song rendering keeps following the media.
     *
     * @internal
     */
    public setMediaPresent(present: boolean): void {
        this._queue.enqueue(() => {
            this._applyMediaPresent(present);
        });
    }

    /** The sample rate of the timeline: the renderer's with the renderer as clock. */
    public get sampleRate(): number {
        const renderer = this._renderer;
        if (this._clockSource === TimelineClockSource.Renderer && renderer !== null) {
            return renderer.sampleRate;
        }
        return this._sampleRate;
    }

    /** What moves the timeline. */
    public get clockSource(): TimelineClockSource {
        return this._clockSource;
    }

    /**
     * The bytes of the sound fonts the timeline keeps, in load order; empty with the renderer as
     * clock, whose renderer owns the sound fonts. They stay owned by the timeline; callers copy
     * them before transferring.
     */
    public get loadedBankBuffers(): ArrayBuffer[] {
        return this._timeline.loadedBankBuffers;
    }

    /** The timeline hosted by this output. */
    public get timeline(): PlaybackTimeline {
        return this._timeline;
    }

    /** The renderer, while it exists. */
    public get renderer(): ISynthRendererOutput | null {
        return this._renderer;
    }

    /** Whether the renderer plays the song. */
    public get rendersSong(): boolean {
        return this._rendersSong;
    }

    public get clock(): ISynthClock | null {
        return this._clock;
    }

    public get onMessage(): ((msg: AlphaSynthWorkerMessage) => void) | null {
        return this._onMessage;
    }

    public set onMessage(value: ((msg: AlphaSynthWorkerMessage) => void) | null) {
        this._onMessage = value;
        this._tryStart();
    }

    public sendMessage(msg: AlphaSynthWorkerMessage, _transfer: ArrayBuffer[]): void {
        this._queue.enqueue(() => {
            if (this._clockSource === TimelineClockSource.Renderer) {
                this._routeRendererClock(msg);
            } else {
                this._route(msg);
            }
        });
    }

    public startTicking(intervalMs: number): void {
        if (!this._destroyed && this._clock !== null) {
            this._clock.startTicking(intervalMs, this._onTick);
        }
    }

    public stopTicking(): void {
        this._clock?.stopTicking();
    }

    public publishMediaLine(line: MediaLine): void {
        this._line = line;
        if (this._rendersSong && this._clockSource === TimelineClockSource.Media) {
            this._renderer?.sendMessage({ cmd: 'alphasynth.mediaLine', line: line }, []);
        }
    }

    public sendToRenderer(msg: AlphaSynthWorkerMessage): void {
        this._renderer?.sendMessage(msg, []);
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
        this._clock?.stopTicking();
        this._timeline.destroy();
        this._queue.destroy();
        this._destroyRenderer();
    }

    public sendToMain(msg: AlphaSynthWorkerMessage): void {
        if (msg.cmd === 'alphasynth.bankInfo') {
            this._onBankKept(msg.bankId);
        }
        this._forward(msg);
    }

    public scheduleMicrotask(callback: () => void): void {
        this._queue.schedule(callback);
    }

    public scheduleTimeout(callback: () => void): void {
        this._queue.schedule(callback);
    }

    private _forward(msg: AlphaSynthWorkerMessage): void {
        const onMessage = this._onMessage;
        if (onMessage !== null) {
            onMessage(msg);
        }
    }

    /** Starts the timeline once the player is connected and, with the renderer as clock, the renderer is ready. */
    private _tryStart(): void {
        if (this._onMessage === null || this._queue.isStarted || this._destroyed) {
            return;
        }
        if (this._clockSource === TimelineClockSource.Media) {
            this._queue.start(() => {
                const media = new MediaClockInput(this._timeline, this);
                this._mediaInput = media;
                this._timeline.init(this._sampleRate, this, media);
                this._applyMediaPresent(this._mediaPresent);
            });
            return;
        }
        const renderer = this._renderer;
        const played = this._playedInput;
        if (this._rendererReady && renderer !== null && played !== null) {
            const wall = this._wallInput;
            const input: ITimelineClockInput = wall !== null ? wall : played;
            this._queue.start(() => {
                this._timeline.init(renderer.sampleRate, this, input);
            });
        }
    }

    // ─── routing ─────────────────────────────────────────────────────

    /** Routes a message of the player while the renderer is the clock. */
    private _routeRendererClock(msg: AlphaSynthWorkerMessage): void {
        switch (msg.cmd) {
            case 'alphasynth.play':
            case 'alphasynth.pause':
            case 'alphasynth.stop':
            case 'alphasynth.seek':
            case 'alphasynth.seekTime':
            case 'alphasynth.setPlaybackSpeed':
            case 'alphasynth.externalTimeUpdate':
                this._timeline.handleMessage(msg);
                break;
            case 'alphasynth.setPlaybackRange':
            case 'alphasynth.setLoopEnabled':
            case 'alphasynth.setCountIn':
            case 'alphasynth.setMidiEventsFilter':
            case 'alphasynth.setLogLevel':
            case 'alphasynth.updateSyncPoints':
            case 'alphasynth.setBackingTrackDuration':
                // the renderer stores what it renders ahead with before the timeline acts on it
                this._renderer?.sendMessage(msg, []);
                this._timeline.handleMessage(msg);
                break;
            case 'alphasynth.loadMidi':
                // a playing timeline stops first, so its stop reaches the renderer before the song
                this._timeline.handleMessage(msg);
                this._renderer?.sendMessage(msg, []);
                break;
            case 'alphasynth.destroy':
                this._timeline.handleMessage(msg);
                this._destroyRenderer();
                break;
            default:
                this._renderer?.sendMessage(msg, []);
                break;
        }
    }

    /** Routes a message of the player while a media is the clock. */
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
        if (this._destroyed || this._clockSource !== TimelineClockSource.Media) {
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

    private _sendBank(renderer: ISynthRendererOutput, bankId: number, buffer: ArrayBuffer): void {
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

    /**
     * Creates the renderer. With the media as clock it is brought to the kept state: mixer, sound
     * fonts, song and line.
     */
    private _startRenderer(): ISynthRendererOutput {
        const renderer = this._createRenderer!();
        this._renderer = renderer;
        if (this._clockSource === TimelineClockSource.Renderer) {
            renderer.onMessage = (msg: AlphaSynthWorkerMessage) => {
                if (msg.cmd === 'alphasynth.ready') {
                    if (renderer === this._renderer) {
                        this._rendererReady = true;
                        this._tryStart();
                    }
                    return;
                }
                this._queue.enqueue(() => {
                    this._onRendererClockMessage(renderer, msg);
                });
            };
            return renderer;
        }
        renderer.onMessage = (msg: AlphaSynthWorkerMessage) => {
            this._queue.enqueue(() => {
                this._onRendererMessage(renderer, msg);
            });
        };
        if (this._rendersSong) {
            const line = this._currentLine();
            if (line !== null) {
                renderer.sendMessage({ cmd: 'alphasynth.mediaLine', line: line }, []);
            }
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
            // again with the song loaded, so the renderer renders from it at once
            const line = this._currentLine();
            if (line !== null) {
                renderer.sendMessage({ cmd: 'alphasynth.mediaLine', line: line }, []);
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

    /**
     * The media's line: the last one published, else the media clock's line now (the clock
     * publishes only on changes).
     */
    private _currentLine(): MediaLine | null {
        if (this._line !== null) {
            return this._line;
        }
        const own = this._ownInput;
        if (own !== null && this._timeline.clockInput === own) {
            return this._ownLine(own);
        }
        const input = this._timeline.clockInput;
        const clock = this._clock;
        if (input instanceof MediaClockInput && clock !== null) {
            return input.mediaClock.line(clock.now());
        }
        return null;
    }

    private async _applyDevice(renderer: ISynthRendererOutput): Promise<void> {
        try {
            await this._applyLatestDevice(renderer);
        } catch (e) {
            const message = e instanceof Error ? e.message : String(e);
            Logger.warning('AlphaSynth', `The output device could not be applied to the synthesizer: ${message}`);
        }
    }

    /**
     * Applies the latest requested device to `renderer`, again whenever a later request arrived
     * while applying: applications run concurrently on some platforms, and the one finishing last
     * decides the device.
     */
    private async _applyLatestDevice(renderer: ISynthRendererOutput): Promise<void> {
        let generation = -1;
        while (generation !== this._deviceGeneration && renderer === this._renderer) {
            generation = this._deviceGeneration;
            await renderer.setOutputDevice(this._device);
        }
    }

    /**
     * Takes a reply of the renderer while the renderer is the clock: played reports go to the
     * timeline, sound-font and export replies to the player; the rest is consumed.
     */
    private _onRendererClockMessage(renderer: ISynthRendererOutput, msg: AlphaSynthWorkerMessage): void {
        if (renderer !== this._renderer) {
            return;
        }
        switch (msg.cmd) {
            case 'alphasynth.played':
            case 'alphasynth.countInRendered':
                this._timeline.handleMessage(msg);
                break;
            case 'alphasynth.setOutputLatency':
                if (this._playedInput !== null) {
                    this._playedInput.outputLatencyMs = msg.latencyMs;
                }
                break;
            case 'alphasynth.bankInfo':
                this._rendererBanks.add(msg.bankId);
                this._forward(msg);
                break;
            case 'alphasynth.bankLoaded':
                this._forward(msg);
                if (!this._rendererHasSound && this._rendererBanks.size > 0) {
                    this._rendererHasSound = true;
                    this._queue.enqueue(() => {
                        this._useRendererClock();
                    });
                }
                break;
            case 'alphasynth.bankRemoved':
                this._rendererBanks.delete(msg.bankId);
                this._forward(msg);
                if (this._rendererHasSound && this._rendererBanks.size === 0) {
                    this._rendererHasSound = false;
                    this._queue.enqueue(() => {
                        this._useWallClock();
                    });
                }
                break;
            case 'alphasynth.soundFontLoadFailed':
            case 'alphasynth.exporter.created':
            case 'alphasynth.exporter.rendered':
            case 'alphasynth.exporter.error':
                this._forward(msg);
                break;
        }
    }

    /**
     * The renderer holds a sound font: the timeline follows its played frames from the current
     * position, after the platform clock's count-in.
     */
    private _useRendererClock(): void {
        const wall = this._wallInput;
        const played = this._playedInput;
        const timeline = this._timeline;
        if (
            this._destroyed ||
            !this._rendererHasSound ||
            wall === null ||
            played === null ||
            timeline.clockInput !== wall
        ) {
            return;
        }
        if (timeline.isPlaying && wall.isInCountIn) {
            this._joinPending = true;
            return;
        }
        this._joinPending = false;
        wall.detach();
        timeline.useClockInput(played);
        played.setPlaybackSpeed(timeline.playbackSpeed);
        if (timeline.isPlaying || wall.hasMoved) {
            played.seek(timeline.currentTick, timeline.positionSyncMs);
        }
        if (timeline.isPlaying) {
            played.play(false);
        }
    }

    /** The renderer holds no sound font any more: the platform clock moves the timeline from its position. */
    private _useWallClock(): void {
        const wall = this._wallInput;
        const played = this._playedInput;
        const timeline = this._timeline;
        this._joinPending = false;
        if (
            this._destroyed ||
            this._rendererHasSound ||
            wall === null ||
            played === null ||
            timeline.clockInput !== played
        ) {
            return;
        }
        if (timeline.isPlaying) {
            played.pause();
        }
        timeline.useClockInput(wall);
        wall.attach();
    }

    private _onWallCountInEnded(): void {
        if (this._joinPending) {
            this._queue.enqueue(() => {
                this._useRendererClock();
            });
        }
    }

    /** Moves the timeline by the media clock while a media is present, else on the platform clock. */
    private _applyMediaPresent(present: boolean): void {
        this._mediaPresent = present;
        const own = this._ownInput;
        const media = this._mediaInput;
        const timeline = this._timeline;
        if (this._destroyed || own === null || media === null) {
            return;
        }
        if (present && timeline.clockInput === own) {
            own.detach();
            timeline.useClockInput(media);
            media.setPlaybackSpeed(timeline.playbackSpeed);
            media.seek(timeline.currentTick, timeline.positionSyncMs);
            if (timeline.isPlaying) {
                media.play(false);
            }
        } else if (!present && timeline.clockInput === media) {
            media.pause();
            timeline.useClockInput(own);
            own.attach();
        }
    }

    private _publishOwnLine(): void {
        const own = this._ownInput;
        if (own !== null && this._timeline.clockInput === own) {
            this._ownLines++;
            this.publishMediaLine(this._ownLine(own));
        }
    }

    /** The line of the song on the platform clock, as a media line. */
    private _ownLine(own: WallClockInput): MediaLine {
        const running = own.isRunning;
        return {
            lineId: -this._ownLines,
            mediaTimeMs: own.baseSyncMs,
            observedAtMs: own.baseMoment,
            rate: own.speed,
            moving: running,
            playing: running
        };
    }

    /** Takes a reply of the renderer: `bankInfo` fills the bank-id map, everything else is consumed. */
    private _onRendererMessage(renderer: ISynthRendererOutput, msg: AlphaSynthWorkerMessage): void {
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

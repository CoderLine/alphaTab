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
 * the renderer's replies are queued as work as well. The timeline starts and reports `ready` when
 * a callback is first assigned to {@link onMessage}, at the sample rate given here; a player
 * without media created with the synthesizer enabled starts once its renderer reports `ready`,
 * at the renderer's sample rate. What the player sends before waits in the queue.
 *
 * Three facts decide what moves the timeline, and the host applies the rule again whenever one
 * changes: whether a media is present ({@link hasMedia}, {@link setMediaAttached},
 * {@link setMediaPresent}), whether the synthesizer plays the song
 * ({@link setSynthesizerEnabled}) and whether the renderer holds a sound font.
 * 1. A present media drives the time through a {@link MediaClockInput}; a renderer playing the
 *    song follows the media's line (`alphasynth.mediaLine`).
 * 2. Otherwise an attached media drives it while the synthesizer is disabled: the position moves
 *    only with media times.
 * 3. Otherwise a renderer playing the song and holding a sound font drives it with the frames it
 *    played, through a {@link PlayedFramesClockInput}, on its own transport: the renderer renders
 *    along the sync points, with seamless loops and the count-in.
 * 4. Otherwise the platform clock drives it through a {@link WallClockInput}; without a platform
 *    clock (the deprecated `AlphaSynth`) the renderer's played frames do.
 *
 * A change of the rule keeps the time axis and does not restart the song. The new input
 * continues from the timeline's position: a media is sent there (`externalSeek`) and played
 * while the timeline plays; a renderer taking over gets a seek and a play without count-in, after
 * `alphasynth.followTransport` when it followed a media line. The input left is paused. A count-in
 * of the platform clock in progress ends first. The timeline's count-in volume is 0 while a media
 * drives it.
 *
 * Messages are routed by what they concern. Transport, song position, sync points, media times,
 * the played-events filter and the speed go to the timeline, which alone answers the player about
 * them; a renderer playing the song also gets the song, the sync points, the playback range, the
 * loop flag and the events filter, which it needs to render ahead. Mixer messages and one-shots
 * go to the renderer.
 *
 * The timeline validates and keeps the sound fonts and answers the player about them; the
 * renderer gets a copy of each, and as it numbers its banks itself, removals are translated
 * through a map from the timeline's bank ids to the renderer's. While the synthesizer plays the
 * song, the timeline's `bankLoaded` reaches the player once the renderer loaded the sound font
 * too. The last mixer message of each kind (per channel where it has one) and the song state are
 * kept, and a renderer created late gets the kept mixer state, sound fonts and song state, so it
 * sounds like one that existed from the start. Of the renderer's replies only played reports,
 * the output latency and export replies are used; the rest is consumed.
 *
 * With the synthesizer enabled the renderer exists from then on, for a player with a media from
 * the first kept sound font on (the media is heard before); disabling it destroys the renderer
 * with its thread and device. With it disabled the renderer exists only for one-shots:
 * the first one-shot while sound fonts are kept creates it, and `releaseOneShot` destroys it.
 * Without kept sound fonts a one-shot logs a warning and creates nothing. {@link activate} and
 * {@link setOutputDevice} apply to the renderer, also to one created later.
 *
 * The output latency the renderer reports (`alphasynth.setOutputLatency`, sent by outputs counting
 * frames before they are heard) goes to the {@link PlayedFramesClockInput}, so the timeline
 * describes what is heard.
 *
 * @internal
 */
export class TimelinePlayerOutput implements ISynthRendererOutput, PlaybackTimelineOutput {
    private readonly _hasMedia: boolean;
    private readonly _sampleRate: number;
    private readonly _timeline: PlaybackTimeline = new PlaybackTimeline();
    private readonly _clock: ITickingClock | null;
    private readonly _queue: InProcessWorkQueue = new InProcessWorkQueue();
    private readonly _onTick: () => void;
    private readonly _tickWork: () => void;
    private readonly _createRenderer: (() => ISynthRendererOutput) | null;
    private readonly _mediaInput: MediaClockInput;
    private readonly _playedInput: PlayedFramesClockInput | null;
    private readonly _wallInput: WallClockInput | null;
    private _synthesizerEnabled: boolean;
    private _mediaAttached: boolean;
    private _mediaPresent: boolean = true;
    /** Whether the renderer reported a loaded sound font it still holds. */
    private _rendererHasSound: boolean = false;
    /** Whether the renderer was last sent a media line, not `followTransport`. */
    private _rendererFollowsLine: boolean = false;
    /** The switch away from the platform clock waits for its count-in to end. */
    private _joinPending: boolean = false;
    private _countInVolume: number = 0;
    /** A player without media created with the synthesizer starts with its renderer, at its sample rate. */
    private _startsWithRenderer: boolean = false;
    private _rendererReady: boolean = false;
    private _onMessage: ((msg: AlphaSynthWorkerMessage) => void) | null = null;
    /** The frames of the last `played` report and its generation, which starts a new count. */
    private _playedFrames: number = 0;
    private _playedGeneration: number = 0;
    private _destroyed: boolean = false;

    /**
     * Called with the number of frames of the song and its count-in the renderer's device played
     * since the last call, while the renderer drives the timeline.
     */
    public onFramesPlayed: ((frames: number) => void) | null = null;

    private _renderer: ISynthRendererOutput | null = null;
    /** The renderer's id of each bank, by the timeline's id. */
    private readonly _rendererBankIds: Map<number, number> = new Map<number, number>();
    /** Timeline ids of the banks sent to the renderer whose `bankInfo` has not arrived, in load order. */
    private readonly _pendingBankIds: number[] = [];
    /** Pending banks whose `bankLoaded` of the timeline waits for the renderer's. */
    private readonly _heldBankIds: Set<number> = new Set<number>();
    /** Pending banks removed before the renderer answered. */
    private readonly _removedPendingBankIds: Set<number> = new Set<number>();
    /** The next `bankLoaded` of the timeline waits for the renderer's. */
    private _holdNextBankLoaded: boolean = false;
    /** Held `bankLoaded` replies to forward with the renderer's next `bankLoaded`. */
    private _releaseOnLoaded: number = 0;
    /** The last mixer message of each kind, in the order they were last sent. */
    private readonly _mixer: Map<string, AlphaSynthWorkerMessage> = new Map<string, AlphaSynthWorkerMessage>();
    private _portCount: number = 1;
    private _song: AlphaSynthWorkerMessage | null = null;
    private _syncPoints: AlphaSynthWorkerMessage | null = null;
    private _backingTrackDuration: AlphaSynthWorkerMessage | null = null;
    private _range: AlphaSynthWorkerMessage | null = null;
    private _loop: AlphaSynthWorkerMessage | null = null;
    private _eventsFilter: AlphaSynthWorkerMessage | null = null;
    private _line: MediaLine | null = null;
    private _activated: boolean = false;
    private _device: SynthOutputDevice | null = null;
    private _deviceSet: boolean = false;
    /** Counts the device requests, so an application can tell whether a later one arrived meanwhile. */
    private _deviceGeneration: number = 0;

    /**
     * @param hasMedia Whether the player has a media (backing track, external media) whose times
     * arrive as `alphasynth.externalTimeUpdate`; fixed for the player's life.
     * @param sampleRate The sample rate of the timeline's tick↔sample conversion; a renderer
     * reporting in another rate is converted.
     * @param clock The platform clock of this player; it ticks on the calling thread. A host
     * following a media needs one.
     * @param createRenderer Creates the platform's synthesis output; without it nothing but the
     * media is ever heard.
     * @param synthesizerEnabled Whether the synthesizer plays the song initially
     * ({@link setSynthesizerEnabled}); without media the renderer is then created here.
     */
    public constructor(
        hasMedia: boolean,
        sampleRate: number,
        clock: ITickingClock | null,
        createRenderer: (() => ISynthRendererOutput) | null,
        synthesizerEnabled: boolean
    ) {
        this._hasMedia = hasMedia;
        this._mediaAttached = hasMedia;
        this._sampleRate = sampleRate;
        this._clock = clock;
        this._createRenderer = createRenderer;
        this._synthesizerEnabled = synthesizerEnabled;
        this._tickWork = () => {
            this._timeline.tick();
        };
        this._onTick = () => {
            this._queue.enqueue(this._tickWork);
        };
        this._mediaInput = new MediaClockInput(this._timeline, this);
        this._playedInput = createRenderer !== null ? new PlayedFramesClockInput(this._timeline, this) : null;
        this._wallInput =
            clock !== null
                ? new WallClockInput(this._timeline, this, () => {
                      this._onWallCountInEnded();
                  })
                : null;
        if (this._wantsRenderer) {
            this._startRenderer();
            this._startsWithRenderer = !hasMedia;
        }
    }

    /**
     * Whether the media takes part (`isMediaEnabled`); initially `true` for a player with a
     * media. A detached media gets no seeks or play commands and its times are ignored.
     *
     * @internal
     */
    public setMediaAttached(attached: boolean): void {
        this._queue.enqueue(() => {
            this._mediaAttached = attached && this._hasMedia;
            this._selectClock();
        });
    }

    /**
     * Whether the attached media can deliver time (a backing track with audio, an external media
     * with a handler); initially `true`.
     *
     * @internal
     */
    public setMediaPresent(present: boolean): void {
        this._queue.enqueue(() => {
            this._mediaPresent = present;
            this._selectClock();
        });
    }

    /**
     * Whether the synthesizer plays the song. Enabling creates the renderer from the kept sound
     * fonts, mixer state and song; disabling destroys it with its thread and device. Position and
     * play state are kept.
     *
     * @internal
     */
    public setSynthesizerEnabled(enabled: boolean): void {
        if (!enabled && this._startsWithRenderer && !this._queue.isStarted) {
            // the timeline waits for a renderer that is not wanted any more
            this._synthesizerEnabled = false;
            this._startsWithRenderer = false;
            this._destroyRenderer();
            this._tryStart();
            return;
        }
        this._queue.enqueue(() => {
            this._applySynthesizerEnabled(enabled);
        });
    }

    /** The sample rate of the player: the renderer's for synthesized playback without media. */
    public get sampleRate(): number {
        const renderer = this._renderer;
        if (!this._hasMedia && this._rendersSong && renderer !== null) {
            return renderer.sampleRate;
        }
        return this._sampleRate;
    }

    /** Whether the player has a media; fixed for its life. */
    public get hasMedia(): boolean {
        return this._hasMedia;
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
    public get renderer(): ISynthRendererOutput | null {
        return this._renderer;
    }

    /** Whether the renderer plays the song: the synthesizer is enabled and a renderer can be created. */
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
            this._route(msg);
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
        if (this._timeline.clockInput === this._mediaInput) {
            this._sendLine(line);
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
        this.onFramesPlayed = null;
        this._queue.destroy(() => {
            this._clock?.stopTicking();
            this._timeline.destroy();
        });
        this._destroyRenderer();
    }

    public sendToMain(msg: AlphaSynthWorkerMessage): void {
        if (msg.cmd === 'alphasynth.bankInfo') {
            this._onBankKept(msg.bankId);
        } else if (msg.cmd === 'alphasynth.bankLoaded' && this._holdNextBankLoaded) {
            this._holdNextBankLoaded = false;
            return;
        }
        this._forward(msg);
    }

    public scheduleMicrotask(callback: () => void): void {
        this._queue.schedule(callback);
    }

    public scheduleTimeout(callback: () => void): void {
        this._queue.schedule(callback);
    }

    private get _rendersSong(): boolean {
        return this._synthesizerEnabled && this._createRenderer !== null;
    }

    /**
     * Whether a renderer playing the song is to exist: without media from the start, with a
     * media once a sound font is kept (the media is heard meanwhile).
     */
    private get _wantsRenderer(): boolean {
        return this._rendersSong && (!this._hasMedia || this._timeline.loadedBankBuffers.length > 0);
    }

    private _forward(msg: AlphaSynthWorkerMessage): void {
        const onMessage = this._onMessage;
        if (onMessage !== null) {
            onMessage(msg);
        }
    }

    /**
     * Starts the timeline once the player is connected and, for a player started with its
     * renderer, the renderer is ready.
     */
    private _tryStart(): void {
        // first, as it synchronizes with the other thread: the player connects on one, its renderer gets ready on another
        if (this._queue.isStarted || this._onMessage === null || this._destroyed) {
            return;
        }
        const renderer = this._renderer;
        if (this._startsWithRenderer && (!this._rendererReady || renderer === null)) {
            return;
        }
        const sampleRate = this._startsWithRenderer && renderer !== null ? renderer.sampleRate : this._sampleRate;
        this._queue.start(() => {
            this._timeline.init(sampleRate, this, this._targetInput());
            this._applyCountIn();
            this._syncRendererToInput();
        });
    }

    // ─── clock rule ──────────────────────────────────────────────────

    /** The input that moves the timeline by the clock rule. */
    private _targetInput(): ITimelineClockInput {
        const media = this._mediaInput;
        if (this._mediaAttached && (this._mediaPresent || !this._rendersSong)) {
            return media;
        }
        const played = this._playedInput;
        if (
            played !== null &&
            this._rendersSong &&
            this._renderer !== null &&
            (this._rendererHasSound || this._clock === null)
        ) {
            return played;
        }
        const wall = this._wallInput;
        if (wall !== null) {
            return wall;
        }
        return played !== null && this._rendersSong ? played : media;
    }

    /**
     * Applies the clock rule: hands the timeline to the input the facts select, continuing from
     * the current position, and brings the renderer to that input.
     */
    private _selectClock(): void {
        if (this._destroyed || !this._queue.isStarted) {
            return;
        }
        const timeline = this._timeline;
        const current = timeline.clockInput;
        const target = this._targetInput();
        if (target === current) {
            this._joinPending = false;
            this._syncRendererToInput();
            return;
        }
        const wall = this._wallInput;
        const played = this._playedInput;
        const media = this._mediaInput;
        const playing = timeline.isPlaying;
        if (wall !== null && current === wall && playing && wall.isInCountIn) {
            this._joinPending = true;
            return;
        }
        this._joinPending = false;
        let fromMovedWall = false;
        if (wall !== null && current === wall) {
            fromMovedWall = wall.hasMoved;
            wall.detach();
        } else if (current === media) {
            media.pause();
        } else if (played !== null && current === played) {
            if (playing) {
                played.pause();
            } else {
                played.destroy();
            }
        }
        if (target === media) {
            this._line = null;
            timeline.useClockInput(media);
            this._applyCountIn();
            media.setPlaybackSpeed(timeline.playbackSpeed);
            media.seek(timeline.currentTick, timeline.positionSyncMs);
            if (playing) {
                media.play(false);
            }
            this._syncRendererToInput();
        } else if (played !== null && target === played) {
            const fromLine = this._rendererFollowsLine;
            timeline.useClockInput(played);
            this._applyCountIn();
            this._syncRendererToInput();
            played.setPlaybackSpeed(timeline.playbackSpeed);
            if (playing || fromMovedWall || fromLine || current === media) {
                played.seek(timeline.currentTick, timeline.positionSyncMs);
            }
            if (playing) {
                played.play(false);
            }
        } else if (wall !== null && target === wall) {
            timeline.useClockInput(wall);
            this._applyCountIn();
            wall.attach();
            this._syncRendererToInput();
        }
    }

    /** A renderer playing the song follows the media line while the media drives the time, else its own transport. */
    private _syncRendererToInput(): void {
        const renderer = this._renderer;
        if (renderer === null || !this._rendersSong || !this._queue.isStarted) {
            return;
        }
        if (this._timeline.clockInput === this._mediaInput) {
            const line = this._currentLine();
            if (line !== null) {
                this._sendLine(line);
            }
        } else if (this._rendererFollowsLine) {
            this._rendererFollowsLine = false;
            renderer.sendMessage({ cmd: 'alphasynth.followTransport' }, []);
        }
    }

    private _sendLine(line: MediaLine): void {
        const renderer = this._renderer;
        if (renderer !== null && this._rendersSong) {
            this._rendererFollowsLine = true;
            renderer.sendMessage({ cmd: 'alphasynth.mediaLine', line: line }, []);
        }
    }

    /** The timeline counts in only while it is not following a media. */
    private _applyCountIn(): void {
        const volume = this._timeline.clockInput === this._mediaInput ? 0 : this._countInVolume;
        this._timeline.handleMessage({ cmd: 'alphasynth.setCountIn', volume: volume });
    }

    private _onWallCountInEnded(): void {
        if (this._joinPending) {
            this._queue.enqueue(() => {
                this._selectClock();
            });
        }
    }

    private _applySynthesizerEnabled(enabled: boolean): void {
        if (this._destroyed || enabled === this._synthesizerEnabled) {
            return;
        }
        this._synthesizerEnabled = enabled;
        if (this._createRenderer === null) {
            return;
        }
        if (enabled) {
            const renderer = this._renderer;
            if (renderer === null) {
                if (this._wantsRenderer) {
                    this._startRenderer();
                }
            } else {
                // the renderer kept for one-shots plays the song from now on
                this._sendSongState(renderer);
            }
            this._selectClock();
        } else {
            this._selectClock();
            this._destroyRenderer();
        }
    }

    // ─── routing ─────────────────────────────────────────────────────

    /** Routes a message of the player. */
    private _route(msg: AlphaSynthWorkerMessage): void {
        switch (msg.cmd) {
            case 'alphasynth.setVolume':
                this._keepMixer(`${msg.cmd}:${msg.channel}`, msg);
                break;
            case 'alphasynth.setProgram':
                this._keepMixer(`${msg.cmd}:${msg.channel}`, msg);
                break;
            case 'alphasynth.setPan':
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
            case 'alphasynth.setMasterVolume':
            case 'alphasynth.setReverbType':
            case 'alphasynth.setChorusType':
            case 'alphasynth.setInterpolationMode':
            case 'alphasynth.setBankSelectMode':
            case 'alphasynth.setMasterTuning':
            case 'alphasynth.applyTranspositionPitches':
                this._keepMixer(msg.cmd, msg);
                break;
            case 'alphasynth.setPortCount': {
                const grows = msg.count > this._portCount;
                this._portCount = msg.count;
                this._renderer?.sendMessage(msg, []);
                if (grows) {
                    this._resendChannelMixer();
                }
                break;
            }
            case 'alphasynth.setCountIn':
                this._keepMixer(msg.cmd, msg);
                this._countInVolume = msg.volume;
                this._applyCountIn();
                break;
            case 'alphasynth.setLogLevel':
                this._keepMixer(msg.cmd, msg);
                this._timeline.handleMessage(msg);
                break;
            case 'alphasynth.resetChannelStates':
                this._dropChannelStates();
                this._renderer?.sendMessage(msg, []);
                break;
            case 'alphasynth.decodeSamples':
                this._renderer?.sendMessage(msg, []);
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
                // a playing timeline stops first, so its stop reaches the renderer before the song
                this._timeline.handleMessage(msg);
                this._song = msg;
                this._sendSongMessage(msg);
                break;
            case 'alphasynth.setPlaybackRange':
                // the renderer stores what it renders ahead with before the timeline acts on it
                this._range = msg;
                this._sendSongMessage(msg);
                this._timeline.handleMessage(msg);
                break;
            case 'alphasynth.setLoopEnabled':
                this._loop = msg;
                this._sendSongMessage(msg);
                this._timeline.handleMessage(msg);
                break;
            case 'alphasynth.setMidiEventsFilter':
                this._eventsFilter = msg;
                this._sendSongMessage(msg);
                this._timeline.handleMessage(msg);
                break;
            case 'alphasynth.updateSyncPoints':
                this._syncPoints = msg;
                this._sendSongMessage(msg);
                this._timeline.handleMessage(msg);
                break;
            case 'alphasynth.setBackingTrackDuration':
                this._backingTrackDuration = msg;
                this._sendSongMessage(msg);
                this._timeline.handleMessage(msg);
                break;
            case 'alphasynth.exporter.create':
            case 'alphasynth.exporter.render':
            case 'alphasynth.exporter.dispose': {
                const renderer = this._renderer;
                if (renderer !== null && this._rendersSong) {
                    renderer.sendMessage(msg, []);
                } else {
                    this._timeline.handleMessage(msg);
                }
                break;
            }
            case 'alphasynth.destroy':
                this._timeline.handleMessage(msg);
                this._destroyRenderer();
                break;
            default:
                this._timeline.handleMessage(msg);
                break;
        }
    }

    /** Sends a message about the song to a renderer playing it. */
    private _sendSongMessage(msg: AlphaSynthWorkerMessage): void {
        if (this._rendersSong) {
            this._renderer?.sendMessage(msg, []);
        }
    }

    /** Keeps `msg` as the last of its kind (moved behind all others) and sends it to the renderer. */
    private _keepMixer(key: string, msg: AlphaSynthWorkerMessage): void {
        this._mixer.delete(key);
        this._mixer.set(key, msg);
        this._renderer?.sendMessage(msg, []);
    }

    /** Sends the kept volume, program, pan, mute and solo of all channels: a renderer ignores those of channels it does not have. */
    private _resendChannelMixer(): void {
        for (const msg of this._mixer.values()) {
            if (
                msg.cmd === 'alphasynth.setVolume' ||
                msg.cmd === 'alphasynth.setProgram' ||
                msg.cmd === 'alphasynth.setPan' ||
                msg.cmd === 'alphasynth.setMute' ||
                msg.cmd === 'alphasynth.setSolo'
            ) {
                this._renderer?.sendMessage(msg, []);
            }
        }
    }

    /** Forgets the kept program, pan, mute, solo and transposition state, as `resetChannelStates` resets it. */
    private _dropChannelStates(): void {
        const dropped: string[] = [];
        for (const [key, msg] of this._mixer) {
            if (
                msg.cmd === 'alphasynth.setProgram' ||
                msg.cmd === 'alphasynth.setPan' ||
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
        if (renderer === null) {
            if (this._wantsRenderer) {
                this._startRenderer();
                this._queue.enqueue(() => {
                    this._selectClock();
                });
            }
            return;
        }
        const index = this._timeline.loadedBankIds.indexOf(bankId);
        if (index >= 0) {
            const held = this._rendersSong;
            this._sendBank(renderer, bankId, this._timeline.loadedBankBuffers[index], held);
            this._holdNextBankLoaded = held;
        }
    }

    private _sendBank(renderer: ISynthRendererOutput, bankId: number, buffer: ArrayBuffer, held: boolean): void {
        const copy = buffer.slice(0);
        this._pendingBankIds.push(bankId);
        if (held) {
            this._heldBankIds.add(bankId);
        }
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

    /** Creates the renderer and brings it to the kept state: mixer, sound fonts and, playing the song, the song state. */
    private _startRenderer(): ISynthRendererOutput {
        const renderer = this._createRenderer!();
        this._renderer = renderer;
        this._rendererHasSound = false;
        this._rendererFollowsLine = false;
        this._rendererReady = false;
        renderer.onMessage = (msg: AlphaSynthWorkerMessage) => {
            if (msg.cmd === 'alphasynth.ready') {
                if (renderer === this._renderer) {
                    this._rendererReady = true;
                    this._tryStart();
                }
                return;
            }
            this._queue.enqueue(() => {
                this._onRendererMessage(renderer, msg);
            });
        };
        if (this._rendersSong) {
            // following the media's line from the first message on, it does no work on its own transport
            this._syncRendererToInput();
        }
        if (this._portCount > 1) {
            renderer.sendMessage({ cmd: 'alphasynth.setPortCount', count: this._portCount }, []);
        }
        for (const msg of this._mixer.values()) {
            renderer.sendMessage(msg, []);
        }
        const buffers = this._timeline.loadedBankBuffers;
        const ids = this._timeline.loadedBankIds;
        for (let i = 0; i < buffers.length; i++) {
            this._sendBank(renderer, ids[i], buffers[i], false);
        }
        if (this._rendersSong) {
            this._sendSongState(renderer);
        }
        if (this._activated) {
            renderer.activate();
        }
        if (this._deviceSet) {
            this._applyDevice(renderer);
        }
        return renderer;
    }

    /** Sends the kept song state to a renderer that plays the song from now on. */
    private _sendSongState(renderer: ISynthRendererOutput): void {
        if (this._range !== null) {
            renderer.sendMessage(this._range, []);
        }
        if (this._loop !== null) {
            renderer.sendMessage(this._loop, []);
        }
        if (this._eventsFilter !== null) {
            renderer.sendMessage(this._eventsFilter, []);
        }
        if (this._song !== null) {
            renderer.sendMessage(this._song, []);
        }
        if (this._backingTrackDuration !== null) {
            renderer.sendMessage(this._backingTrackDuration, []);
        }
        if (this._syncPoints !== null) {
            renderer.sendMessage(this._syncPoints, []);
        }
        this._syncRendererToInput();
    }

    /**
     * The media's line: the last one published, else the media clock's line now (the clock
     * publishes only on changes).
     */
    private _currentLine(): MediaLine | null {
        if (this._line !== null) {
            return this._line;
        }
        const clock = this._clock;
        if (this._timeline.clockInput === this._mediaInput && clock !== null) {
            return this._mediaInput.mediaClock.line(clock.now());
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
     * Takes a reply of the renderer: played reports go to the timeline while the renderer drives
     * it, `bankInfo` fills the bank-id map, a loaded or removed last sound font applies the clock
     * rule again, export replies go to the player; the rest is consumed.
     */
    private _onRendererMessage(renderer: ISynthRendererOutput, msg: AlphaSynthWorkerMessage): void {
        if (renderer !== this._renderer) {
            return;
        }
        const played = this._playedInput;
        switch (msg.cmd) {
            case 'alphasynth.played':
            case 'alphasynth.countInRendered':
                if (played !== null && this._timeline.clockInput === played) {
                    played.rendererSampleRate = renderer.sampleRate;
                    this._timeline.handleMessage(msg);
                    if (msg.cmd === 'alphasynth.played') {
                        this._reportFramesPlayed(msg.generation, msg.frames);
                    }
                }
                break;
            case 'alphasynth.setOutputLatency':
                if (played !== null) {
                    played.outputLatencyMs = msg.latencyMs;
                }
                break;
            case 'alphasynth.bankInfo':
                this._onRendererBankInfo(renderer, msg.bankId);
                break;
            case 'alphasynth.bankLoaded':
                if (this._releaseOnLoaded > 0) {
                    this._releaseOnLoaded--;
                    this._forward(msg);
                }
                if (!this._rendererHasSound && this._rendererBankIds.size > 0) {
                    this._rendererHasSound = true;
                    // behind the forwarded `bankLoaded`, so what the player sends in reaction reaches the renderer first
                    this._queue.enqueue(() => {
                        this._selectClock();
                    });
                }
                break;
            case 'alphasynth.bankRemoved':
                if (this._rendererHasSound && this._rendererBankIds.size === 0) {
                    this._rendererHasSound = false;
                    this._queue.enqueue(() => {
                        this._selectClock();
                    });
                }
                break;
            case 'alphasynth.soundFontLoadFailed':
                this._onRendererLoadFailed(msg);
                break;
            case 'alphasynth.exporter.created':
            case 'alphasynth.exporter.rendered':
            case 'alphasynth.exporter.error':
                this._forward(msg);
                break;
        }
    }

    /** Every transport command makes the renderer count its played frames from 0 again. */
    private _reportFramesPlayed(generation: number, frames: number): void {
        const counted = generation === this._playedGeneration ? this._playedFrames : 0;
        this._playedGeneration = generation;
        this._playedFrames = frames;
        const onFramesPlayed = this.onFramesPlayed;
        if (onFramesPlayed !== null && frames > counted) {
            onFramesPlayed(frames - counted);
        }
    }

    /** The renderer numbered the oldest pending bank `rendererBankId`. */
    private _onRendererBankInfo(renderer: ISynthRendererOutput, rendererBankId: number): void {
        if (this._pendingBankIds.length === 0) {
            return;
        }
        const bankId = this._pendingBankIds.shift()!;
        const held = this._heldBankIds.has(bankId);
        this._heldBankIds.delete(bankId);
        if (this._removedPendingBankIds.has(bankId)) {
            this._removedPendingBankIds.delete(bankId);
            renderer.sendMessage({ cmd: 'alphasynth.removeBank', bankId: rendererBankId }, []);
        } else {
            this._rendererBankIds.set(bankId, rendererBankId);
            if (held) {
                this._releaseOnLoaded++;
            }
        }
    }

    /** The renderer failed to load the oldest pending bank; a held `bankLoaded` becomes the failure. */
    private _onRendererLoadFailed(msg: AlphaSynthWorkerMessage): void {
        if (this._pendingBankIds.length === 0) {
            return;
        }
        const bankId = this._pendingBankIds.shift()!;
        const held = this._heldBankIds.has(bankId);
        const removed = this._removedPendingBankIds.has(bankId);
        this._heldBankIds.delete(bankId);
        this._removedPendingBankIds.delete(bankId);
        if (held && !removed) {
            this._forward(msg);
        }
    }

    /**
     * Destroys the renderer with its thread, device and parsed sound fonts; `bankLoaded` replies
     * waiting for it reach the player.
     */
    private _destroyRenderer(): void {
        const renderer = this._renderer;
        if (renderer === null) {
            return;
        }
        this._renderer = null;
        renderer.sendMessage({ cmd: 'alphasynth.destroy' }, []);
        renderer.onMessage = null;
        renderer.destroy();
        let held = this._releaseOnLoaded;
        for (const bankId of this._pendingBankIds) {
            if (this._heldBankIds.has(bankId) && !this._removedPendingBankIds.has(bankId)) {
                held++;
            }
        }
        this._releaseOnLoaded = 0;
        this._rendererHasSound = false;
        this._rendererFollowsLine = false;
        this._rendererBankIds.clear();
        this._pendingBankIds.splice(0, this._pendingBankIds.length);
        this._heldBankIds.clear();
        this._removedPendingBankIds.clear();
        if (!this._destroyed) {
            for (let i = 0; i < held; i++) {
                this._forward({ cmd: 'alphasynth.bankLoaded' });
            }
        }
    }
}

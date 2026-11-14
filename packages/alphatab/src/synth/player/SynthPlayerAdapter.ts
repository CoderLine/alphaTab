import { BankSelectMode } from '@coderline/alphasynth/core/core/SynthTypes';
import { ChannelTransposition } from '@coderline/alphasynth/player/ChannelTransposition';
import type { ISynthOutput as ISynthEngineOutput } from '@coderline/alphasynth/player/ISynthOutput';
import { type ILogger as ISynthLogger, Logger as SynthLogger } from '@coderline/alphasynth/player/Logger';
import type { LogLevel as SynthLogLevel } from '@coderline/alphasynth/player/LogLevel';
import { MidiEventTypeCodes } from '@coderline/alphasynth/player/MidiEventTypeCode';
import type { OneShotOptions } from '@coderline/alphasynth/player/OneShotOptions';
import { PlaybackMode } from '@coderline/alphasynth/player/PlaybackMode';
import { PlayerState as SynthPlayerState } from '@coderline/alphasynth/player/PlayerState';
import type { ISynthOutputDevices, SynthOutputDevice } from '@coderline/alphasynth/player/SynthOutputDevice';
import {
    type PlaybackPosition,
    type PlaybackRange as SynthPlaybackRange,
    SynthPlayer
} from '@coderline/alphasynth/player/SynthPlayer';
import {
    EventEmitter,
    EventEmitterOfT,
    type IEventEmitter,
    type IEventEmitterOfT
} from '@coderline/alphatab/EventEmitter';
import { Logger } from '@coderline/alphatab/Logger';
import type { LogLevel } from '@coderline/alphatab/LogLevel';
import type { MidiEventType } from '@coderline/alphatab/midi/MidiEvent';
import type { MidiFile } from '@coderline/alphatab/midi/MidiFile';
import type { Score } from '@coderline/alphatab/model/Score';
import type { BackingTrackSyncPoint, IAlphaSynth } from '@coderline/alphatab/synth/IAlphaSynth';
import type { IBackingTrackSynthOutput } from '@coderline/alphatab/synth/IBackingTrackSynthOutput';
import type { ISynthOutput, ISynthOutputDevice } from '@coderline/alphatab/synth/ISynthOutput';
import { MidiEventsPlayedEventArgs } from '@coderline/alphatab/synth/MidiEventsPlayedEventArgs';
import { PlaybackRange } from '@coderline/alphatab/synth/PlaybackRange';
import { PlaybackRangeChangedEventArgs } from '@coderline/alphatab/synth/PlaybackRangeChangedEventArgs';
import { PlayerState } from '@coderline/alphatab/synth/PlayerState';
import { PlayerStateChangedEventArgs } from '@coderline/alphatab/synth/PlayerStateChangedEventArgs';
import { PositionChangedEventArgs } from '@coderline/alphatab/synth/PositionChangedEventArgs';
import { MediaTimelinePlayerOutput } from '@coderline/alphatab/synth/player/MediaTimelinePlayerOutput';
import { SynthMidiConverter } from '@coderline/alphatab/synth/player/SynthMidiConverter';
import { SynthConstants } from '@coderline/alphatab/synth/SynthConstants';

/**
 * The alphasynth output a {@link SynthPlayerAdapter} runs on: the transport to
 * the synthesis worker, the device selection (empty where the platform has none)
 * and the release of the synthesis thread and audio device. Implemented per
 * platform (web: alphasynth's `WebAudioOutput`; .NET and Android: the managed and
 * Java thread hosts).
 * @internal
 */
export interface ISynthPlayerOutput extends ISynthEngineOutput, ISynthOutputDevices {
    /**
     * Releases the synthesis thread and any audio resources.
     */
    destroy(): void;
}

/**
 * Forwards the alphasynth log of the main thread to alphaTab's {@link Logger}.
 * @internal
 */
export class SynthLoggerBridge implements ISynthLogger {
    public debug(category: string, msg: string): void {
        Logger.debug(category, msg);
    }
    public info(category: string, msg: string): void {
        Logger.info(category, msg);
    }
    public warning(category: string, msg: string): void {
        Logger.warning(category, msg);
    }
    public error(category: string, msg: string): void {
        Logger.error(category, msg);
    }
}

/**
 * An alphasynth output device as alphaTab {@link ISynthOutputDevice}.
 * @internal
 */
export class SynthPlayerOutputDevice implements ISynthOutputDevice {
    public readonly deviceId: string;
    public readonly label: string;
    public readonly isDefault: boolean;

    public constructor(device: SynthOutputDevice) {
        this.deviceId = device.deviceId;
        this.label = device.label;
        this.isDefault = device.isDefault;
    }
}

/**
 * alphaTab's {@link ISynthOutput} for synthesized alphasynth playback: only
 * activation and the device selection are meaningful, the sample transport is
 * internal to alphasynth.
 * @internal
 */
export class SynthPlayerOutputView implements ISynthOutput {
    public readonly ready: IEventEmitter = new EventEmitter(() => true);
    public readonly samplesPlayed: IEventEmitterOfT<number> = new EventEmitterOfT<number>();
    public readonly sampleRequest: IEventEmitter = new EventEmitter();

    private readonly _output: ISynthPlayerOutput;

    public constructor(output: ISynthPlayerOutput) {
        this._output = output;
    }

    public get sampleRate(): number {
        return this._output.sampleRate;
    }

    public open(_bufferTimeInMilliseconds: number): void {}
    public play(): void {}
    public pause(): void {}
    public addSamples(_samples: Float32Array): void {}
    public resetSamples(): void {}

    public destroy(): void {
        this._output.destroy();
    }

    public activate(): void {
        this._output.activate();
    }

    public async enumerateOutputDevices(): Promise<ISynthOutputDevice[]> {
        const devices = await this._output.enumerateOutputDevices();
        const result: ISynthOutputDevice[] = [];
        for (const d of devices) {
            result.push(new SynthPlayerOutputDevice(d));
        }
        return result;
    }

    public async setOutputDevice(device: ISynthOutputDevice | null): Promise<void> {
        await this._output.setOutputDevice(
            device ? { deviceId: device.deviceId, label: device.label, isDefault: device.isDefault } : null
        );
    }

    public async getOutputDevice(): Promise<ISynthOutputDevice | null> {
        const device = await this._output.getOutputDevice();
        return device ? new SynthPlayerOutputDevice(device) : null;
    }
}

/**
 * An {@link IAlphaSynth} on top of alphasynth's {@link SynthPlayer}.
 *
 * Synthesized playback renders through an {@link ISynthPlayerOutput} (on the web a
 * `WebAudioOutput`). With a backing-track output (audio element or external media
 * handler) the player runs in {@link PlaybackMode.ExternalClockOnly}: the media
 * time drives the sequencer and the worker's seeks, loops and stops move the media.
 *
 * One-time MIDI ({@link playOneTimeMidiFile}) plays as a one-shot on top of the
 * song, with the master volume, playback speed, channel volumes and transpositions
 * mirrored here. In synthesized mode it renders on the player's own synthesis
 * thread; with a backing-track output it plays on a separate preview player whose
 * output is created on the first one-shot (with copies of the loaded sound fonts)
 * and released by {@link releaseOneTimeSynthesizer}.
 *
 * State, position and loaded-song info are read from the player's mirrors; the
 * adapter maps them to alphaTab's types and semantics: the end of the count-in
 * re-emits `stateChanged(Playing)`, played events are mapped back to alphaTab
 * event classes.
 * @internal
 */
export class SynthPlayerAdapter implements IAlphaSynth {
    /** alphasynth master volume value for a gain of 1.0 (SysEx 14 bit convention). */
    public static readonly MasterVolumeUnity: number = 16383;

    /**
     * The bank select mode of every alphasynth player and export: track banks are
     * 14-bit (`MidiFileGenerator` writes CC 0 = bank >> 7 and CC 32 = bank & 0x7F).
     */
    public static readonly BankSelect: BankSelectMode = BankSelectMode.Mma;

    private readonly _player: SynthPlayer;
    private readonly _synthOutput: ISynthPlayerOutput;
    private readonly _output: ISynthOutput;
    private readonly _backingTrackOutput: IBackingTrackSynthOutput | null;

    private _midi: SynthMidiConverter | null = null;
    private _bankIds: number[] = [];
    private _destroyed = false;
    private _readyForPlaybackEmitted = false;
    private _backingTrackDuration = -1;

    private _masterVolume = 1;
    private _metronomeVolume = 0;
    private _countInVolume = 0;
    private _playbackSpeed = 1;
    private _midiEventsPlayedFilter: MidiEventType[] = [];
    private readonly _channelVolumes: Map<number, number> = new Map<number, number>();
    private readonly _transposition: ChannelTransposition = new ChannelTransposition();

    private readonly _createPreviewOutput: (() => ISynthPlayerOutput) | null;
    private _previewOutput: ISynthPlayerOutput | null = null;
    private _previewPlayer: SynthPlayer | null = null;
    private _previewBankIds: number[] = [];

    private _loadedMidiInfoSource: PlaybackPosition | null = null;
    private _loadedMidiInfo?: PositionChangedEventArgs;
    private _currentPositionSource: PlaybackPosition | null = null;
    private _currentPosition = new PositionChangedEventArgs(0, 0, 0, 0, false, 120, 120);

    public readonly ready: IEventEmitter;
    public readonly readyForPlayback: IEventEmitter;
    public readonly finished: IEventEmitter = new EventEmitter();
    public readonly soundFontLoaded: IEventEmitter = new EventEmitter();
    public readonly soundFontLoadFailed: IEventEmitterOfT<Error> = new EventEmitterOfT<Error>();
    public readonly midiLoaded: IEventEmitterOfT<PositionChangedEventArgs>;
    public readonly midiLoadFailed: IEventEmitterOfT<Error> = new EventEmitterOfT<Error>();
    public readonly stateChanged: IEventEmitterOfT<PlayerStateChangedEventArgs>;
    public readonly positionChanged: IEventEmitterOfT<PositionChangedEventArgs>;
    public readonly midiEventsPlayed: IEventEmitterOfT<MidiEventsPlayedEventArgs> =
        new EventEmitterOfT<MidiEventsPlayedEventArgs>();
    public readonly playbackRangeChanged: IEventEmitterOfT<PlaybackRangeChangedEventArgs>;

    /**
     * @param synthOutput The transport to the alphasynth synthesis worker. The
     * player connects at once; outputs still starting keep the messages.
     * @param backingTrackOutput Selects external-clock playback following this
     * media output instead of synthesized audio.
     * @param bufferTimeInMilliseconds Passed to `backingTrackOutput.open`.
     * @param replayState Whether a new subscriber of {@link stateChanged},
     * {@link positionChanged} and {@link playbackRangeChanged} is called at once with
     * the current state (not a seek), position and playback range (only when a range
     * is set).
     * @param createPreviewOutput Creates the audio output one-shots play on with a
     * `backingTrackOutput`; without it they are not played in that mode.
     */
    public constructor(
        synthOutput: ISynthPlayerOutput,
        backingTrackOutput: IBackingTrackSynthOutput | null,
        bufferTimeInMilliseconds: number,
        replayState: boolean = false,
        createPreviewOutput: (() => ISynthPlayerOutput) | null = null
    ) {
        this._createPreviewOutput = createPreviewOutput;
        if (!SynthLogger.log) {
            SynthLogger.log = new SynthLoggerBridge();
        }
        this.ready = new EventEmitter(() => this.isReady);
        this.readyForPlayback = new EventEmitter(() => this.isReadyForPlayback);
        this.midiLoaded = new EventEmitterOfT<PositionChangedEventArgs>(() => this.loadedMidiInfo ?? null);
        if (replayState) {
            this.stateChanged = new EventEmitterOfT<PlayerStateChangedEventArgs>(
                () => new PlayerStateChangedEventArgs(this.state, false)
            );
            this.positionChanged = new EventEmitterOfT<PositionChangedEventArgs>(() => this.currentPosition);
            this.playbackRangeChanged = new EventEmitterOfT<PlaybackRangeChangedEventArgs>(() => {
                const range = this.playbackRange;
                return range ? new PlaybackRangeChangedEventArgs(range) : null;
            });
        } else {
            this.stateChanged = new EventEmitterOfT<PlayerStateChangedEventArgs>();
            this.positionChanged = new EventEmitterOfT<PositionChangedEventArgs>();
            this.playbackRangeChanged = new EventEmitterOfT<PlaybackRangeChangedEventArgs>();
        }
        this._synthOutput = synthOutput;
        this._backingTrackOutput = backingTrackOutput;
        if (backingTrackOutput) {
            this._output = backingTrackOutput;
        } else {
            this._output = new SynthPlayerOutputView(synthOutput);
        }
        this._player = new SynthPlayer();
        this._player.setBankSelectMode(SynthPlayerAdapter.BankSelect);
        this._wirePlayerEvents();
        if (backingTrackOutput) {
            this._wireBackingTrackOutput(backingTrackOutput);
            this._player.setPlaybackMode(PlaybackMode.ExternalClockOnly);
            backingTrackOutput.open(bufferTimeInMilliseconds);
        }
        this.logLevel = Logger.logLevel;
        this._player.connect(synthOutput);
    }

    /**
     * The alphasynth player behind this adapter (audio export, diagnostics).
     */
    public get player(): SynthPlayer {
        return this._player;
    }

    /**
     * Whether this player follows a backing-track output instead of rendering synthesized audio.
     */
    public get followsMedia(): boolean {
        return this._backingTrackOutput !== null;
    }

    // ---- state ------------------------------------------------------------

    public get output(): ISynthOutput {
        return this._output;
    }

    public get isReady(): boolean {
        return !this._destroyed && this._player.isReady;
    }

    public get isReadyForPlayback(): boolean {
        return (
            this.isReady &&
            this._player.isMidiLoaded &&
            (this._backingTrackOutput !== null || this._player.numberOfSoundFontsLoaded > 0)
        );
    }

    public get state(): PlayerState {
        return this._player.state === SynthPlayerState.Playing ? PlayerState.Playing : PlayerState.Paused;
    }

    public get logLevel(): LogLevel {
        return this._player.logLevel as number as LogLevel;
    }

    public set logLevel(value: LogLevel) {
        this._player.logLevel = value as number as SynthLogLevel;
    }

    public get masterVolume(): number {
        return this._masterVolume;
    }

    public set masterVolume(value: number) {
        value = Math.max(value, SynthConstants.MinVolume);
        this._masterVolume = value;
        if (this._backingTrackOutput) {
            this._backingTrackOutput.masterVolume = value;
        } else {
            this._player.setMasterVolume(value * SynthPlayerAdapter.MasterVolumeUnity);
        }
    }

    public get metronomeVolume(): number {
        return this._metronomeVolume;
    }

    public set metronomeVolume(value: number) {
        value = Math.max(value, SynthConstants.MinVolume);
        this._metronomeVolume = value;
        this._player.setMetronomeVolume(value);
    }

    public get countInVolume(): number {
        return this._countInVolume;
    }

    public set countInVolume(value: number) {
        value = Math.max(value, SynthConstants.MinVolume);
        this._countInVolume = value;
        this._player.setCountIn(value);
    }

    public get playbackSpeed(): number {
        return this._playbackSpeed;
    }

    public set playbackSpeed(value: number) {
        value = Math.min(Math.max(value, SynthConstants.MinPlaybackSpeed), SynthConstants.MaxPlaybackSpeed);
        this._playbackSpeed = value;
        this._player.setPlaybackSpeed(value);
        if (this._backingTrackOutput) {
            this._backingTrackOutput.playbackRate = value;
            this._player.setExternalRate(value);
        }
    }

    public get midiEventsPlayedFilter(): MidiEventType[] {
        return this._midiEventsPlayedFilter;
    }

    public set midiEventsPlayedFilter(value: MidiEventType[]) {
        this._midiEventsPlayedFilter = value;
        const types = new Int32Array(value.length);
        for (let i = 0; i < value.length; i++) {
            types[i] = value[i] as number;
        }
        this._player.setMidiEventsFilter(MidiEventTypeCodes.buildFilterFromAlphaTabTypes(types));
    }

    public get loadedMidiInfo(): PositionChangedEventArgs | undefined {
        const info = this._player.loadedMidiInfo;
        if (!info) {
            return undefined;
        }
        if (info !== this._loadedMidiInfoSource) {
            this._loadedMidiInfoSource = info;
            this._loadedMidiInfo = SynthPlayerAdapter._toArgs(info);
        }
        return this._loadedMidiInfo;
    }

    public get currentPosition(): PositionChangedEventArgs {
        const p = this._player.currentPosition;
        if (p !== this._currentPositionSource) {
            this._currentPositionSource = p;
            this._currentPosition = SynthPlayerAdapter._toArgs(p);
        }
        return this._currentPosition;
    }

    public get tickPosition(): number {
        return this._player.tickPosition;
    }

    public set tickPosition(value: number) {
        this._player.seek(Math.max(0, value));
    }

    public get timePosition(): number {
        return this._player.timePosition;
    }

    public set timePosition(value: number) {
        this._player.seekTime(Math.max(0, value));
    }

    public get isLooping(): boolean {
        return this._player.isLooping;
    }

    public set isLooping(value: boolean) {
        this._player.isLooping = value;
    }

    public get playbackRange(): PlaybackRange | null {
        return SynthPlayerAdapter._toRange(this._player.playbackRange);
    }

    public set playbackRange(value: PlaybackRange | null) {
        if (value) {
            value.startTick = Math.max(0, value.startTick);
            value.endTick = Math.max(0, value.endTick);
            this._player.playbackRange = { startTick: value.startTick, endTick: value.endTick };
        } else {
            this._player.playbackRange = null;
        }
    }

    // ---- transport --------------------------------------------------------

    public destroy(): void {
        if (this._destroyed) {
            return;
        }
        this._destroyed = true;
        this._releasePreview();
        this._player.destroy();
        this._synthOutput.destroy();
        this._backingTrackOutput?.destroy();
    }

    public play(): boolean {
        this._player.activate();
        const accepted = this._player.play();
        if (accepted && this._backingTrackOutput) {
            this._backingTrackOutput.play();
        }
        return accepted;
    }

    public pause(): void {
        this._player.pause();
        this._backingTrackOutput?.pause();
    }

    public playPause(): void {
        if (this.state !== PlayerState.Paused || !this._player.isMidiLoaded) {
            this.pause();
        } else {
            this.play();
        }
    }

    public stop(): void {
        this._player.stop();
        this._backingTrackOutput?.pause();
    }

    public playOneTimeMidiFile(midi: MidiFile): void {
        let player: SynthPlayer | null = this._player;
        if (this._backingTrackOutput) {
            player = this._ensurePreviewPlayer();
            if (!player) {
                Logger.warning('AlphaSynth', 'One-time playback ignored: no sound font is loaded');
                return;
            }
        }
        const converted = SynthMidiConverter.fromMidiFile(midi);
        player.activate();
        player.playOneShot(
            converted.events,
            converted.tempoMap,
            converted.timeSigMap,
            converted.ticksPerBeat,
            converted.durationTicks,
            converted.portCount,
            this._oneShotOptions()
        );
    }

    /**
     * Releases what one-time playback keeps between calls: the synthesizer on the
     * synthesis thread and, with a backing-track output, the preview player with its
     * output. The next one-time playback creates them again.
     */
    public releaseOneTimeSynthesizer(): void {
        this._player.releaseOneShot();
        this._releasePreview();
    }

    private _oneShotOptions(): OneShotOptions {
        const volumes = new Map<number, number>();
        for (const [channel, volume] of this._channelVolumes) {
            volumes.set(channel, volume);
        }
        const transpositions = new Map<number, number>();
        for (const channel of this._transposition.channels()) {
            transpositions.set(channel, this._transposition.keyShift(channel));
        }
        return {
            masterVolume: this._masterVolume * SynthPlayerAdapter.MasterVolumeUnity,
            playbackSpeed: this._playbackSpeed,
            channelVolumes: volumes,
            channelTranspositions: transpositions
        };
    }

    /**
     * The preview player of backing-track playback, created with copies of the sound
     * fonts the timeline of this adapter keeps; `null` without sound fonts.
     */
    private _ensurePreviewPlayer(): SynthPlayer | null {
        if (this._previewPlayer) {
            return this._previewPlayer;
        }
        const synthOutput = this._synthOutput;
        const create = this._createPreviewOutput;
        if (!(synthOutput instanceof MediaTimelinePlayerOutput) || !create) {
            return null;
        }
        const banks = synthOutput.loadedBankBuffers;
        if (banks.length === 0) {
            return null;
        }
        const output = create();
        const player = new SynthPlayer();
        player.setBankSelectMode(SynthPlayerAdapter.BankSelect);
        player.logLevel = this._player.logLevel;
        player.bankInfo.on(e => {
            this._previewBankIds.push(e.bankId);
        });
        player.connect(output);
        for (const bank of banks) {
            player.loadSoundFont(bank.slice(0));
        }
        this._previewOutput = output;
        this._previewPlayer = player;
        return player;
    }

    private _releasePreview(): void {
        const player = this._previewPlayer;
        if (player) {
            player.destroy();
            this._previewOutput!.destroy();
            this._previewPlayer = null;
            this._previewOutput = null;
            this._previewBankIds = [];
        }
    }

    private _removePreviewBanks(): void {
        const player = this._previewPlayer;
        if (player) {
            for (const id of this._previewBankIds) {
                player.removeSoundBank(id);
            }
            this._previewBankIds = [];
        }
    }

    /**
     * The media of the backing track ended before the song: stops playback
     * without a `finished` event (alphaTab semantics).
     */
    public onExternalMediaEnded(): void {
        this._player.stop();
    }

    // ---- loading ----------------------------------------------------------

    public loadSoundFont(data: Uint8Array, append: boolean): void {
        this.pause();
        if (!append) {
            this._removeSoundBanks();
            this._removePreviewBanks();
        }
        // the player transfers the buffer, never hand out the caller's memory
        const copy = data.slice().buffer as ArrayBuffer;
        this._player.loadSoundFont(copy);
        this._previewPlayer?.loadSoundFont(data.slice().buffer as ArrayBuffer);
    }

    public resetSoundFonts(): void {
        this.stop();
        this._removeSoundBanks();
        this._removePreviewBanks();
        (this.soundFontLoaded as EventEmitter).trigger();
    }

    private _removeSoundBanks(): void {
        for (const id of this._bankIds) {
            this._player.removeSoundBank(id);
        }
        this._bankIds = [];
    }

    public loadMidiFile(midi: MidiFile): void {
        const converted = SynthMidiConverter.fromMidiFile(midi);
        this._midi = converted;
        this._readyForPlaybackEmitted = false;
        this._player.setPortCount(converted.portCount);
        this._player.loadMidi(
            converted.events,
            converted.tempoMap,
            converted.timeSigMap,
            converted.ticksPerBeat,
            converted.durationTicks
        );
        if (this._backingTrackOutput) {
            // backing-track playback needs no sound font
            (this.soundFontLoaded as EventEmitter).trigger();
        }
    }

    public loadBackingTrack(score: Score): void {
        const output = this._backingTrackOutput;
        const backingTrack = score.backingTrack;
        if (output && backingTrack) {
            output.loadBackingTrack(backingTrack);
            this._backingTrackDuration = -1;
            this.timePosition = 0;
        }
    }

    public updateSyncPoints(syncPoints: BackingTrackSyncPoint[]): void {
        if (!this._backingTrackOutput) {
            // synthesized playback follows the sheet timing
            return;
        }
        this._player.updateSyncPoints(SynthMidiConverter.convertSyncPoints(syncPoints));
        this._player.seek(this._player.tickPosition);
    }

    // ---- mixer ------------------------------------------------------------

    public applyTranspositionPitches(transpositionPitches: Map<number, number>): void {
        this._transposition.setSong(transpositionPitches);
        this._player.applyTranspositionPitches(transpositionPitches);
    }

    public setChannelTranspositionPitch(channel: number, semitones: number): void {
        this._transposition.setLive(channel, semitones);
        this._player.setChannelTranspositionPitch(channel, semitones);
    }

    public setChannelMute(channel: number, mute: boolean): void {
        this._player.setMute(channel, mute);
    }

    public resetChannelStates(): void {
        this._transposition.clear();
        this._player.resetChannelStates();
    }

    public setChannelSolo(channel: number, solo: boolean): void {
        this._player.setSolo(channel, solo);
    }

    public setChannelVolume(channel: number, volume: number): void {
        const value = Math.max(volume, SynthConstants.MinVolume);
        this._channelVolumes.set(channel, value);
        this._player.setVolume(channel, value);
    }

    // ---- events -----------------------------------------------------------

    private _wirePlayerEvents(): void {
        const player = this._player;
        // alphasynth emitters with a value provider replay to new subscribers; these replays are skipped
        let wired = false;

        player.ready.on(() => {
            (this.ready as EventEmitter).trigger();
            this._reportReadyForPlayback();
        });

        player.bankInfo.on(e => {
            this._bankIds.push(e.bankId);
        });

        player.bankLoaded.on(() => {
            if (!wired) {
                return;
            }
            (this.soundFontLoaded as EventEmitter).trigger();
            this._readyForPlaybackEmitted = false;
            this._reportReadyForPlayback();
        });

        player.soundFontLoadFailed.on(e => {
            (this.soundFontLoadFailed as EventEmitterOfT<Error>).trigger(new Error(e.message));
        });

        player.midiLoaded.on(() => {
            if (!wired) {
                return;
            }
            (this.midiLoaded as EventEmitterOfT<PositionChangedEventArgs>).trigger(this.loadedMidiInfo!);
            this._reportReadyForPlayback();
        });

        player.midiLoadFailed.on(e => {
            (this.midiLoadFailed as EventEmitterOfT<Error>).trigger(new Error(e.message));
        });

        player.positionChanged.on(() => {
            (this.positionChanged as EventEmitterOfT<PositionChangedEventArgs>).trigger(this.currentPosition);
        });

        player.stateChanged.on(e => {
            if (!wired) {
                return;
            }
            (this.stateChanged as EventEmitterOfT<PlayerStateChangedEventArgs>).trigger(
                new PlayerStateChangedEventArgs(
                    e.state === SynthPlayerState.Playing ? PlayerState.Playing : PlayerState.Paused,
                    e.stopped
                )
            );
        });

        player.countInFinished.on(() => {
            // alphaTab re-enters the playing state when the count-in ends
            if (player.state === SynthPlayerState.Playing) {
                (this.stateChanged as EventEmitterOfT<PlayerStateChangedEventArgs>).trigger(
                    new PlayerStateChangedEventArgs(PlayerState.Playing, false)
                );
            }
        });

        player.playbackEnded.on(() => {
            (this.finished as EventEmitter).trigger();
        });

        player.midiEventsPlayed.on(events => {
            const midi = this._midi;
            if (!midi) {
                return;
            }
            const mapped = midi.toAlphaTabEvents(events);
            if (mapped.length > 0) {
                (this.midiEventsPlayed as EventEmitterOfT<MidiEventsPlayedEventArgs>).trigger(
                    new MidiEventsPlayedEventArgs(mapped)
                );
            }
        });

        player.playbackRangeChanged.on(e => {
            if (!wired) {
                return;
            }
            (this.playbackRangeChanged as EventEmitterOfT<PlaybackRangeChangedEventArgs>).trigger(
                new PlaybackRangeChangedEventArgs(SynthPlayerAdapter._toRange(e.playbackRange))
            );
        });

        wired = true;
    }

    private _wireBackingTrackOutput(output: IBackingTrackSynthOutput): void {
        const player = this._player;
        output.timeUpdate.on(timeMs => {
            const duration = output.backingTrackDuration;
            if (duration > 0 && duration !== this._backingTrackDuration) {
                this._backingTrackDuration = duration;
                player.setBackingTrackDuration(duration);
            }
            player.updateExternalTime(timeMs);
        });
        player.externalSeekRequested.on(e => {
            output.seekTo(e.timeMs);
        });
        let wired = false;
        player.stateChanged.on(e => {
            // a finish or stop decided by the worker also stops the media
            if (wired && e.state !== SynthPlayerState.Playing) {
                output.pause();
            }
        });
        wired = true;
    }

    private _reportReadyForPlayback(): void {
        if (this.isReadyForPlayback && !this._readyForPlaybackEmitted) {
            this._readyForPlaybackEmitted = true;
            (this.readyForPlayback as EventEmitter).trigger();
        }
    }

    private static _toRange(range: SynthPlaybackRange | null): PlaybackRange | null {
        if (!range) {
            return null;
        }
        const mapped = new PlaybackRange();
        mapped.startTick = range.startTick;
        mapped.endTick = range.endTick;
        return mapped;
    }

    private static _toArgs(p: PlaybackPosition): PositionChangedEventArgs {
        return new PositionChangedEventArgs(
            p.currentTime,
            p.endTime,
            p.currentTick,
            p.endTick,
            p.isSeek,
            p.originalTempo,
            p.modifiedTempo
        );
    }
}

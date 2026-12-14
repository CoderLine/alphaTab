import type { AlphaTabApiBase } from '@coderline/alphatab/AlphaTabApiBase';
import { EventEmitterOfT, type IEventEmitterOfT } from '@coderline/alphatab/EventEmitter';
import type { Score } from '@coderline/alphatab/model/Score';
import type { Track } from '@coderline/alphatab/model/Track';
import type { PlaybackRange } from '@coderline/alphatab/synth/PlaybackRange';
import type { PlayerState } from '@coderline/alphatab/synth/PlayerState';
import { PositionChangedEventArgs } from '@coderline/alphatab/synth/PositionChangedEventArgs';

/**
 * The values of an {@link AlphaTabState}, as its {@link AlphaTabState.changed} event names them.
 * @since 1.10.0
 * @public
 */
export enum AlphaTabStateProperty {
    /**
     * {@link AlphaTabState.score}
     */
    Score = 0,
    /**
     * {@link AlphaTabState.playerState}
     */
    PlayerState = 1,
    /**
     * {@link AlphaTabState.isReadyForPlayback}
     */
    IsReadyForPlayback = 2,
    /**
     * {@link AlphaTabState.position}
     */
    Position = 3,
    /**
     * {@link AlphaTabState.error}
     */
    Error = 4,
    /**
     * {@link AlphaTabState.playbackRange}
     */
    PlaybackRange = 5,
    /**
     * {@link AlphaTabState.tracks}
     */
    Tracks = 6,
    /**
     * {@link AlphaTabState.isRendering}
     */
    IsRendering = 7
}

/**
 * The observable state of an alphaTab API object, for data binding in UI frameworks: the loaded score and the
 * rendered tracks, whether a render runs, the player state, position and playback range, the readiness for playback
 * and the latest error.
 * @remarks
 * The values follow the events of the API object, which creates its state before anyone else can subscribe to its
 * events, so the handlers of an app read the state of the event they handle. Everything not covered here is
 * available on the API object.
 *
 * The .NET controls (WPF, WinForms, Avalonia, MAUI) and the Android controls (View and Compose) expose it; the web API
 * object does not in 1.x, where the events of the API object carry the same values.
 * @since 1.10.0
 * @partial
 * @public
 */
export class AlphaTabState {
    private _score: Score | null;
    private _playerState: PlayerState;
    private _isReadyForPlayback: boolean;
    private _position: PositionChangedEventArgs = new PositionChangedEventArgs(0, 0, 0, 0, false, 120, 120);
    private _error: Error | null = null;
    private _playbackRange: PlaybackRange | null = null;
    private _tracks: Track[];
    private _isRendering: boolean = false;
    private readonly _changed: EventEmitterOfT<AlphaTabStateProperty> = new EventEmitterOfT<AlphaTabStateProperty>();

    private constructor(score: Score | null, tracks: Track[], playerState: PlayerState, isReadyForPlayback: boolean) {
        this._score = score;
        this._tracks = tracks;
        this._playerState = playerState;
        this._isReadyForPlayback = isReadyForPlayback;
    }

    /**
     * Creates the state of `api` and subscribes it to the events of the API object. Called before anything else
     * subscribes to them.
     * @internal
     */
    public static create<TSettings>(api: AlphaTabApiBase<TSettings>): AlphaTabState {
        const state = new AlphaTabState(api.score, api.tracks, api.playerState, api.isReadyForPlayback);
        api.scoreLoaded.on(score => {
            state._setScore(score);
            state._setError(null);
        });
        api.playerStateChanged.on(e => {
            state._setPlayerState(e.state);
        });
        api.playerPositionChanged.on(e => {
            state._setPosition(e);
        });
        api.error.on(e => {
            state._setError(e);
        });
        api.midiLoad.on(_ => {
            state._setReadyForPlayback(api.isReadyForPlayback);
        });
        api.midiLoaded.on(e => {
            state._setReadyForPlayback(api.isReadyForPlayback);
            state._setPosition(e);
        });
        api.playbackRangeChanged.on(e => {
            state._setPlaybackRange(e.playbackRange);
        });
        api.renderStarted.on(resize => {
            if (!resize) {
                state._setTracks(api.tracks);
            }
            state._setRendering(true);
        });
        api.postRenderFinished.on(() => {
            state._setRendering(false);
        });
        api.soundFontLoaded.on(() => {
            state._setReadyForPlayback(api.isReadyForPlayback);
        });
        api.playerReady.on(() => {
            state._setReadyForPlayback(api.isReadyForPlayback);
        });
        return state;
    }

    /**
     * Raised after a value changed, with the property naming the value.
     */
    public get changed(): IEventEmitterOfT<AlphaTabStateProperty> {
        return this._changed;
    }

    /**
     * The loaded score, `null` before the first load.
     */
    public get score(): Score | null {
        return this._score;
    }

    /**
     * Whether the player plays or is paused.
     */
    public get playerState(): PlayerState {
        return this._playerState;
    }

    /**
     * Whether the sound font and the song are loaded, so that playback can start.
     */
    public get isReadyForPlayback(): boolean {
        return this._isReadyForPlayback;
    }

    /**
     * The tracks being rendered, empty before the first render. They change when a render starts that is not a
     * resize, and only if other tracks are rendered.
     */
    public get tracks(): Track[] {
        return this._tracks;
    }

    /**
     * Whether a render runs: from its start until all its parts are rendered (`postRenderFinished`).
     */
    public get isRendering(): boolean {
        return this._isRendering;
    }

    /**
     * The latest playback position the player reported, at the start (tick and time 0) before the first one. When a
     * song is loaded it is the start of that song, with its end time and end tick. It changes many times per second
     * while playing.
     */
    public get position(): PositionChangedEventArgs {
        return this._position;
    }

    /**
     * The range of the song the player is limited to, `null` for the whole song.
     */
    public get playbackRange(): PlaybackRange | null {
        return this._playbackRange;
    }

    /**
     * The latest error of loading, rendering or playback; `null` again after a score loads.
     */
    public get error(): Error | null {
        return this._error;
    }

    private _setScore(value: Score | null): void {
        if (this._score !== value) {
            this._score = value;
            this._raise(AlphaTabStateProperty.Score);
        }
    }

    private _setPlayerState(value: PlayerState): void {
        if (this._playerState !== value) {
            this._playerState = value;
            this._raise(AlphaTabStateProperty.PlayerState);
        }
    }

    private _setReadyForPlayback(value: boolean): void {
        if (this._isReadyForPlayback !== value) {
            this._isReadyForPlayback = value;
            this._raise(AlphaTabStateProperty.IsReadyForPlayback);
        }
    }

    private _setPosition(value: PositionChangedEventArgs): void {
        if (this._position !== value) {
            this._position = value;
            this._raise(AlphaTabStateProperty.Position);
        }
    }

    private _setError(value: Error | null): void {
        if (this._error !== value) {
            this._error = value;
            this._raise(AlphaTabStateProperty.Error);
        }
    }

    private _setPlaybackRange(value: PlaybackRange | null): void {
        if (this._playbackRange !== value) {
            this._playbackRange = value;
            this._raise(AlphaTabStateProperty.PlaybackRange);
        }
    }

    private _setTracks(value: Track[]): void {
        if (!AlphaTabState._sameTracks(this._tracks, value)) {
            this._tracks = value;
            this._raise(AlphaTabStateProperty.Tracks);
        }
    }

    private static _sameTracks(a: Track[], b: Track[]): boolean {
        if (a.length !== b.length) {
            return false;
        }
        for (let i = 0; i < a.length; i++) {
            if (a[i] !== b[i]) {
                return false;
            }
        }
        return true;
    }

    private _setRendering(value: boolean): void {
        if (this._isRendering !== value) {
            this._isRendering = value;
            this._raise(AlphaTabStateProperty.IsRendering);
        }
    }

    private _raise(property: AlphaTabStateProperty): void {
        this._changed.trigger(property);
    }
}

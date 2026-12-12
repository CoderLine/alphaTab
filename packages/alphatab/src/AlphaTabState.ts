import type { AlphaTabEngine } from '@coderline/alphatab/AlphaTabEngine';
import { EventEmitterOfT, type IEventEmitterOfT } from '@coderline/alphatab/EventEmitter';
import type { Score } from '@coderline/alphatab/model/Score';
import type { PlayerState } from '@coderline/alphatab/synth/PlayerState';
import type { PositionChangedEventArgs } from '@coderline/alphatab/synth/PositionChangedEventArgs';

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
    Error = 4
}

/**
 * The observable state of an alphaTab engine, for data binding in UI frameworks: the loaded score, the player state
 * and position, the readiness for playback and the latest error.
 * @remarks
 * The values follow the events of the engine. The engine creates its state before anyone else can subscribe to its
 * events, so the handlers of an app read the state of the event they handle. Everything not covered here is
 * available on the API object.
 * @since 1.10.0
 * @public
 */
export class AlphaTabState {
    private _score: Score | null;
    private _playerState: PlayerState;
    private _isReadyForPlayback: boolean;
    private _position: PositionChangedEventArgs | null = null;
    private _error: Error | null = null;

    /**
     * Raised after a value changed, with the property naming the value.
     */
    public readonly changed: IEventEmitterOfT<AlphaTabStateProperty> = new EventEmitterOfT<AlphaTabStateProperty>();

    private constructor(score: Score | null, playerState: PlayerState, isReadyForPlayback: boolean) {
        this._score = score;
        this._playerState = playerState;
        this._isReadyForPlayback = isReadyForPlayback;
    }

    /**
     * Creates the state of `engine` and subscribes it to the events of the engine. Called before anything else
     * subscribes to them.
     * @internal
     */
    public static create<TSettings>(engine: AlphaTabEngine<TSettings>): AlphaTabState {
        const state = new AlphaTabState(engine.score, engine.playerState, engine.isReadyForPlayback);
        engine.scoreLoaded.on(score => {
            state._setScore(score);
            state._setError(null);
        });
        engine.playerStateChanged.on(e => {
            state._setPlayerState(e.state);
        });
        engine.playerPositionChanged.on(e => {
            state._setPosition(e);
        });
        engine.error.on(e => {
            state._setError(e);
        });
        engine.midiLoad.on(_ => {
            state._setReadyForPlayback(engine.isReadyForPlayback);
        });
        engine.midiLoaded.on(_ => {
            state._setReadyForPlayback(engine.isReadyForPlayback);
        });
        engine.soundFontLoaded.on(() => {
            state._setReadyForPlayback(engine.isReadyForPlayback);
        });
        engine.playerReady.on(() => {
            state._setReadyForPlayback(engine.isReadyForPlayback);
        });
        return state;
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
     * The latest playback position the player reported, starting with its position when the engine was created.
     * It changes many times per second while playing.
     */
    public get position(): PositionChangedEventArgs | null {
        return this._position;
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

    private _setPosition(value: PositionChangedEventArgs | null): void {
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

    private _raise(property: AlphaTabStateProperty): void {
        (this.changed as EventEmitterOfT<AlphaTabStateProperty>).trigger(property);
    }
}

import type { AlphaTabApiBase } from '@coderline/alphatab/AlphaTabApiBase';
import { AlphaTabError, AlphaTabErrorType } from '@coderline/alphatab/AlphaTabError';
import type { AlphaTabSource } from '@coderline/alphatab/AlphaTabSource';
import type { Score } from '@coderline/alphatab/model/Score';
import { TrackSelection } from '@coderline/alphatab/TrackSelection';

/**
 * Applies the source and the track selection of a control to an API object: a new source loads, a change of the
 * tracks only renders the displayed score again (also one the app loaded through the API object), and an unchanged
 * combination does nothing. `null` keeps the displayed score and the source applied last, so passing that source
 * again later loads nothing.
 * @remarks
 * The calls of one UI turn apply together once the platform runs its deferred UI work: the tracks of the last call
 * and the last source other than `null`. A load renders the tracks applied last once it completes, as long as no
 * other request superseded it. Errors reach the error event of the API object.
 * @param <TSettings> The settings type of the API object.
 * @internal
 */
export class SourceApplier<TSettings> {
    private readonly _api: AlphaTabApiBase<TSettings>;
    private _hasApplied: boolean = false;
    private _source: AlphaTabSource | null = null;
    private _tracks: TrackSelection = TrackSelection.first;
    private _pendingSource: AlphaTabSource | null = null;
    private _pendingTracks: TrackSelection = TrackSelection.first;
    private _isApplyPending: boolean = false;
    private _sourceLoadGeneration: number = -1;
    private _sourceScore: Score | null = null;

    public constructor(api: AlphaTabApiBase<TSettings>) {
        this._api = api;
    }

    /**
     * The last applied source other than `null`, `null` before the first one.
     */
    public get source(): AlphaTabSource | null {
        return this._source;
    }

    /**
     * The source applied last if the displayed score is the one it loaded, `null` otherwise (e.g. after the app
     * loaded another score through the API object).
     */
    public get displayedSource(): AlphaTabSource | null {
        const score = this._api.score;
        return score !== null && score === this._sourceScore ? this._source : null;
    }

    /**
     * The tracks applied last.
     */
    public get tracks(): TrackSelection {
        return this._tracks;
    }

    public apply(source: AlphaTabSource | null, tracks: TrackSelection): void {
        if (source) {
            this._pendingSource = source;
        }
        this._pendingTracks = tracks;
        if (this._isApplyPending) {
            return;
        }
        this._isApplyPending = true;
        this._api.platform.beginInvoke(() => {
            this._applyPending();
        });
    }

    private _applyPending(): void {
        const source = this._pendingSource;
        const tracks = this._pendingTracks;
        this._pendingSource = null;
        this._isApplyPending = false;

        const isSameSource = this._hasApplied && (!source || (this._source !== null && this._source.isSameAs(source)));
        const tracksChanged = !this._hasApplied || !this._tracks.isSameAs(tracks);
        this._hasApplied = true;
        if (source) {
            this._source = source;
        }
        this._tracks = tracks;

        if (!isSameSource) {
            if (source) {
                this._load(source);
            }
            return;
        }

        const score = this._api.score;
        if (tracksChanged && score && !this._isOwnLoadPending()) {
            this._api.renderScore(score, tracks.resolve(score));
        }
    }

    private _isOwnLoadPending(): boolean {
        return this._api.isLoadPending && this._api.loadGeneration === this._sourceLoadGeneration;
    }

    private _load(source: AlphaTabSource): void {
        const accepted = this._api.loadSource(source, score => {
            this._sourceScore = score;
            return this._tracks.resolve(score);
        });
        if (!accepted) {
            this._api.onError(
                new AlphaTabError(AlphaTabErrorType.General, `The source ${source.toString()} is not supported here.`)
            );
        } else if (this._api.isLoadPending) {
            this._sourceLoadGeneration = this._api.loadGeneration;
        }
    }
}

import type { Score } from '@coderline/alphatab/model/Score';
import type { Track } from '@coderline/alphatab/model/Track';

/**
 * The tracks of the score a control renders. Selections are compared by value ({@link isSameAs}): passing an equal
 * selection again does not render again.
 * @since 1.10.0
 * @partial
 * @public
 */
export class TrackSelection {
    /**
     * The first track of the score.
     */
    public static readonly first: TrackSelection = new TrackSelection(false, []);

    /**
     * All tracks of the score.
     */
    public static readonly all: TrackSelection = new TrackSelection(true, []);

    /**
     * Whether this selection renders all tracks.
     */
    public readonly isAll: boolean;

    /**
     * The track indexes of this selection, empty for {@link first} and {@link all}. The array must not be changed.
     */
    public readonly trackIndexes: number[];

    private constructor(isAll: boolean, trackIndexes: number[]) {
        this.isAll = isAll;
        this.trackIndexes = trackIndexes;
    }

    /**
     * The tracks with the given indexes (`Track.index`), in the given order. Indexes outside the score are ignored;
     * no index, or none inside the score, renders the first track.
     * @param indexes The track indexes.
     */
    public static indexes(indexes: number[]): TrackSelection {
        return indexes.length === 0 ? TrackSelection.first : new TrackSelection(false, indexes.slice());
    }

    /**
     * The given tracks, e.g. tracks picked from `Score.tracks`: the selection of their indexes, so it applies to every
     * score with tracks at these indexes. No track renders the first track.
     * @param tracks The tracks.
     */
    public static tracks(tracks: Track[]): TrackSelection {
        const indexes: number[] = [];
        for (const track of tracks) {
            indexes.push(track.index);
        }
        return TrackSelection.indexes(indexes);
    }

    /**
     * Whether this selection and `other` select the same tracks of every score.
     * @param other The selection to compare with.
     */
    public isSameAs(other: TrackSelection | null): boolean {
        if (!other || other.isAll !== this.isAll || other.trackIndexes.length !== this.trackIndexes.length) {
            return false;
        }
        for (let i = 0; i < this.trackIndexes.length; i++) {
            if (this.trackIndexes[i] !== other.trackIndexes[i]) {
                return false;
            }
        }
        return true;
    }

    /**
     * The indexes of the tracks of `score` this selection renders, empty only for a score without tracks.
     * @param score The score to select the tracks of.
     */
    public resolve(score: Score): number[] {
        const count = score.tracks.length;
        const resolved: number[] = [];
        if (this.isAll) {
            for (let i = 0; i < count; i++) {
                resolved.push(i);
            }
            return resolved;
        }
        for (const index of this.trackIndexes) {
            if (index >= 0 && index < count) {
                resolved.push(index);
            }
        }
        if (resolved.length === 0 && count > 0) {
            resolved.push(0);
        }
        return resolved;
    }

    public toString(): string {
        if (this.isAll) {
            return 'all';
        }
        return this.trackIndexes.length === 0 ? 'first' : this.trackIndexes.join(',');
    }
}

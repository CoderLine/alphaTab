import type { IEventEmitterOfT } from '@coderline/alphatab/EventEmitter';
import type { BackingTrack } from '@coderline/alphatab/model/BackingTrack';
import type { ISynthOutput } from '@coderline/alphatab/synth/ISynthOutput';

/**
 * A synth output for playing backing tracks.
 * @public
 */
export interface IBackingTrackSynthOutput extends ISynthOutput {
    /**
     * An event fired when the playback time changes. The time is in absolute milliseconds of the media
     * (media time): the sync points map it to the song tick; a jump away from the expected time is a seek.
     */
    readonly timeUpdate: IEventEmitterOfT<number>;
    /**
     * The total duration of the backing track in milliseconds.
     */
    readonly backingTrackDuration: number;
    /**
     * The playback rate at which the output should playback.
     */
    playbackRate: number;
    /**
     * The volume at which the output should play (0-1)
     */
    masterVolume: number;
    /**
     * Instructs the output to seek to the given time position.
     * @param time The absolute time in milliseconds of the media (media time): the song position mapped
     * through the sync points, not the song's own time.
     */
    seekTo(time: number): void;

    /**
     * Instructs the output to load the given backing track.
     * @param backingTrack The backing track to load.
     */
    loadBackingTrack(backingTrack: BackingTrack): void;
}

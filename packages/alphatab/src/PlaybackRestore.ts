import type { AlphaTabApiBase } from '@coderline/alphatab/AlphaTabApiBase';
import { PlaybackRange } from '@coderline/alphatab/synth/PlaybackRange';

/**
 * The playback state a control keeps for the engine it creates again, e.g. after a process death: the position,
 * the playback range, looping and the speed. Playback itself never resumes.
 * @internal
 */
export class PlaybackRestore {
    /**
     * The playback position in midi ticks.
     */
    public tickPosition: number = 0;

    /**
     * The start of the playback range in midi ticks, or -1 without range.
     */
    public rangeStartTick: number = -1;

    /**
     * The end of the playback range in midi ticks.
     */
    public rangeEndTick: number = -1;

    public isLooping: boolean = false;
    public playbackSpeed: number = 1;

    /**
     * The playback state of `api` now.
     */
    public static capture<TSettings>(api: AlphaTabApiBase<TSettings>): PlaybackRestore {
        const restore = new PlaybackRestore();
        restore.tickPosition = api.tickPosition;
        const range = api.playbackRange;
        if (range) {
            restore.rangeStartTick = range.startTick;
            restore.rangeEndTick = range.endTick;
        }
        restore.isLooping = api.isLooping;
        restore.playbackSpeed = api.playbackSpeed;
        return restore;
    }

    /**
     * Applies looping and the speed to `api` now, and the position and the playback range once the next song is
     * loaded (`midiLoaded`). A song loaded before is not the one this state belongs to.
     */
    public applyTo<TSettings>(api: AlphaTabApiBase<TSettings>): void {
        this.applyLoopingAndSpeedTo(api);
        let unsubscribe: (() => void) | null = null;
        // midiLoaded replays the song loaded before while unsubscribe is still null
        unsubscribe = api.midiLoaded.on(_ => {
            if (unsubscribe === null) {
                return;
            }
            unsubscribe!();
            if (this.rangeStartTick >= 0) {
                const range = new PlaybackRange();
                range.startTick = this.rangeStartTick;
                range.endTick = this.rangeEndTick;
                api.playbackRange = range;
            }
            api.tickPosition = this.tickPosition;
        });
    }

    /**
     * Applies looping and the speed to `api` now, without the position and the playback range, which belong to the
     * song this state was captured with.
     */
    public applyLoopingAndSpeedTo<TSettings>(api: AlphaTabApiBase<TSettings>): void {
        api.isLooping = this.isLooping;
        api.playbackSpeed = this.playbackSpeed;
    }
}

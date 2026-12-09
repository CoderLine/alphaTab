import type { MidiSequencer } from '@coderline/alphasynth/player/MidiSequencer';

/**
 * Renders a song along its sync points: a clock in media ("sync") milliseconds that steps once
 * per rendered block and sets the sequencer's speed for the block so the song position reaches
 * the song time the sync points assign to the block's end. Used by the audio export with
 * `useSyncPoints` and by the {@link SynthWorkerHandler} on its own transport.
 *
 * Allocation-free; the sequencer holds the sync points.
 *
 * @internal
 */
export class SyncPointClock {
    /** The media time of the next rendered block's start, in milliseconds. */
    public timeMs: number = 0;

    /** Places the clock at the media time of song sample `songSample` of `sequencer`. */
    public resetToSample(sequencer: MidiSequencer, songSample: number, sampleRate: number): void {
        this.timeMs = sequencer.synthTimeToSyncTimeMs((songSample / sampleRate) * 1000);
    }

    /**
     * Sets the speed of `sequencer` for the next block and moves the clock by `stepMs` of media
     * time. The block renders `blockMs` song milliseconds at speed 1.
     */
    public step(sequencer: MidiSequencer, sampleRate: number, stepMs: number, blockMs: number): void {
        const songNowMs = (sequencer.currentSample / sampleRate) * 1000;
        const songNextMs = sequencer.syncTimeToSynthTimeMs(this.timeMs + stepMs);
        sequencer.setPlaybackSpeed((songNextMs - songNowMs) / blockMs);
        this.timeMs += stepMs;
    }
}

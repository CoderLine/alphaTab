/**
 * State machine for the metronome count-in sequence.
 *
 * Tracks how many beats remain in the count-in without owning the beat clock.
 * `MetronomeGenerator` calls `onBeatTriggered` each time it fires a click
 * during count-in, decrementing the remaining-beat counter. The count-in
 * automatically transitions to `Finished` after the last beat.
 *
 * Lifecycle:
 * 1. Call `start(bars, beatsPerBar)` to arm the count-in.
 * 2. `MetronomeGenerator.processBlock` fires beats and calls `onBeatTriggered`.
 * 3. After all beats have fired, `isActive()` returns false and `isFinished()` returns true.
 * 4. Call `reset()` to return to idle state.
 */

/**
 * Internal state of the count-in sequence.
 *
 * @internal
 */
enum CountInState {
    Idle = 0,
    Active = 1,
    Finished = 2
}

/**
 * @internal
 */
export class CountInController {
    private _state: CountInState = CountInState.Idle;
    private _beatsRemaining: number = 0;

    /** Number of beats that have not yet fired. Zero when inactive. */
    get beatsRemaining(): number {
        return this._beatsRemaining;
    }

    /**
     * Arms the count-in for `bars` complete bars at the given time signature.
     *
     * Transitions the controller to Active and sets `beatsRemaining` to
     * `bars × beatsPerBar`. Calling `start` while already active restarts
     * the count-in from the beginning.
     *
     * @param bars        Number of bars to count in. Must be > 0.
     * @param beatsPerBar Time-signature numerator (beats per bar). Must be > 0.
     */
    start(bars: number, beatsPerBar: number): void {
        if (bars <= 0) {
            throw new Error('CountIn: bad bars');
        }
        if (beatsPerBar <= 0) {
            throw new Error('CountIn: bad beatsPerBar');
        }
        this._beatsRemaining = bars * beatsPerBar;
        this._state = this._beatsRemaining > 0 ? CountInState.Active : CountInState.Idle;
    }

    /**
     * Called by `MetronomeGenerator` each time a beat fires during count-in.
     *
     * Decrements `beatsRemaining` and transitions to Finished when the last
     * beat has been consumed. Safe to call when inactive (no-op).
     */
    onBeatTriggered(): void {
        if (this._state !== CountInState.Active) {
            return;
        }
        this._beatsRemaining--;
        if (this._beatsRemaining <= 0) {
            this._beatsRemaining = 0;
            this._state = CountInState.Finished;
        }
    }

    /** True while the count-in is running (beats still remain). */
    isActive(): boolean {
        return this._state === CountInState.Active;
    }

    /** True after all count-in beats have fired. Cleared by `reset()`. */
    isFinished(): boolean {
        return this._state === CountInState.Finished;
    }

    /**
     * Returns to the idle state and clears `beatsRemaining`.
     * Safe to call at any time, including when already idle.
     */
    reset(): void {
        this._state = CountInState.Idle;
        this._beatsRemaining = 0;
    }
}

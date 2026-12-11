/**
 * Argument passed to {@link SynthPlayer.soundFontLoadFailed} and
 * {@link SynthPlayer.midiLoadFailed} listeners. Carries the underlying
 * Error message text from the worker. Shared shape so future fields
 * (error code, recoverable flag) can be added in one place.
 *
 * @internal
 */
export class LoadFailedEventArgs {
    /** Underlying error message from the worker. */
    public readonly message: string;

    public constructor(message: string) {
        this.message = message;
    }
}

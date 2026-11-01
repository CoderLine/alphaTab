/**
 * Web-only abstraction over an external media element (typically an
 * `HTMLAudioElement` or `HTMLVideoElement`) that drives synth position in
 * {@link @coderline/alphasynth!PlaybackMode.ExternalClockOnly}.
 *
 * The transpiled player layer does not see this interface — it deals in
 * numeric rate and millisecond timestamps. Hosts implement this interface
 * (directly or via {@link ExternalMediaBridge}) so the webaudio package
 * can route `play`/`pause`/`seek`/rate calls to the media element.
 */
export interface IExternalMediaHandler {
    /** Begin playback of the external media. */
    play(): void;

    /** Pause playback without clearing the current time. */
    pause(): void;

    /** Seek the external media to `timeMs`. */
    seek(timeMs: number): void;

    /**
     * Set the external media's playback rate (1.0 = unity). The browser's
     * `HTMLMediaElement.playbackRate` is the natural backing.
     */
    setRate(rate: number): void;

    /** Current external-media time in ms. */
    readonly currentTimeMs: number;

    /** Duration of the external media in ms (Infinity for live streams). */
    readonly durationMs: number;
}

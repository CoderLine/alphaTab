/**
 * Holds information about the backing track which can be played instead of synthesized audio.
 * @json
 * @json_strict
 * @public
 */
export class BackingTrack {

    /**
     * The data of the raw audio file to be used for playback.
     * @json_ignore
     */
    public rawAudioFile: Uint8Array | undefined;

    /**
     * The path of the audio file the backing track was embedded from, as recorded by the application
     * that embedded it. Empty if unknown.
     * @remarks
     * alphaTab does not read the file at this path. Guitar Pro offers to turn the embedded audio into a
     * linked audio file only when this path is set.
     * @since 1.10.0
     */
    public originalFilePath: string = '';
}

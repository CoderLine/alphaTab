/**
 * @internal
 */
export class SynthConstants {
    public static readonly MinVolume: number = 0;
    public static readonly MinPlaybackSpeed: number = 0.125;
    public static readonly MaxPlaybackSpeed: number = 8;
    public static readonly PercussionChannel: number = 9;

    /**
     * The Midi Pitch bend message is a 15-bit value
     */
    public static readonly MaxPitchWheel: number = 0x4000;

    /**
     * The Midi 2.0 Pitch bend message is a 32-bit value
     */
    public static readonly MaxPitchWheel20: number = 0x100000000;
    /**
     * The pitch wheel value for no pitch change at all.
     */
    public static readonly DefaultPitchWheel: number = SynthConstants.MaxPitchWheel / 2;
}

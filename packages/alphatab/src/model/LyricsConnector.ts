/**
 * Lists how a lyric syllable connects to the following singable beats.
 * @since 1.10.0
 * @public
 */
export enum LyricsConnector {
    /**
     * The syllable ends a word or stands alone.
     */
    None = 0,

    /**
     * The word continues on the next syllable, drawn with a hyphen in between.
     * Empty syllables following it belong to the same word.
     */
    Hyphen = 1,

    /**
     * The syllable is held over the following singable beats with empty syllables, drawn with a melisma line.
     */
    Extender = 2
}

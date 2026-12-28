/**
 * @public
 */
export enum AlphaTabErrorType {
    General = 0,
    Format = 1,
    AlphaTex = 2,
    /**
     * The recording of the song (`score.backingTrack`) cannot be played: the browser or system does not
     * support its audio format, or the file is broken.
     * @since 1.10.0
     */
    BackingTrack = 3
}

/**
 * @public
 */
export class AlphaTabError extends Error {
    public type: AlphaTabErrorType;

    public constructor(type: AlphaTabErrorType, message: string | null = '', inner?: Error) {
        super(message ?? '', { cause: inner });
        this.type = type;
    }
}

import { SynthConstants } from '@coderline/alphasynth/core/SynthConstants';

/**
 * Per-channel key shift in semitones from two additive layers, as alphaTab's
 * `TinySoundFont` keeps them: the song layer (`applyTranspositionPitches`, set
 * per loaded song) and the live layer (`setChannelTranspositionPitch`, set by
 * the application). The live layer never applies to percussion channels
 * (channel 9 of every port).
 *
 * {@link MidiSequencer} adds {@link keyShift} to the key of every note-on,
 * note-off and per-note bend before the synthesizer sees it, so the shifted
 * key also selects the sample zone (key-shift, not a cents offset).
 *
 * @internal
 */
export class ChannelTransposition {
    private static readonly _percussionChannel: number = 9;
    private _song: Map<number, number> = new Map<number, number>();
    private readonly _live: Map<number, number> = new Map<number, number>();

    /** Whether `channel` is a percussion channel (channel 9 of its port). */
    static isPercussion(channel: number): boolean {
        return channel % SynthConstants.MidiChannelsPerPort === ChannelTransposition._percussionChannel;
    }

    /** Semitones added to the keys of `channel`: song layer plus, except on percussion, live layer. */
    keyShift(channel: number): number {
        const song = this._song.get(channel) ?? 0;
        if (ChannelTransposition.isPercussion(channel)) {
            return song;
        }
        return song + (this._live.get(channel) ?? 0);
    }

    /** Channels with a non-zero entry in either layer. */
    channels(): Array<number> {
        const result: Array<number> = [];
        for (const ch of this._song.keys()) {
            result.push(ch);
        }
        for (const ch of this._live.keys()) {
            if (!this._song.has(ch)) {
                result.push(ch);
            }
        }
        return result;
    }

    /** Replaces the song layer; channels absent from `pitches` get 0. */
    setSong(pitches: Map<number, number>): void {
        const copy = new Map<number, number>();
        for (const [ch, semitones] of pitches) {
            if (semitones !== 0) {
                copy.set(ch, semitones);
            }
        }
        this._song = copy;
    }

    /** Sets the live layer of one channel. */
    setLive(channel: number, semitones: number): void {
        if (semitones === 0) {
            this._live.delete(channel);
        } else {
            this._live.set(channel, semitones);
        }
    }

    /** Clears both layers. */
    clear(): void {
        this._song = new Map<number, number>();
        this._live.clear();
    }
}

import type { Lyrics } from '@coderline/alphatab/model/Lyrics';
import { LyricsConnector } from '@coderline/alphatab/model/LyricsConnector';

/**
 * The lyrics as Guitar Pro stores them. Guitar Pro texts have no escapes: backslashes and tildes are literal
 * characters and elisions are written as U+203F. Every Guitar Pro track has 5 lyric lines, used or not.
 * @internal
 */
export class GuitarProLyrics {
    private static readonly _charCodeBackslash: number = 92;
    private static readonly _charCodeTilde: number = 126;
    private static readonly _elision: string = '‿';

    /**
     * Converts a Guitar Pro lyric text into the lyric syntax.
     * @returns The text with its backslashes and tildes escaped; the given text if it has none.
     */
    public static toLyricSyntax(text: string): string {
        let result = '';
        let segmentStart = 0;
        for (let p = 0; p < text.length; p++) {
            const c = text.charCodeAt(p);
            if (c === GuitarProLyrics._charCodeBackslash || c === GuitarProLyrics._charCodeTilde) {
                // the escaped character starts the next segment
                result += `${text.substring(segmentStart, p)}\\`;
                segmentStart = p;
            }
        }
        return result.length === 0 ? text : result + text.substring(segmentStart);
    }

    /**
     * Converts a text in lyric syntax into a Guitar Pro lyric text: escapes are removed and elisions are
     * written as U+203F. Escaped `-`, `_`, `+` and `[` have their special meaning in Guitar Pro.
     * @returns The converted text; the given text if it has no escapes and elisions.
     */
    public static fromLyricSyntax(text: string): string {
        let result = '';
        let segmentStart = 0;
        let p = 0;
        while (p < text.length) {
            const c = text.charCodeAt(p);
            if (c === GuitarProLyrics._charCodeBackslash) {
                // the escaped character starts the next segment
                result += text.substring(segmentStart, p);
                p++;
                segmentStart = p;
            } else if (c === GuitarProLyrics._charCodeTilde) {
                result += text.substring(segmentStart, p) + GuitarProLyrics._elision;
                segmentStart = p + 1;
            }
            p++;
        }
        return segmentStart === 0 ? text : result + text.substring(segmentStart);
    }

    /**
     * The verses up to the last one that has a syllable with text or a connector, dropping the unused lines.
     * @returns A new list with the verses; null if no verse has a syllable with text or a connector.
     */
    public static withoutTrailingEmpty(verses: Lyrics[]): Lyrics[] | null {
        let count = verses.length;
        while (count > 0 && GuitarProLyrics._singsNothing(verses[count - 1])) {
            count--;
        }
        return count > 0 ? verses.slice(0, count) : null;
    }

    private static _singsNothing(verse: Lyrics): boolean {
        for (let i = 0; i < verse.syllableCount; i++) {
            if (verse.getSyllable(i).length > 0 || verse.getConnector(i) !== LyricsConnector.None) {
                return false;
            }
        }
        return true;
    }
}

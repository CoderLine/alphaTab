import { StringBuilder } from '@coderline/alphatab/io/StringBuilder';
import type { Beat } from '@coderline/alphatab/model/Beat';
import { LyricsConnector } from '@coderline/alphatab/model/LyricsConnector';
import type { Staff } from '@coderline/alphatab/model/Staff';

/**
 * @internal
 */
enum LyricsState {
    IgnoreSpaces = 0,
    Begin = 1,
    Text = 2,
    Comment = 3,
    Dash = 4
}

/**
 * A verse of lyrics: the syllables sung on the singable beats of one voice of a staff.
 * @remarks
 * Syllable `i` is sung on the `i`-th singable beat of the voice, counted from the first beat of
 * {@link startBar}. Singable beats are the beats with notes, hidden notes included; tied notes and grace notes
 * count. Lyrics therefore flow with the music: inserting a note shifts the following syllables by one.
 *
 * Changes to the music (added or removed notes) need a `score.finish()` before the verse maps its syllables
 * to the new beats. Changes to the verse need only a new render.
 *
 * The {@link text} uses this lyric syntax:
 *
 * | Written | Meaning |
 * |---|---|
 * | `Joy to the world` | Four syllables on four singable beats |
 * | `re-ceive` | `re` with {@link LyricsConnector.Hyphen}, then `ceive` |
 * | `love_` | `love` with {@link LyricsConnector.Extender} |
 * | `Do  Mi` | Two spaces: an empty syllable, the beat between has no syllable |
 * | `glo- - - ri-a` | A lone `-` is an empty syllable with a hyphen, inside the word's hyphen run |
 * | `love_ _ _` | A lone `_` is an empty syllable with an extender, inside the melisma |
 * | `world,+and` | `+` is a space inside one syllable |
 * | `[Chorus]` | A comment at the start of a syllable, not sung |
 * | `di~a` | An elision: two vowels sung on one note. The syllable holds the parts separated by U+203F (`‿`) |
 * | `\-` `\_` `\+` `\~` `\[` `\\` | The literal character. A backslash makes any following character literal |
 *
 * Line breaks separate syllables like spaces. After a hyphen, spaces are skipped; an empty comment `[]`
 * followed by a space gives an empty syllable there. A `-` at the start of a syllable is its own empty
 * syllable with a hyphen, so `re -ceive` occupies three beats. Of several dashes at the end of a syllable
 * only the last one is the hyphen.
 *
 * @json
 * @json_strict
 * @public
 */
export class Lyrics {
    private static readonly _charCodeTab: number = 9;
    private static readonly _charCodeLF: number = 10;
    private static readonly _charCodeCR: number = 13;
    private static readonly _charCodeSpace: number = 32;
    private static readonly _charCodePlus: number = 43;
    private static readonly _charCodeDash: number = 45;
    private static readonly _charCodeBrackedOpen: number = 91;
    private static readonly _charCodeBackslash: number = 92;
    private static readonly _charCodeBrackedClose: number = 93;
    private static readonly _charCodeUnderscore: number = 95;
    private static readonly _charCodeTilde: number = 126;
    private static readonly _charCodeElision: number = 0x203f;
    private static readonly _elision: string = '‿';

    /**
     * The index of the bar in which the verse starts. Its first syllable is sung on the first singable beat
     * of this bar or the bars after it.
     */
    public startBar: number = 0;

    /**
     * The index of the voice the verse is sung on.
     * @since 1.10.0
     */
    public voice: number = 0;

    /**
     * The staff the verse belongs to, set when the staff is finished.
     * @internal
     * @json_ignore
     */
    public staff: Staff | null = null;

    private _text: string = '';
    private _textIsStale: boolean = false;
    private _syllables: string[] = [];
    private _textSyllableCount: number = 0;
    // one LyricsConnector per syllable, the capacity may exceed the syllable count
    private _connectors: Uint8Array = new Uint8Array(0);

    /**
     * The verse in lyric syntax (see {@link Lyrics}).
     * @remarks
     * Reading returns the text as it was assigned, comments and spacing included, until a syllable is
     * changed through one of the syllable methods. From then on it returns the canonical text of the
     * syllables, which parses back to exactly the same syllables and connectors.
     *
     * Assigning parses the text and replaces all syllables.
     */
    public get text(): string {
        if (this._textIsStale) {
            this._text = this._encode();
            this._textIsStale = false;
        }
        return this._text;
    }

    public set text(value: string) {
        this._text = value;
        this._textIsStale = false;
        this._syllables = [];
        this._textSyllableCount = 0;
        this._parse(value);
    }

    /**
     * The number of syllables of the verse, empty syllables included.
     * @since 1.10.0
     */
    public get syllableCount(): number {
        return this._syllables.length;
    }

    /**
     * The number of syllables with text, excluding empty syllables and held-note continuations.
     * @since 1.11.0
     */
    public get textSyllableCount(): number {
        return this._textSyllableCount;
    }

    /**
     * Gets the text of a syllable.
     * @param index The index of the syllable.
     * @returns The text of the syllable; an empty string if the singable beat of this syllable has none or the
     * index is outside the verse.
     * @since 1.10.0
     */
    public getSyllable(index: number): string {
        return index >= 0 && index < this._syllables.length ? this._syllables[index] : '';
    }

    /**
     * Gets how a syllable connects to the following singable beats.
     * @param index The index of the syllable.
     * @returns The connector of the syllable; {@link LyricsConnector.None} if the index is outside the verse.
     * @since 1.10.0
     */
    public getConnector(index: number): LyricsConnector {
        return index >= 0 && index < this._syllables.length
            ? (this._connectors[index] as LyricsConnector)
            : LyricsConnector.None;
    }

    /**
     * Sets a syllable. The verse grows with empty syllables if the index is beyond its end.
     * @param index The index of the syllable; negative indexes are ignored.
     * @param text The text of the syllable, an empty string for none.
     * @param connector How the syllable connects to the following singable beats.
     * @since 1.10.0
     */
    public setSyllable(index: number, text: string, connector: LyricsConnector = LyricsConnector.None): void {
        if (index < 0) {
            return;
        }
        while (this._syllables.length <= index) {
            this._addSyllable('', LyricsConnector.None);
        }
        if (this._syllables[index].length === 0 && text.length > 0) {
            this._textSyllableCount++;
        } else if (this._syllables[index].length > 0 && text.length === 0) {
            this._textSyllableCount--;
        }
        this._syllables[index] = text;
        this._connectors[index] = connector as number;
        this._textIsStale = true;
    }

    /**
     * Inserts empty syllables. The following syllables move to later singable beats.
     * @param index The index at which the syllables are inserted, limited to the syllable count.
     * @param count The number of syllables to insert.
     * @since 1.10.0
     */
    public insertSyllables(index: number, count: number): void {
        if (count <= 0) {
            return;
        }
        const syllables = this._syllables;
        const oldCount = syllables.length;
        const at = Math.max(0, Math.min(index, oldCount));
        for (let i = 0; i < count; i++) {
            this._addSyllable('', LyricsConnector.None);
        }
        const connectors = this._connectors;
        for (let i = oldCount - 1; i >= at; i--) {
            syllables[i + count] = syllables[i];
            connectors[i + count] = connectors[i];
        }
        for (let i = at; i < at + count; i++) {
            syllables[i] = '';
            connectors[i] = LyricsConnector.None as number;
        }
        this._textIsStale = true;
    }

    /**
     * Removes syllables. The following syllables move to earlier singable beats.
     * @param index The index of the first syllable to remove.
     * @param count The number of syllables to remove, limited to the end of the verse.
     * @since 1.10.0
     */
    public removeSyllables(index: number, count: number): void {
        const oldCount = this._syllables.length;
        if (index < 0 || index >= oldCount || count <= 0) {
            return;
        }
        const removed = Math.min(count, oldCount - index);
        const connectors = this._connectors;
        for (let i = index + removed; i < oldCount; i++) {
            connectors[i - removed] = connectors[i];
        }
        for (let i = index; i < index + removed; i++) {
            if (this._syllables[i].length > 0) {
                this._textSyllableCount--;
            }
        }
        this._syllables.splice(index, removed);
        this._textIsStale = true;
    }

    /**
     * Gets the index of the syllable sung on a beat.
     * @param beat A beat of a finished score.
     * @returns The index of the syllable, which can be beyond the end of the verse; -1 if the beat is not
     * singable, before the start of the verse, or on another staff or voice.
     * @since 1.10.0
     */
    public getSyllableIndex(beat: Beat): number {
        if (beat.lyricsOrdinal < 0 || !beat.isSingable || beat.voice.index !== this.voice) {
            return -1;
        }
        const staff = beat.voice.bar.staff;
        if (this.staff !== null && this.staff !== staff) {
            return -1;
        }
        const first = this._firstOrdinal(staff);
        if (first < 0) {
            return -1;
        }
        const index = beat.lyricsOrdinal - first;
        return index >= 0 ? index : -1;
    }

    /**
     * Gets the beat a syllable is sung on.
     * @param index The index of the syllable.
     * @returns The singable beat of the syllable; null if the music ends before it or the verse is not part of
     * a finished staff.
     * @since 1.10.0
     */
    public getBeat(index: number): Beat | null {
        const staff = this.staff;
        if (staff === null || index < 0) {
            return null;
        }
        const first = this._firstOrdinal(staff);
        if (first < 0) {
            return null;
        }
        const target = first + index;
        const bars = staff.bars;
        for (let b = this.startBar; b < bars.length; b++) {
            const voices = bars[b].voices;
            if (this.voice >= voices.length) {
                continue;
            }
            const beats = voices[this.voice].beats;
            if (beats.length === 0) {
                continue;
            }
            const last = beats[beats.length - 1];
            if (last.lyricsOrdinal + (last.isSingable ? 1 : 0) <= target) {
                continue;
            }
            for (const beat of beats) {
                if (beat.isSingable && beat.lyricsOrdinal === target) {
                    return beat;
                }
            }
            return null;
        }
        return null;
    }

    /**
     * Gets the text of the syllable sung on a beat.
     * @param beat A beat of a finished score.
     * @returns The text of the syllable; an empty string if the beat has none.
     * @since 1.10.0
     */
    public getSyllableAt(beat: Beat): string {
        return this.getSyllable(this.getSyllableIndex(beat));
    }

    /**
     * Gets the connector of the syllable sung on a beat.
     * @param beat A beat of a finished score.
     * @returns The connector of the syllable; {@link LyricsConnector.None} if the beat has none.
     * @since 1.10.0
     */
    public getConnectorAt(beat: Beat): LyricsConnector {
        return this.getConnector(this.getSyllableIndex(beat));
    }

    /**
     * Sets the syllable sung on a beat. The verse grows with empty syllables if the beat is beyond its end.
     * If the beat is before the start of the verse, {@link startBar} moves to the bar of the beat and the
     * existing syllables stay on their beats.
     * @param beat A singable beat of a finished score, on the staff and voice of the verse. Other beats are
     * ignored.
     * @param text The text of the syllable, an empty string for none.
     * @param connector How the syllable connects to the following singable beats.
     * @since 1.10.0
     */
    public setSyllableAt(beat: Beat, text: string, connector: LyricsConnector = LyricsConnector.None): void {
        if (beat.lyricsOrdinal < 0 || !beat.isSingable || beat.voice.index !== this.voice) {
            return;
        }
        const staff = beat.voice.bar.staff;
        if (this.staff === null) {
            this.staff = staff;
        } else if (this.staff !== staff) {
            return;
        }

        let first = this._firstOrdinal(staff);
        if (first < 0 || beat.lyricsOrdinal < first) {
            this.startBar = beat.voice.bar.index;
            const newFirst = this._firstOrdinal(staff);
            if (first >= 0) {
                this.insertSyllables(0, first - newFirst);
            }
            first = newFirst;
        }
        this.setSyllable(beat.lyricsOrdinal - first, text, connector);
    }

    /**
     * Sets the syllable sung on a beat from one syllable in lyric syntax, like {@link setSyllableAt}.
     * @param beat A singable beat of a finished score, on the staff and voice of the verse. Other beats are
     * ignored.
     * @param chunk The syllable in lyric syntax, spaces included: a trailing `-` gives a
     * {@link LyricsConnector.Hyphen}, trailing `_` a {@link LyricsConnector.Extender}.
     * @internal
     */
    public setChunkAt(beat: Beat, chunk: string): void {
        const connector = Lyrics._chunkConnector(chunk, 0, chunk.length);
        this.setSyllableAt(beat, Lyrics._chunkText(chunk, 0, chunk.length, connector), connector);
    }

    /**
     * The syllable whose hyphen or extender run contains a syllable. A run starts at a syllable with a
     * connector and contains the empty syllables following it, up to the next syllable with text.
     * @param index The index of the syllable.
     * @returns The index of the syllable starting the run, `index` itself if it starts one; -1 if the
     * syllable is in no run.
     * @internal
     */
    public getRunStart(index: number): number {
        const syllables = this._syllables;
        if (index < 0 || index >= syllables.length) {
            return -1;
        }
        // the earliest syllable with a connector, back to the last syllable with text
        let start = -1;
        for (let i = index; i >= 0; i--) {
            if (this._connectors[i] !== (LyricsConnector.None as number)) {
                start = i;
            }
            if (syllables[i].length > 0) {
                break;
            }
        }
        return start;
    }

    /**
     * The last syllable of the run starting at a syllable.
     * @param start The index of the syllable starting the run, see {@link getRunStart}.
     * @returns The index of the last empty syllable following `start`; `start` itself if none follows.
     * @internal
     */
    public getRunEnd(start: number): number {
        const syllables = this._syllables;
        let end = start;
        while (end + 1 < syllables.length && syllables[end + 1].length === 0) {
            end++;
        }
        return end;
    }

    /**
     * The number of syllables that fall on beats of the staff; the syllables after the end of the music are
     * not sung.
     * @internal
     */
    public getSungSyllableCount(staff: Staff): number {
        const first = this._firstOrdinal(staff);
        if (first < 0) {
            return 0;
        }
        const bars = staff.bars;
        for (let b = bars.length - 1; b >= this.startBar; b--) {
            const voices = bars[b].voices;
            if (this.voice < voices.length && voices[this.voice].beats.length > 0) {
                const beats = voices[this.voice].beats;
                const last = beats[beats.length - 1];
                const sung = last.lyricsOrdinal + (last.isSingable ? 1 : 0) - first;
                return Math.max(0, Math.min(sung, this._syllables.length));
            }
        }
        return 0;
    }

    /**
     * Prepares the {@link chunks}.
     * @param skipEmptyEntries Whether to remove all empty syllables from the verse.
     * @deprecated The {@link text} is parsed when it is assigned; use {@link getSyllable} and
     * {@link getConnector} to read the syllables.
     */
    public finish(skipEmptyEntries: boolean = false): void {
        if (!skipEmptyEntries) {
            return;
        }
        const syllables = this._syllables;
        const connectors = this._connectors;
        let kept = 0;
        for (let i = 0; i < syllables.length; i++) {
            if (syllables[i].length > 0) {
                syllables[kept] = syllables[i];
                connectors[kept] = connectors[i];
                kept++;
            }
        }
        if (kept !== syllables.length) {
            syllables.splice(kept, syllables.length - kept);
            this._textIsStale = true;
        }
    }

    /**
     * The syllables as drawn up to version 1.9: the text with a `-` appended for {@link LyricsConnector.Hyphen}.
     * Every call creates a new array.
     * @deprecated Use {@link getSyllable} and {@link getConnector}.
     */
    public get chunks(): string[] {
        const chunks: string[] = [];
        for (let i = 0; i < this._syllables.length; i++) {
            chunks.push(
                this._connectors[i] === (LyricsConnector.Hyphen as number)
                    ? `${this._syllables[i]}-`
                    : this._syllables[i]
            );
        }
        return chunks;
    }

    /**
     * Whether this verse sings the same syllable texts on the same beats of the staff as the other one.
     * @internal
     */
    public singsSameSyllables(other: Lyrics, staff: Staff): boolean {
        const first = this._firstOrdinal(staff);
        const otherFirst = other._firstOrdinal(staff);
        if (first < 0 || otherFirst < 0 || this.voice !== other.voice) {
            return false;
        }
        const start = Math.min(first, otherFirst);
        const end = Math.max(first + this._syllables.length, otherFirst + other._syllables.length);
        for (let ordinal = start; ordinal < end; ordinal++) {
            if (this.getSyllable(ordinal - first) !== other.getSyllable(ordinal - otherFirst)) {
                return false;
            }
        }
        return true;
    }

    private _firstOrdinal(staff: Staff): number {
        if (this.startBar < 0 || this.voice < 0) {
            return -1;
        }
        const bars = staff.bars;
        for (let b = this.startBar; b < bars.length; b++) {
            const voices = bars[b].voices;
            if (this.voice < voices.length && voices[this.voice].beats.length > 0) {
                return voices[this.voice].beats[0].lyricsOrdinal;
            }
        }
        return -1;
    }

    private _ensureCapacity(capacity: number): void {
        if (capacity <= this._connectors.length) {
            return;
        }
        const grown = new Uint8Array(Math.max(capacity, Math.max(this._connectors.length * 2, 8)));
        grown.set(this._connectors, 0);
        this._connectors = grown;
    }

    private _addSyllable(text: string, connector: LyricsConnector): void {
        const index = this._syllables.length;
        this._ensureCapacity(index + 1);
        this._syllables.push(text);
        if (text.length > 0) {
            this._textSyllableCount++;
        }
        this._connectors[index] = connector as number;
    }

    private _parse(str: string): void {
        if (!str) {
            return;
        }

        let state: LyricsState = LyricsState.Begin;
        let skipSpace: boolean = false;
        let syllableStart: number = 0;

        let p: number = 0;
        while (p < str.length) {
            const c: number = str.charCodeAt(p);
            switch (state) {
                case LyricsState.IgnoreSpaces:
                    // line breaks and tabs are skipped, and spaces after a hyphen
                    if (
                        c !== Lyrics._charCodeLF &&
                        c !== Lyrics._charCodeCR &&
                        c !== Lyrics._charCodeTab &&
                        (c !== Lyrics._charCodeSpace || !skipSpace)
                    ) {
                        skipSpace = false;
                        state = LyricsState.Begin;
                        continue;
                    }
                    break;
                case LyricsState.Begin:
                    if (c !== Lyrics._charCodeBrackedOpen) {
                        syllableStart = p;
                        state = LyricsState.Text;
                        continue;
                    }
                    state = LyricsState.Comment;
                    break;
                case LyricsState.Comment:
                    if (c === Lyrics._charCodeBrackedClose) {
                        state = LyricsState.Begin;
                    }
                    break;
                case LyricsState.Text:
                    switch (c) {
                        case Lyrics._charCodeDash:
                            state = LyricsState.Dash;
                            break;
                        case Lyrics._charCodeCR:
                        case Lyrics._charCodeLF:
                        case Lyrics._charCodeSpace:
                            this._addChunk(str, syllableStart, p);
                            state = LyricsState.IgnoreSpaces;
                            break;
                        case Lyrics._charCodeBackslash:
                            // the escaped character is part of the syllable
                            if (p + 1 < str.length) {
                                p++;
                            }
                            break;
                    }
                    break;
                case LyricsState.Dash:
                    if (c !== Lyrics._charCodeDash) {
                        this._addChunk(str, syllableStart, p);
                        skipSpace = true;
                        state = LyricsState.IgnoreSpaces;
                        continue;
                    }
                    break;
            }
            p += 1;
        }

        if (state === LyricsState.Text || state === LyricsState.Dash) {
            this._addChunk(str, syllableStart, p);
        }
    }

    private _addChunk(str: string, start: number, end: number): void {
        const connector = Lyrics._chunkConnector(str, start, end);
        this._addSyllable(Lyrics._chunkText(str, start, end, connector), connector);
    }

    /**
     * The connector of one syllable in lyric syntax: a trailing `-` is a hyphen, trailing `_` an extender,
     * unless escaped.
     */
    private static _chunkConnector(str: string, start: number, end: number): LyricsConnector {
        if (end <= start) {
            return LyricsConnector.None;
        }
        const last = str.charCodeAt(end - 1);
        if (last === Lyrics._charCodeDash && !Lyrics._isEscaped(str, start, end - 1)) {
            return LyricsConnector.Hyphen;
        }
        if (last === Lyrics._charCodeUnderscore && !Lyrics._isEscaped(str, start, end - 1)) {
            return LyricsConnector.Extender;
        }
        return LyricsConnector.None;
    }

    /**
     * The text of one syllable in lyric syntax: without its connector (one `-`, or all trailing `_`), with
     * escapes resolved, `+` as space and `~` as elision.
     */
    private static _chunkText(str: string, start: number, end: number, connector: LyricsConnector): string {
        let textEnd = end;
        if (connector === LyricsConnector.Hyphen) {
            textEnd--;
        } else if (connector === LyricsConnector.Extender) {
            while (
                textEnd > start &&
                str.charCodeAt(textEnd - 1) === Lyrics._charCodeUnderscore &&
                !Lyrics._isEscaped(str, start, textEnd - 1)
            ) {
                textEnd--;
            }
        }

        let text = '';
        let segmentStart = start;
        for (let p = start; p < textEnd; p++) {
            switch (str.charCodeAt(p)) {
                case Lyrics._charCodeBackslash:
                    // the escaped character starts the next segment, a backslash at the end stays
                    if (p + 1 < textEnd) {
                        text += str.substring(segmentStart, p);
                        p++;
                        segmentStart = p;
                    }
                    break;
                case Lyrics._charCodePlus:
                    text += `${str.substring(segmentStart, p)} `;
                    segmentStart = p + 1;
                    break;
                case Lyrics._charCodeTilde:
                    text += str.substring(segmentStart, p) + Lyrics._elision;
                    segmentStart = p + 1;
                    break;
            }
        }
        return text + str.substring(segmentStart, textEnd);
    }

    // whether the character at index is escaped by an odd number of backslashes before it
    private static _isEscaped(str: string, start: number, index: number): boolean {
        let backslashes = 0;
        for (let p = index - 1; p >= start && str.charCodeAt(p) === Lyrics._charCodeBackslash; p--) {
            backslashes++;
        }
        return backslashes % 2 === 1;
    }

    private _encode(): string {
        const result = new StringBuilder();
        // after a hyphen the parser skips spaces
        let afterHyphen = false;
        const count = this._syllables.length;
        for (let i = 0; i < count; i++) {
            const text = this._syllables[i];
            const connector = this._connectors[i] as LyricsConnector;
            if (text.length === 0 && connector === LyricsConnector.None) {
                if (afterHyphen) {
                    result.append('[]');
                    afterHyphen = false;
                }
                result.append(' ');
                continue;
            }

            const token = Lyrics._encodeSyllable(text, connector);
            if (afterHyphen && token.charCodeAt(0) === Lyrics._charCodeDash) {
                result.append(' ');
            }
            result.append(token);

            afterHyphen = connector === LyricsConnector.Hyphen;
            if (!afterHyphen && i < count - 1) {
                result.append(' ');
            }
        }
        return result.toString();
    }

    private static _encodeSyllable(text: string, connector: LyricsConnector): string {
        let result = '';
        let segmentStart = 0;
        for (let p = 0; p < text.length; p++) {
            const c = text.charCodeAt(p);
            let replacement: string | null = null;
            switch (c) {
                case Lyrics._charCodeBackslash:
                    replacement = '\\\\';
                    break;
                case Lyrics._charCodeDash:
                    replacement = '\\-';
                    break;
                case Lyrics._charCodePlus:
                    replacement = '\\+';
                    break;
                case Lyrics._charCodeTilde:
                    replacement = '\\~';
                    break;
                case Lyrics._charCodeSpace:
                    replacement = '+';
                    break;
                case Lyrics._charCodeElision:
                    replacement = '~';
                    break;
                case Lyrics._charCodeCR:
                case Lyrics._charCodeLF:
                    replacement = `\\${text.charAt(p)}`;
                    break;
                case Lyrics._charCodeBrackedOpen:
                case Lyrics._charCodeTab:
                    // special only at the start of a syllable
                    if (p === 0) {
                        replacement = `\\${text.charAt(p)}`;
                    }
                    break;
                case Lyrics._charCodeUnderscore:
                    // trailing underscores would become an extender
                    if (p === text.length - 1 && connector !== LyricsConnector.Hyphen) {
                        replacement = '\\_';
                    }
                    break;
            }
            if (replacement !== null) {
                result += text.substring(segmentStart, p) + replacement;
                segmentStart = p + 1;
            }
        }
        result += text.substring(segmentStart);

        switch (connector) {
            case LyricsConnector.Hyphen:
                result += '-';
                break;
            case LyricsConnector.Extender:
                result += '_';
                break;
        }
        return result;
    }
}

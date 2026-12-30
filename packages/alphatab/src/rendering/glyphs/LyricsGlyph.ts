import type { Beat } from '@coderline/alphatab/model/Beat';
import type { Font } from '@coderline/alphatab/model/Font';
import type { Lyrics } from '@coderline/alphatab/model/Lyrics';
import { LyricsConnector } from '@coderline/alphatab/model/LyricsConnector';
import { type ICanvas, TextAlign, TextBaseline } from '@coderline/alphatab/platform/ICanvas';
import type { BarRendererBase } from '@coderline/alphatab/rendering/BarRendererBase';
import { BeatXPosition } from '@coderline/alphatab/rendering/BeatXPosition';
import { EffectGlyph } from '@coderline/alphatab/rendering/glyphs/EffectGlyph';
import { LyricsRows } from '@coderline/alphatab/rendering/utils/LyricsRows';

/**
 * The syllables of all verses at one beat, each verse on its row of the staff's {@link LyricsRows}.
 * @remarks
 * Syllables are centred on the beat; held syllables ({@link LyricsConnector.Extender}) start at the left edge of
 * the notehead. The beat starting a hyphen or extender run paints the run within its system. On the first bar of
 * a system, the first sung beat continuing a run paints its remainder.
 * @internal
 */
export class LyricsGlyph extends EffectGlyph {
    // in staff spaces, MuseScore's default maximum distance between lyric hyphens
    private static readonly _maxHyphenDistance: number = 16;

    public rows: LyricsRows | null = null;

    // the extent of the centred syllables relative to x, and of the held syllables relative to the left edge of
    // the notehead; [+∞, −∞] if there are none
    private _centredLeft: number = Number.POSITIVE_INFINITY;
    private _centredRight: number = -Number.POSITIVE_INFINITY;
    private _heldLeft: number = Number.POSITIVE_INFINITY;
    private _heldRight: number = -Number.POSITIVE_INFINITY;

    // the offset from x to the left edge of the notehead
    private _heldOffset: number = 0;

    public font: Font;

    public constructor(x: number, y: number, beat: Beat, font: Font) {
        super(x, y);
        this.beat = beat;
        this.font = font;
    }

    public override doLayout(): void {
        super.doLayout();
        const renderer = this.renderer;
        const scoreRenderer = renderer.scoreRenderer;
        const layout = scoreRenderer.layout!;
        const staff = this.beat!.voice.bar.staff;
        let rows = layout.lyricsRows.get(staff);
        if (!rows) {
            const spacing = renderer.settings.display.lyricLinesPaddingBetween;
            rows = LyricsRows.measure(staff, this._measureCanvas(), scoreRenderer.textMeasures, spacing);
            layout.lyricsRows.set(staff, rows);
        }
        this.rows = rows;

        this._centredLeft = Number.POSITIVE_INFINITY;
        this._centredRight = -Number.POSITIVE_INFINITY;
        this._heldLeft = Number.POSITIVE_INFINITY;
        this._heldRight = -Number.POSITIVE_INFINITY;
        this._heldOffset = 0;
        const beat = this.beat!;
        const firstSungInBar = beat.lyricsOrdinal === beat.voice.beats[0].lyricsOrdinal;
        let height = 0;
        let rank = 0;
        for (const verse of staff.lyrics!) {
            if (verse.voice !== beat.voice.index) {
                continue;
            }
            const index = this.syllableIndex(verse, beat);
            const syllable = verse.getSyllable(index);
            if (syllable.length > 0) {
                const width = this.syllableWidth(verse, index, beat);
                const connector = verse.getConnector(index);
                if (connector === LyricsConnector.Extender) {
                    this._heldLeft = 0;
                    this._heldRight = Math.max(this._heldRight, width);
                } else {
                    // room for the hyphen to the next syllable
                    const reserve = connector === LyricsConnector.Hyphen ? 2 * rows.hyphenWidth : 0;
                    this._centredLeft = Math.min(this._centredLeft, -width / 2);
                    this._centredRight = Math.max(this._centredRight, width / 2 + reserve);
                }
                height = rows.bottoms[rank];
            } else if (index >= 0 && verse.getRunStart(index) >= 0) {
                height = Math.max(height, rows.bottoms[rank]);
            }
            // a hyphen or extender of the previous syllable reaches into this bar
            const firstIndex = verse.getSyllableIndex(beat);
            if (firstSungInBar && firstIndex > 0 && verse.getRunStart(firstIndex - 1) >= 0) {
                this.band!.isLinkedToPrevious = true;
            }
            rank++;
        }
        this.height = height;
        const left = this._left();
        this.width = left === Number.POSITIVE_INFINITY ? 0 : this._right() - left;
    }

    /**
     * Moves the held syllables to the left edge of the notehead, once the beat has its position in the bar.
     * The spacing rods are collected before, from the beat anchor.
     */
    public alignHeldSyllables(): void {
        if (this._heldLeft !== Number.POSITIVE_INFINITY) {
            this._heldOffset = this.beatX(this.renderer, this.beat!, BeatXPosition.OnNotes) - this.x;
        }
    }

    public override getBoundingBoxLeft(): number {
        const left = this._left();
        return left === Number.POSITIVE_INFINITY ? Number.NaN : this.x + left;
    }

    public override getBoundingBoxRight(): number {
        const right = this._right();
        return right === -Number.POSITIVE_INFINITY ? Number.NaN : this.x + right;
    }

    // the extent of the syllables relative to x
    private _left(): number {
        return Math.min(this._centredLeft, this._heldOffset + this._heldLeft);
    }

    private _right(): number {
        return Math.max(this._centredRight, this._heldOffset + this._heldRight);
    }

    /**
     * Publishes the extent of the runs this glyph paints to the band, so the vertical placement keeps them clear
     * of other content. All bars of the system must have their final positions.
     */
    public layoutRuns(): void {
        this._walkRuns(null, 0, 0);
    }

    public override paint(cx: number, cy: number, canvas: ICanvas): void {
        const beat = this.beat!;
        const baselines = this.rows!.baselines;
        canvas.font = this.font;
        const oldAlign = canvas.textAlign;
        const oldBaseline = canvas.textBaseline;
        canvas.textBaseline = TextBaseline.Alphabetic;
        let rank = 0;
        for (const verse of beat.voice.bar.staff.lyrics!) {
            if (verse.voice !== beat.voice.index) {
                continue;
            }
            const index = this.syllableIndex(verse, beat);
            const syllable = this.syllableText(verse, index, beat);
            if (syllable.length > 0) {
                const held = verse.getConnector(index) === LyricsConnector.Extender;
                this._paintSyllable(canvas, verse, index, syllable, held, cx + this.x, cy + this.y + baselines[rank]);
            }
            rank++;
        }
        canvas.textAlign = TextAlign.Center;
        this._walkRuns(canvas, cx, cy);
        canvas.textAlign = oldAlign;
        canvas.textBaseline = oldBaseline;
    }

    private _paintSyllable(
        canvas: ICanvas,
        verse: Lyrics,
        index: number,
        syllable: string,
        held: boolean,
        x: number,
        baseline: number
    ): void {
        if (LyricsRows.isElided(syllable)) {
            const scoreRenderer = this.renderer.scoreRenderer;
            const left = held ? this._heldOffset : -this.syllableWidth(verse, index, this.beat!) / 2;
            const measureCanvas = this._measureCanvas();
            LyricsRows.fillElided(
                syllable,
                measureCanvas,
                scoreRenderer.textMeasures,
                canvas,
                scoreRenderer.layout!.bows,
                x + left,
                baseline
            );
        } else {
            canvas.textAlign = held ? TextAlign.Left : TextAlign.Center;
            canvas.fillText(syllable, x + (held ? this._heldOffset : 0), baseline);
        }
    }

    private _measureCanvas(): ICanvas {
        const canvas = this.renderer.scoreRenderer.canvas!;
        canvas.font = this.font;
        return canvas;
    }

    private _walkRuns(canvas: ICanvas | null, cx: number, cy: number): void {
        const beat = this.beat!;
        const baselines = this.rows!.baselines;
        let rank = 0;
        for (const verse of beat.voice.bar.staff.lyrics!) {
            if (verse.voice !== beat.voice.index) {
                continue;
            }
            this._walkRun(verse, this.syllableIndex(verse, beat), canvas, cx, cy + this.y + baselines[rank]);
            rank++;
        }
    }

    /**
     * Walks the hyphen or extender run of a verse along its beats within the system, if this glyph paints it: the
     * beat starts the run, or continues it at the start of the system. Without a canvas, the extent of the run is
     * published to the band; with one, the run is painted.
     * @param cx The x of the renderer on the canvas.
     * @param baseline The baseline of the verse on the canvas.
     */
    private _walkRun(verse: Lyrics, index: number, canvas: ICanvas | null, cx: number, baseline: number): void {
        const renderer = this.renderer;
        const beat = this.beat!;
        const runStart = verse.getRunStart(index);
        const continues = runStart !== index;
        const firstSungInBar = beat.lyricsOrdinal === beat.voice.beats[0].lyricsOrdinal;
        if (runStart < 0 || (continues && (renderer.index !== 0 || !firstSungInBar))) {
            return;
        }
        const isExtender = verse.getConnector(runStart) === LyricsConnector.Extender;
        const runEnd = verse.getRunEnd(runStart);
        // an extender holds no further note without empty syllables after it, nor after a rest
        if (isExtender && (runEnd === runStart || (continues && LyricsGlyph._isRestBetween(verse, runStart, beat)))) {
            return;
        }

        const pad = renderer.smuflMetrics.oneStaffSpace * 0.25;
        const syllable = verse.getSyllable(index);
        let start: number;
        if (syllable.length > 0) {
            const width = this.syllableWidth(verse, index, beat);
            start = this.x + (isExtender ? this._heldOffset + width : width / 2) + pad;
        } else if (continues) {
            start = renderer.beatGlyphsStart;
        } else {
            start = this.beatX(renderer, beat, BeatXPosition.OnNotes);
        }

        let walked: BarRendererBase = renderer;
        let last = beat;
        let following: Beat | null = null;
        let atSystemEnd = false;
        let next = beat.nextBeat;
        while (next !== null) {
            const nextIndex = next.isSingable ? verse.getSyllableIndex(next) : -1;
            // a rest or the next syllable ends the melisma line; hyphens connect the syllables across rests
            if (isExtender && (next.isRest || nextIndex > runEnd)) {
                break;
            }
            if (nextIndex >= verse.syllableCount) {
                break;
            }
            const nextRenderer = LyricsGlyph._rendererInSystem(next, walked);
            if (nextRenderer === null) {
                atSystemEnd = true;
                break;
            }
            walked = nextRenderer;
            if (nextIndex > runEnd) {
                following = next;
                break;
            }
            last = next;
            next = next.nextBeat;
        }

        const offset = walked.x - renderer.x;
        if (isExtender) {
            const lineEnd = offset + (atSystemEnd ? walked.width : this.beatX(walked, last, BeatXPosition.PostNotes));
            if (lineEnd > start) {
                this._finishExtender(canvas, cx, baseline, start, lineEnd);
            }
            return;
        }

        // the hyphens are spaced between the beats of the syllables, the same for all verses on these beats
        let end: number;
        let anchorStart = continues ? start : this.x;
        let anchorEnd: number;
        if (following !== null) {
            end = offset + this._syllableLeft(verse, this.syllableIndex(verse, following), following, walked) - pad;
            anchorEnd = offset + this.anchorX(walked, following);
        } else if (syllable.length > 0) {
            // a word continuing on the next system: one hyphen right after the syllable (Gould p.448)
            end = start + this.rows!.hyphenWidth;
            anchorStart = start;
            anchorEnd = end;
        } else {
            end = offset + walked.width - pad;
            anchorEnd = end;
        }
        this._finishHyphens(canvas, cx, baseline, start, end, anchorStart, anchorEnd);
    }

    /**
     * Paints the hyphens of a run, or publishes their extent without a canvas. The hyphens are spread evenly
     * between the anchors of the syllables, several over a long distance, and kept within the free space between
     * the syllable texts from start to end.
     */
    private _finishHyphens(
        canvas: ICanvas | null,
        cx: number,
        baseline: number,
        start: number,
        end: number,
        anchorStart: number,
        anchorEnd: number
    ): void {
        const hyphenWidth = this.rows!.hyphenWidth;
        if (canvas === null) {
            this.band!.publishSpanRange(start, Math.max(end, start + hyphenWidth));
            return;
        }
        const span = anchorEnd - anchorStart;
        const maxDistance = LyricsGlyph._maxHyphenDistance * this.renderer.smuflMetrics.oneStaffSpace;
        const count = Math.max(1, Math.floor(span / maxDistance));
        const min = start + hyphenWidth / 2;
        const max = end - hyphenWidth / 2;
        for (let i = 1; i <= count; i++) {
            const x = anchorStart + (i * span) / (count + 1);
            // a text too wide for the regular position pushes the hyphen into the space between the texts
            const clamped = max < min ? (start + end) / 2 : Math.min(Math.max(x, min), max);
            canvas.fillText('-', cx + clamped, baseline);
        }
    }

    private _finishExtender(canvas: ICanvas | null, cx: number, baseline: number, start: number, end: number): void {
        if (canvas === null) {
            this.band!.publishSpanRange(start, end);
            return;
        }
        const smufl = this.renderer.smuflMetrics;
        const thickness = smufl.lyricLineThickness > 0 ? smufl.lyricLineThickness : this.font.size / 16;
        // on the pixel grid: a thin line across pixel rows would smear into a grey band
        const top = Math.round(baseline - thickness / 2);
        canvas.fillRect(cx + start, top, end - start, thickness);
    }

    /**
     * The renderer of a beat following the beats of the given renderer, null if the beat is not in the system.
     */
    private static _rendererInSystem(beat: Beat, current: BarRendererBase): BarRendererBase | null {
        if (beat.voice.bar.index === current.bar.index) {
            return current;
        }
        const next = current.nextRenderer;
        if (
            next === null ||
            !next.isFinalized ||
            next.staff !== current.staff ||
            next.bar.index !== beat.voice.bar.index
        ) {
            return null;
        }
        return next;
    }

    /**
     * The left edge of a syllable as its glyph draws it, relative to the renderer of its beat.
     */
    private _syllableLeft(verse: Lyrics, index: number, beat: Beat, renderer: BarRendererBase): number {
        if (verse.getConnector(index) === LyricsConnector.Extender) {
            return this.beatX(renderer, beat, BeatXPosition.OnNotes);
        }
        return this.anchorX(renderer, beat) - this.syllableWidth(verse, index, beat) / 2;
    }

    /** The position of a beat, relative to the renderer of its bar. */
    protected beatX(renderer: BarRendererBase, beat: Beat, position: BeatXPosition): number {
        return renderer.getBeatX(beat, position);
    }

    /** The position on which the syllables of a beat are centred, relative to the renderer of its bar. */
    protected anchorX(renderer: BarRendererBase, beat: Beat): number {
        const container = renderer.getBeatContainer(beat)!;
        return renderer.beatGlyphsStart + container.x + container.onTimeX;
    }

    /** The index of the syllable drawn at a beat. */
    protected syllableIndex(verse: Lyrics, beat: Beat): number {
        return verse.getSyllableIndex(beat);
    }

    protected syllableText(verse: Lyrics, index: number, _beat: Beat): string {
        return verse.getSyllable(index);
    }

    protected syllableWidth(verse: Lyrics, index: number, _beat: Beat): number {
        return this.rows!.syllableWidth(verse, index);
    }

    /** Moves the glyph to its beat, for glyphs which are not aligned by a band. */
    public alignToBeat(): void {
        this.x = this.anchorX(this.renderer, this.beat!);
        this.alignHeldSyllables();
    }

    /**
     * Whether a rest lies between the start of a run and a beat continuing it.
     */
    private static _isRestBetween(verse: Lyrics, runStart: number, beat: Beat): boolean {
        let previous = beat.previousBeat;
        while (previous !== null && !previous.isRest) {
            const index = verse.getSyllableIndex(previous);
            if (index >= 0 && index <= runStart) {
                return false;
            }
            previous = previous.previousBeat;
        }
        return previous !== null;
    }
}

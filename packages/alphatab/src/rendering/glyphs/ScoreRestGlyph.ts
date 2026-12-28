import { BeatSubElement } from '@coderline/alphatab/model/Beat';
import { Duration } from '@coderline/alphatab/model/Duration';
import { MusicFontSymbol } from '@coderline/alphatab/model/MusicFontSymbol';
import type { ICanvas } from '@coderline/alphatab/platform/ICanvas';
import { MusicFontGlyph } from '@coderline/alphatab/rendering/glyphs/MusicFontGlyph';
import { ElementStyleHelper } from '@coderline/alphatab/rendering/utils/ElementStyleHelper';

/**
 * @internal
 */
export class ScoreRestGlyph extends MusicFontGlyph {
    public constructor(x: number, y: number, duration: Duration, scale: number) {
        super(x, y, scale, ScoreRestGlyph.getSymbol(duration));
    }

    public override getBoundingBoxTop(): number {
        // cue-sized rests are placed and collide by their scaled extent
        return this.y - this.offsetY - this.renderer.smuflMetrics.glyphTop.get(this.symbol)! * this.glyphScale;
    }

    public static getSymbol(duration: Duration): MusicFontSymbol {
        switch (duration) {
            case Duration.QuadrupleWhole:
                return MusicFontSymbol.RestLonga;
            case Duration.DoubleWhole:
                return MusicFontSymbol.RestDoubleWhole;
            case Duration.Whole:
                return MusicFontSymbol.RestWhole;
            case Duration.Half:
                return MusicFontSymbol.RestHalf;
            case Duration.Quarter:
                return MusicFontSymbol.RestQuarter;
            case Duration.Eighth:
                return MusicFontSymbol.Rest8th;
            case Duration.Sixteenth:
                return MusicFontSymbol.Rest16th;
            case Duration.ThirtySecond:
                return MusicFontSymbol.Rest32nd;
            case Duration.SixtyFourth:
                return MusicFontSymbol.Rest64th;
            case Duration.OneHundredTwentyEighth:
                return MusicFontSymbol.Rest128th;
            case Duration.TwoHundredFiftySixth:
                return MusicFontSymbol.Rest256th;
            default:
                return MusicFontSymbol.None;
        }
    }

    private get _legerLineSymbol(): MusicFontSymbol {
        switch (this.symbol) {
            case MusicFontSymbol.RestDoubleWhole:
                return MusicFontSymbol.RestDoubleWholeLegerLine;
            case MusicFontSymbol.RestWhole:
                return MusicFontSymbol.RestWholeLegerLine;
            case MusicFontSymbol.RestHalf:
                return MusicFontSymbol.RestHalfLegerLine;
            default:
                return MusicFontSymbol.None;
        }
    }

    /**
     * Draws the laid out rest with its leger line. The rest itself keeps its place and its width.
     */
    public addLegerLine(): void {
        const symbol = this._legerLineSymbol;
        const metrics = this.renderer.smuflMetrics;
        if (symbol === MusicFontSymbol.None || !metrics.hasSymbol(symbol)) {
            return;
        }
        if (symbol === MusicFontSymbol.RestDoubleWholeLegerLine) {
            // the only one of these symbols which starts with the leger line instead of the rest
            this.offsetX = (this.width - metrics.glyphWidths.get(symbol)! * this.glyphScale) / 2;
        }
        this.symbol = symbol;
    }

    public override paint(cx: number, cy: number, canvas: ICanvas): void {
        this.internalPaint(cx, cy, canvas, BeatSubElement.StandardNotationRests);
    }

    protected internalPaint(cx: number, cy: number, canvas: ICanvas, element: BeatSubElement): void {
        const previousColor = ElementStyleHelper.applyBeat(canvas, element, this.beat!);
        try {
            super.paint(cx, cy, canvas);
        } finally {
            ElementStyleHelper.restore(canvas, previousColor);
        }
    }
}

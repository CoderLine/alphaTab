import { Direction } from '@coderline/alphatab/model/Direction';
import { MusicFontSymbol } from '@coderline/alphatab/model/MusicFontSymbol';
import { NotationElement } from '@coderline/alphatab/NotationSettings';
import { type ICanvas, TextAlign, TextBaseline } from '@coderline/alphatab/platform/ICanvas';
import { EffectGlyph } from '@coderline/alphatab/rendering/glyphs/EffectGlyph';
import { Glyph } from '@coderline/alphatab/rendering/glyphs/Glyph';

/**
 * @internal
 */
class TargetDirectionGlyph extends Glyph {
    private _symbols: MusicFontSymbol[];
    private _scale = 1;

    constructor(symbols: MusicFontSymbol[]) {
        super(0, 0);
        this._symbols = symbols;
    }

    public override doLayout(): void {
        this.height = 0;
        // NOTE: It's nowhere documented explicitly in SMuFL but it appears direction symbols need to be scaled down
        const scale = this.renderer.smuflMetrics.directionsScale;
        this._scale = scale;
        let totalWidth = 0;
        for (const s of this._symbols) {
            const h = this.renderer.smuflMetrics.glyphHeights.get(s)! * scale;
            if (h > this.height) {
                this.height = h;
            }
            totalWidth += this.renderer.smuflMetrics.glyphWidths.get(s)! * scale;
        }
        this.width = totalWidth;
    }

    public override paint(cx: number, cy: number, canvas: ICanvas): void {
        canvas.fillMusicFontSymbols(cx + this.x, cy + this.y + this.height, this._scale, this._symbols, true);
    }
}

/**
 * @internal
 */
class JumpDirectionGlyph extends Glyph {
    private _text: string;

    constructor(text: string) {
        super(0, 0);
        this._text = text;
    }

    public override doLayout(): void {
        const c = this.renderer.scoreRenderer.canvas!;
        c.font = this.renderer.resources.elementFonts.get(NotationElement.EffectDirections)!;
        const m = this.renderer.scoreRenderer.textMeasures.measure(c, this._text);
        this.height = m.height;
        this.width = m.width;
    }

    public override paint(cx: number, cy: number, canvas: ICanvas): void {
        const font = canvas.font;
        const baseline = canvas.textBaseline;
        const align = canvas.textAlign;

        canvas.font = this.renderer.resources.elementFonts.get(NotationElement.EffectDirections)!;
        // like other text effects (TextGlyph) drawn from the top: the measured height is the ink height,
        // centering it on the font's middle line paints text without descenders above the glyph
        canvas.textBaseline = TextBaseline.Top;
        canvas.textAlign = TextAlign.Right;

        canvas.fillText(this._text, cx + this.x, cy + this.y);

        canvas.font = font;
        canvas.textBaseline = baseline;
        canvas.textAlign = align;
    }
}

/**
 * @internal
 */
export class DirectionsContainerGlyph extends EffectGlyph {
    private _directions: Set<Direction>;

    private _barBeginGlyphs: Glyph[] = [];
    private _barEndGlyphs: Glyph[] = [];

    public constructor(x: number, y: number, directions: Set<Direction>) {
        super(x, y);
        this._directions = directions;
    }

    public override doLayout(): void {
        const d = this._directions;
        if (d.has(Direction.TargetSegnoSegno)) {
            this._barBeginGlyphs.push(new TargetDirectionGlyph([MusicFontSymbol.Segno, MusicFontSymbol.Segno]));
        }
        if (d.has(Direction.TargetSegno)) {
            this._barBeginGlyphs.push(new TargetDirectionGlyph([MusicFontSymbol.Segno]));
        }
        if (d.has(Direction.TargetDoubleCoda)) {
            this._barBeginGlyphs.push(new TargetDirectionGlyph([MusicFontSymbol.Coda, MusicFontSymbol.Coda]));
        }
        if (d.has(Direction.TargetCoda)) {
            this._barBeginGlyphs.push(new TargetDirectionGlyph([MusicFontSymbol.Coda]));
        }

        if (d.has(Direction.TargetFine)) {
            this._barEndGlyphs.push(new JumpDirectionGlyph('Fine'));
        }
        if (d.has(Direction.JumpDaDoubleCoda)) {
            this._barEndGlyphs.push(new JumpDirectionGlyph('To Double Coda'));
        }
        if (d.has(Direction.JumpDaCoda)) {
            this._barEndGlyphs.push(new JumpDirectionGlyph('To Coda'));
        }

        if (d.has(Direction.JumpDalSegnoSegno)) {
            this._barEndGlyphs.push(new JumpDirectionGlyph('D.S.S.'));
        }
        if (d.has(Direction.JumpDalSegnoSegnoAlCoda)) {
            this._barEndGlyphs.push(new JumpDirectionGlyph('D.S.S. al Coda'));
        }
        if (d.has(Direction.JumpDalSegnoSegnoAlDoubleCoda)) {
            this._barEndGlyphs.push(new JumpDirectionGlyph('D.S.S. al Double Coda'));
        }
        if (d.has(Direction.JumpDalSegnoSegnoAlFine)) {
            this._barEndGlyphs.push(new JumpDirectionGlyph('D.S.S. al Fine'));
        }

        if (d.has(Direction.JumpDalSegno)) {
            this._barEndGlyphs.push(new JumpDirectionGlyph('D.S.'));
        }
        if (d.has(Direction.JumpDalSegnoAlCoda)) {
            this._barEndGlyphs.push(new JumpDirectionGlyph('D.S. al Coda'));
        }
        if (d.has(Direction.JumpDalSegnoAlDoubleCoda)) {
            this._barEndGlyphs.push(new JumpDirectionGlyph('D.S. al Double Coda'));
        }
        if (d.has(Direction.JumpDalSegnoAlFine)) {
            this._barEndGlyphs.push(new JumpDirectionGlyph('D.S. al Fine'));
        }

        if (d.has(Direction.JumpDaCapo)) {
            this._barEndGlyphs.push(new JumpDirectionGlyph('D.C.'));
        }
        if (d.has(Direction.JumpDaCapoAlCoda)) {
            this._barEndGlyphs.push(new JumpDirectionGlyph('D.C. al Coda'));
        }
        if (d.has(Direction.JumpDaCapoAlDoubleCoda)) {
            this._barEndGlyphs.push(new JumpDirectionGlyph('D.C. al Double Coda'));
        }
        if (d.has(Direction.JumpDaCapoAlFine)) {
            this._barEndGlyphs.push(new JumpDirectionGlyph('D.C. al Fine'));
        }

        const beginHeight = this._doSideLayout(this._barBeginGlyphs);
        const endHeight = this._doSideLayout(this._barEndGlyphs);

        this.height = Math.max(beginHeight, endHeight);
    }

    private _doSideLayout(glyphs: Glyph[]): number {
        let y = 0;

        const padding = this.renderer.settings.display.effectBandPaddingBottom;

        for (const g of glyphs) {
            g.y = y;
            g.renderer = this.renderer;
            g.doLayout();

            y += g.height + padding;
        }

        return y;
    }

    /**
     * Target symbols paint from the bar start, jump texts (`D.C. al Coda`, …) right-aligned to the bar end; a text
     * may paint past either bar edge on narrow bars.
     */
    public override getBoundingBoxLeft(): number {
        let min = this._barBeginGlyphs.length > 0 ? this.x : this.x + this.width;
        for (const g of this._barEndGlyphs) {
            const left = this.x + this.width - g.width;
            if (left < min) {
                min = left;
            }
        }
        return min;
    }

    public override getBoundingBoxRight(): number {
        let max = this._barEndGlyphs.length > 0 ? this.x + this.width : this.x;
        for (const g of this._barBeginGlyphs) {
            const right = this.x + g.width;
            if (right > max) {
                max = right;
            }
        }
        return max;
    }

    public override paint(cx: number, cy: number, canvas: ICanvas): void {
        for (const begin of this._barBeginGlyphs) {
            begin.paint(cx + this.x, cy + this.y, canvas);
        }

        for (const end of this._barEndGlyphs) {
            end.paint(cx + this.x + this.width, cy + this.y, canvas);
        }
    }
}

import type { Font } from '@coderline/alphatab/model/Font';
import { type ICanvas, TextAlign, TextBaseline } from '@coderline/alphatab/platform/ICanvas';
import { EffectGlyph } from '@coderline/alphatab/rendering/glyphs/EffectGlyph';
import { LyricsRows } from '@coderline/alphatab/rendering/utils/LyricsRows';

/**
 * The lyrics of all verses at one beat, each verse on the row of the staff's {@link LyricsRows}.
 * @internal
 */
export class LyricsGlyph extends EffectGlyph {
    private _lines: string[];
    private _rows: LyricsRows | null = null;
    private _maxLineWidth: number = 0;

    public font: Font;
    public textAlign: TextAlign;

    public constructor(x: number, y: number, lines: string[], font: Font, textAlign: TextAlign = TextAlign.Center) {
        super(x, y);
        this._lines = lines;
        this.font = font;
        this.textAlign = textAlign;
    }

    public override doLayout(): void {
        super.doLayout();

        const scoreRenderer = this.renderer.scoreRenderer;
        const layout = scoreRenderer.layout!;
        const canvas = scoreRenderer.canvas!;
        canvas.font = this.font;

        const staff = this.renderer.bar.staff;
        let rows = layout.lyricsRows.get(staff);
        if (!rows) {
            rows = LyricsRows.measure(
                staff,
                canvas,
                layout.textMeasures,
                this.renderer.settings.display.lyricLinesPaddingBetween
            );
            layout.lyricsRows.set(staff, rows);
        }
        this._rows = rows;

        let maxWidth = 0;
        let height = 0;
        const lines = this._lines;
        for (let i = 0; i < lines.length; i++) {
            const line = lines[i];
            const size = layout.textMeasures.measureText(canvas, line.length > 0 ? line : ' ');
            if (size.width > maxWidth) {
                maxWidth = size.width;
            }
            if (line.length > 0) {
                height = rows.bottoms[i];
            }
        }

        this.width = Math.max(this.width, maxWidth);
        this.height = height;
        this._maxLineWidth = maxWidth;
    }

    public override getBoundingBoxLeft(): number {
        switch (this.textAlign) {
            case TextAlign.Center:
                return this.x - this._maxLineWidth / 2;
            case TextAlign.Right:
                return this.x - this._maxLineWidth;
            default:
                return this.x;
        }
    }

    public override getBoundingBoxRight(): number {
        switch (this.textAlign) {
            case TextAlign.Center:
                return this.x + this._maxLineWidth / 2;
            case TextAlign.Right:
                return this.x;
            default:
                return this.x + this._maxLineWidth;
        }
    }

    public override paint(cx: number, cy: number, canvas: ICanvas): void {
        const baselines = this._rows!.baselines;
        canvas.font = this.font;
        const oldAlign = canvas.textAlign;
        const oldBaseline = canvas.textBaseline;
        canvas.textAlign = this.textAlign;
        canvas.textBaseline = TextBaseline.Alphabetic;
        for (let i: number = 0; i < this._lines.length; i++) {
            if (this._lines[i]) {
                canvas.fillText(this._lines[i], cx + this.x, cy + this.y + baselines[i]);
            }
        }
        canvas.textAlign = oldAlign;
        canvas.textBaseline = oldBaseline;
    }
}

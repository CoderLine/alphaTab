import type { ICanvas } from '@coderline/alphatab/platform/ICanvas';
import type { ArticulationGlyph } from '@coderline/alphatab/rendering/glyphs/ArticulationGlyph';
import { EffectGlyph } from '@coderline/alphatab/rendering/glyphs/EffectGlyph';
import { ArticulationMarks } from '@coderline/alphatab/rendering/utils/ArticulationMarks';

/**
 * The articulation marks of a beat above the staff, centered on {@link x} and stacked upwards in
 * {@link ArticulationMarks.stackOrder} from the bottom of the glyph.
 * @internal
 */
export class ArticulationStackGlyph extends EffectGlyph {
    private readonly _marks: number;
    private readonly _staccatoScale: number;
    private readonly _bottomClearance: number;
    private _glyphs: ArticulationGlyph[] = [];

    /**
     * @param marks the marks as bit set of {@link ArticulationMarks.ofBeat}.
     * @param staccatoScale the scale of the staccato dot.
     * @param bottomClearance the space kept free below the lowest mark, part of the glyph height.
     */
    public constructor(x: number, y: number, marks: number, staccatoScale: number, bottomClearance: number) {
        super(x, y);
        this._marks = marks;
        this._staccatoScale = staccatoScale;
        this._bottomClearance = bottomClearance;
    }

    public override doLayout(): void {
        const padding = this.renderer.smuflMetrics.onNoteEffectPadding;
        const glyphs: ArticulationGlyph[] = [];
        let width = 0;
        let height = 0;
        for (const mark of ArticulationMarks.stackOrder) {
            if (ArticulationMarks.has(this._marks, mark)) {
                const g = ArticulationMarks.createGlyph(mark, true, this._staccatoScale);
                g.renderer = this.renderer;
                g.doLayout();
                if (glyphs.length > 0) {
                    height += padding;
                }
                height += g.height;
                if (g.width > width) {
                    width = g.width;
                }
                glyphs.push(g);
            }
        }

        let y = height;
        height += this._bottomClearance;
        for (const g of glyphs) {
            y -= g.height;
            g.y = y;
            y -= padding;
        }

        this._glyphs = glyphs;
        this.width = width;
        this.height = height;
    }

    public override getBoundingBoxLeft(): number {
        return this.x - this.width / 2;
    }

    public override getBoundingBoxRight(): number {
        return this.x + this.width / 2;
    }

    public override paint(cx: number, cy: number, canvas: ICanvas): void {
        for (const g of this._glyphs) {
            g.paint(cx + this.x, cy + this.y, canvas);
        }
    }
}

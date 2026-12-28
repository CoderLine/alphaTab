import type { Color } from '@coderline/alphatab/model/Color';
import type { ICanvas } from '@coderline/alphatab/platform/ICanvas';
import { BowPiece } from '@coderline/alphatab/rendering/bows/Bow';
import { BowShape } from '@coderline/alphatab/rendering/bows/BowShape';
import { Glyph } from '@coderline/alphatab/rendering/glyphs/Glyph';

/**
 * A parenthesis drawn as a vertical bow over the glyph's height, outlined in {@link doLayout}.
 * @internal
 */
export class GhostParenthesisGlyph extends Glyph {
    /** Whether this is the opening parenthesis, before the notes. */
    public readonly isOpen: boolean;

    public colorOverride?: Color;

    private readonly _bow: BowPiece = new BowPiece();
    private readonly _centre: number[] = new Array<number>(8).fill(0);

    public constructor(isOpen: boolean) {
        super(0, 0);
        this.isOpen = isOpen;
    }

    /** Sets the width and outlines the bow; the height must be final. */
    public override doLayout(): void {
        super.doLayout();
        const metrics = this.renderer.smuflMetrics;
        const width = metrics.ghostParenthesisWidth;
        this.width = width + metrics.ghostParenthesisPadding;
        const x = this.isOpen ? width : metrics.ghostParenthesisPadding;
        const height = this.height;
        BowShape.outlineBow(
            x,
            this.isOpen ? height : 0,
            x,
            this.isOpen ? 0 : height,
            true,
            width * 0.75,
            0,
            metrics.tieMidpointThickness,
            this._centre,
            this._bow
        );
    }

    public override paint(cx: number, cy: number, canvas: ICanvas): void {
        const c = canvas.color;
        if (this.colorOverride) {
            canvas.color = this.colorOverride;
        }
        this._bow.paint(cx + this.x, cy + this.y, canvas);
        canvas.color = c;
    }
}

import type { MusicFontSymbol } from '@coderline/alphatab/model/MusicFontSymbol';
import { MusicFontGlyph } from '@coderline/alphatab/rendering/glyphs/MusicFontGlyph';

/**
 * An articulation mark centered on its x position, with {@link y} as the top of its bounding box.
 * @internal
 */
export class ArticulationGlyph extends MusicFontGlyph {
    public constructor(x: number, y: number, symbol: MusicFontSymbol, scale: number) {
        super(x, y, scale, symbol);
        this.center = true;
    }

    public override getBoundingBoxTop(): number {
        return this.y;
    }

    public override doLayout(): void {
        super.doLayout();
        this.offsetY = this.renderer.smuflMetrics.glyphTop.get(this.symbol)! * this.glyphScale;
    }
}

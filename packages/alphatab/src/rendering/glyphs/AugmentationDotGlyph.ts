import { MusicFontSymbol } from '@coderline/alphatab/model/MusicFontSymbol';
import { MusicFontGlyph } from '@coderline/alphatab/rendering/glyphs/MusicFontGlyph';

/**
 * @internal
 */
export class AugmentationDotGlyph extends MusicFontGlyph {
    public constructor(x: number, y: number, scale: number) {
        super(x, y, scale, MusicFontSymbol.AugmentationDot);
    }

    public override doLayout(): void {
        super.doLayout();
        this.offsetX = this.width / 2;
        this.width *= 1.5;
    }
}

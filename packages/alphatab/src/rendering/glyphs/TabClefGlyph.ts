import { MusicFontSymbol } from '@coderline/alphatab/model/MusicFontSymbol';
import { ClefGlyph } from '@coderline/alphatab/rendering/glyphs/ClefGlyph';
import { MusicFontGlyph } from '@coderline/alphatab/rendering/glyphs/MusicFontGlyph';
import type { IHeaderRodSink } from '@coderline/alphatab/rendering/staves/HeaderProfile';

/**
 * @internal
 */
export class TabClefGlyph extends MusicFontGlyph {
    constructor(x: number, y: number) {
        super(x, y, 1, MusicFontSymbol.SixStringTabClef);
    }
    public static getSymbol(stringCount: number): MusicFontSymbol {
        return stringCount <= 4 ? MusicFontSymbol.FourStringTabClef : MusicFontSymbol.SixStringTabClef;
    }

    public override doLayout(): void {
        this.symbol = TabClefGlyph.getSymbol(this.renderer.bar.staff.tuning.length);
        this.center = true;
        super.doLayout();
        this.width = this.renderer.smuflMetrics.glyphWidths.get(MusicFontSymbol.GClef)!;
        this.offsetX = this.width / 2;
    }

    public override registerHeaderRod(info: IHeaderRodSink): void {
        // shares the column with the standard notation clefs, left aligned
        const spacing = this.renderer.smuflMetrics.preBeatGlyphSpacing;
        info.addHeaderRod(ClefGlyph.HeaderRank, 0, this.width + spacing, spacing);
    }

    public override applyHeaderRod(info: IHeaderRodSink): void {
        this.x = info.getHeaderRodX(ClefGlyph.HeaderRank, 0);
    }
}

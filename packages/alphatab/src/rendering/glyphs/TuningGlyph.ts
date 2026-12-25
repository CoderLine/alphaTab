import { MusicFontSymbol } from '@coderline/alphatab/model/MusicFontSymbol';
import type { Tuning } from '@coderline/alphatab/model/Tuning';
import { type ICanvas, TextAlign, TextBaseline } from '@coderline/alphatab/platform/ICanvas';
import { GlyphGroup } from '@coderline/alphatab/rendering/glyphs/GlyphGroup';
import { TextGlyph } from '@coderline/alphatab/rendering/glyphs/TextGlyph';
import { MusicFontGlyph } from '@coderline/alphatab/rendering/glyphs/MusicFontGlyph';
import type { Color } from '@coderline/alphatab/model/Color';
import { NotationElement } from '@coderline/alphatab/NotationSettings';

/**
 * @internal
 */
export class TuningGlyph extends GlyphGroup {
    private _tuning: Tuning;
    private _trackLabel: string;

    public colorOverride?: Color;

    public constructor(x: number, y: number, tuning: Tuning, trackLabel: string) {
        super(x, y);
        this._tuning = tuning;
        this._trackLabel = trackLabel;
        this.glyphs = [];
    }

    public override doLayout() {
        if (this.glyphs!.length > 0) {
            return;
        }
        this._createGlyphs(this._tuning);
        for (const g of this.glyphs!) {
            g.renderer = this.renderer;
            g.doLayout();
        }
    }

    public override paint(cx: number, cy: number, canvas: ICanvas): void {
        const c = canvas.color;
        if (this.colorOverride) {
            canvas.color = this.colorOverride!;
        }
        super.paint(cx, cy, canvas);
        canvas.color = c;
    }

    private _createGlyphs(tuning: Tuning): void {
        const res = this.renderer.resources;
        this.height = 0;

        // Track name
        if (this._trackLabel.length > 0) {
            const trackName = new TextGlyph(
                0,
                this.height,
                this._trackLabel,
                res.elementFonts.get(NotationElement.GuitarTuning)!,
                TextAlign.Left
            );
            trackName.renderer = this.renderer;
            trackName.doLayout();
            this.height +=
                Math.max(trackName.height, trackName.font.size) +
                this.renderer.smuflMetrics.tuningGlyphStringRowPadding;
            this.addGlyph(trackName);
        }

        // Name
        if (tuning.name.length > 0) {
            const tuningName = new TextGlyph(
                0,
                this.height,
                tuning.name,
                res.elementFonts.get(NotationElement.GuitarTuning)!,
                TextAlign.Left
            );
            tuningName.renderer = this.renderer;
            tuningName.doLayout();
            this.height += tuningName.height;
            this.addGlyph(tuningName);
        }

        const circleScale = this.renderer.smuflMetrics.tuningGlyphCircleNumberScale;
        const circleHeight = this.renderer.smuflMetrics.glyphHeights.get(MusicFontSymbol.GuitarString0)! * circleScale;

        const font = res.elementFonts.get(NotationElement.GuitarTuning)!;
        const scoreRenderer = this.renderer.scoreRenderer;
        const canvas = scoreRenderer.canvas!;
        const measures = scoreRenderer.textMeasures;
        canvas.font = font;
        let nameWidth = measures.measure(canvas, ' = Gb').width;

        // strings are only listed for non-standard tunings
        let names: TextGlyph[] | null = null;
        if (!tuning.isStandard) {
            names = [];
            for (const pitch of tuning.pitches) {
                const name = new TextGlyph(
                    0,
                    0,
                    ` = ${pitch.toDisplayNameString()}`,
                    font,
                    TextAlign.Left,
                    TextBaseline.Middle
                );
                name.renderer = this.renderer;
                name.doLayout();
                nameWidth = Math.max(nameWidth, name.width);
                names.push(name);
            }
        }

        const stringColumnWidth = (circleHeight + nameWidth) * res.engravingSettings.tuningGlyphStringColumnScale;

        this.width = Math.max(
            measures.measure(canvas, this._trackLabel).width,
            Math.max(measures.measure(canvas, tuning.name).width, 2 * stringColumnWidth)
        );

        if (names !== null) {
            // Strings
            const stringsPerColumn: number = Math.ceil(tuning.tunings.length / 2.0) | 0;
            let currentX: number = 0;
            const topY = this.height + this.renderer.smuflMetrics.tuningGlyphStringRowPadding;
            let currentY: number = topY;
            for (let i = 0, j = tuning.tunings.length; i < j; i++) {
                const symbol = ((MusicFontSymbol.GuitarString0 as number) + (i + 1)) as MusicFontSymbol;
                this.addGlyph(new MusicFontGlyph(currentX, currentY + circleHeight, circleScale, symbol));

                const name = names[i];
                name.x = currentX + circleHeight;
                name.y = currentY + circleHeight / 2;
                this.addGlyph(name);
                currentY += circleHeight + this.renderer.smuflMetrics.tuningGlyphStringRowPadding;
                const bottomY = currentY;
                if (this.height < bottomY) {
                    this.height = bottomY;
                }

                if (i === stringsPerColumn - 1) {
                    currentY = topY;
                    currentX += stringColumnWidth;
                }
            }
        }
    }
}

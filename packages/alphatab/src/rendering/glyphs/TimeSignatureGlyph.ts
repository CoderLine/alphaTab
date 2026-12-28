import { GlyphGroup } from '@coderline/alphatab/rendering/glyphs/GlyphGroup';
import { MusicFontGlyph } from '@coderline/alphatab/rendering/glyphs/MusicFontGlyph';
import { MusicFontSymbol } from '@coderline/alphatab/model/MusicFontSymbol';
import { NumberGlyph } from '@coderline/alphatab/rendering/glyphs/NumberGlyph';
import { GhostParenthesisGlyph } from '@coderline/alphatab/rendering/glyphs/GhostParenthesisGlyph';
import { ElementStyleHelper } from '@coderline/alphatab/rendering/utils/ElementStyleHelper';
import { BarSubElement } from '@coderline/alphatab/model/Bar';
import { TextBaseline, type ICanvas } from '@coderline/alphatab/platform/ICanvas';
import type { IHeaderRodSink } from '@coderline/alphatab/rendering/staves/HeaderProfile';
import type { EngravingSettings } from '@coderline/alphatab/EngravingSettings';

/**
 * @internal
 */
export abstract class TimeSignatureGlyph extends GlyphGroup {
    private _numerator: number = 0;
    private _denominator: number = 0;
    private _isCommon: boolean;
    private _isFreeTime: boolean;
    public barSubElement: BarSubElement = BarSubElement.StandardNotationTimeSignature;

    /**
     * The bar header column of time signatures.
     */
    public static readonly HeaderRank: number = 400;

    /**
     * The spacing after the time signature. If negative, the default
     * {@link EngravingSettings.preBeatGlyphSpacing} is used.
     */
    public trailingSpacing: number = -1;

    public constructor(
        x: number,
        y: number,
        numerator: number,
        denominator: number,
        isCommon: boolean,
        isFreeTime: boolean
    ) {
        super(x, y);
        this._numerator = numerator;
        this._denominator = denominator;
        this._isCommon = isCommon;
        this._isFreeTime = isFreeTime;
    }

    protected abstract get commonScale(): number;
    protected abstract get numberScale(): number;

    /**
     * The height of the time signatures with the given scales, centred on their y position.
     */
    public static getHeight(metrics: EngravingSettings, numberScale: number, commonScale: number): number {
        let digitHeight = 0;
        for (let digit = 0; digit < 10; digit++) {
            digitHeight = Math.max(digitHeight, metrics.glyphHeights.get(NumberGlyph.getSymbol(digit))!);
        }
        // numerator and denominator are moved off the centre by the unscaled height of their digits
        const numbers = (1 + numberScale) * digitHeight;
        const common =
            commonScale *
            Math.max(
                metrics.glyphHeights.get(MusicFontSymbol.TimeSigCommon)!,
                metrics.glyphHeights.get(MusicFontSymbol.TimeSigCutCommon)!
            );
        const freeTime = TimeSignatureGlyph._getFreeTimeNumberHeight(metrics) * 2;
        return Math.max(numbers, common, freeTime);
    }

    private static _getFreeTimeNumberHeight(metrics: EngravingSettings): number {
        return metrics.oneStaffSpace * 2;
    }

    public override paint(cx: number, cy: number, canvas: ICanvas): void {
        const previousColor = ElementStyleHelper.applyBar(canvas, this.barSubElement, this.renderer.bar);
        try {
            super.paint(cx, cy, canvas);
        } finally {
            ElementStyleHelper.restore(canvas, previousColor);
        }
    }

    public override registerHeaderRod(info: IHeaderRodSink): void {
        // center aligned: time signatures differ in size across staff types (e.g. tabs)
        const half = this.width / 2;
        const spacing =
            this.trailingSpacing >= 0 ? this.trailingSpacing : this.renderer.smuflMetrics.preBeatGlyphSpacing;
        info.addHeaderRod(TimeSignatureGlyph.HeaderRank, half, half + spacing, spacing);
    }

    public override applyHeaderRod(info: IHeaderRodSink): void {
        this.x = info.getHeaderRodX(TimeSignatureGlyph.HeaderRank, this.width / 2);
    }

    public override doLayout(): void {
        if (this._isCommon && this._numerator === 2 && this._denominator === 2) {
            const common: MusicFontGlyph = new MusicFontGlyph(0, 0, this.commonScale, MusicFontSymbol.TimeSigCutCommon);
            this.addGlyph(common);
            super.doLayout();
        } else if (this._isCommon && this._numerator === 4 && this._denominator === 4) {
            const common: MusicFontGlyph = new MusicFontGlyph(0, 0, this.commonScale, MusicFontSymbol.TimeSigCommon);
            this.addGlyph(common);
            super.doLayout();
        } else {
            const numerator: NumberGlyph = new NumberGlyph(0, 0, this._numerator, TextBaseline.Top, this.numberScale);
            const denominator: NumberGlyph = new NumberGlyph(
                0,
                0,
                this._denominator,
                TextBaseline.Bottom,
                this.numberScale
            );
            this.addGlyph(numerator);
            this.addGlyph(denominator);
            super.doLayout();

            const glyphSpace = this.width;
            numerator.x = (glyphSpace - numerator.width) / 2;
            denominator.x = (glyphSpace - denominator.width) / 2;

            this.width = Math.max(numerator.x + numerator.width, denominator.x + denominator.width);
        }

        if (this._isFreeTime) {
            const numberHeight = TimeSignatureGlyph._getFreeTimeNumberHeight(this.renderer.smuflMetrics);
            const openParenthesis = new GhostParenthesisGlyph(true);
            openParenthesis.renderer = this.renderer;
            openParenthesis.y = -numberHeight;
            openParenthesis.height = numberHeight * 2;
            openParenthesis.doLayout();

            for (const g of this.glyphs!) {
                g.x += openParenthesis.width;
            }
            this.width += openParenthesis.width;

            this.addGlyph(openParenthesis);

            const closeParenthesis = new GhostParenthesisGlyph(false);
            closeParenthesis.renderer = this.renderer;
            closeParenthesis.x = this.width;
            closeParenthesis.y = -numberHeight;
            closeParenthesis.height = numberHeight * 2;
            closeParenthesis.doLayout();
            this.addGlyph(closeParenthesis);
            this.width += closeParenthesis.width;
        }
    }
}

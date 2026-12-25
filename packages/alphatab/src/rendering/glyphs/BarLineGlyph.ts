import { CanvasHelper, type ICanvas } from '@coderline/alphatab/platform/ICanvas';
import { Glyph } from '@coderline/alphatab/rendering/glyphs/Glyph';
import { BarLineStyle } from '@coderline/alphatab/model/Bar';
import { LeftToRightLayoutingGlyphGroup } from '@coderline/alphatab/rendering/glyphs/LeftToRightLayoutingGlyphGroup';
import type { LineBarRenderer } from '@coderline/alphatab/rendering/LineBarRenderer';
import { ElementStyleHelper } from '@coderline/alphatab/rendering/utils/ElementStyleHelper';
import { MusicFontSymbol } from '@coderline/alphatab/model/MusicFontSymbol';
import type { IHeaderRodSink } from '@coderline/alphatab/rendering/staves/HeaderProfile';

/**
 * @internal
 */
abstract class BarLineGlyphBase extends Glyph {
    public override doLayout(): void {
        this.width = this.renderer.smuflMetrics.thinBarlineThickness;
    }

    public override paint(cx: number, cy: number, canvas: ICanvas): void {
        this.paintExtended(cx, cy, canvas, this.height);
    }

    public abstract paintExtended(cx: number, cy: number, canvas: ICanvas, newHeight: number): void;
}

/**
 * @internal
 */
class BarLineLightGlyph extends BarLineGlyphBase {
    private _isRepeat: boolean;
    constructor(x: number, y: number, isRepeat: boolean) {
        super(x, y);
        this._isRepeat = isRepeat;
    }

    public override doLayout(): void {
        this.width = this._isRepeat
            ? this.renderer.smuflMetrics.repeatEndingLineThickness
            : this.renderer.smuflMetrics.thinBarlineThickness;
    }

    public override paintExtended(cx: number, cy: number, canvas: ICanvas, newHeight: number): void {
        canvas.fillRect(cx + this.x, cy + this.y, this.renderer.smuflMetrics.thinBarlineThickness, newHeight);
    }
}

/**
 * @internal
 */
class BarLineDottedGlyph extends BarLineGlyphBase {
    public override paintExtended(cx: number, cy: number, canvas: ICanvas, newHeight: number): void {
        const circleRadius: number = this.renderer.smuflMetrics.thinBarlineThickness / 2;

        const lineHeight = (this.renderer as LineBarRenderer).getLineHeight(1);

        let circleY = cy + this.y + lineHeight * 0.5 + circleRadius;

        const bottom = cy + this.y + newHeight;
        while (circleY < bottom) {
            canvas.fillCircle(cx + this.x, circleY, circleRadius);
            circleY += lineHeight;
        }
    }
}

/**
 * @internal
 */
class BarLineDashedGlyph extends BarLineGlyphBase {
    public override paintExtended(cx: number, cy: number, canvas: ICanvas, newHeight: number): void {
        const dashSize: number = this.renderer.smuflMetrics.dashedBarlineDashLength;
        const x = cx + this.x - this.width / 2;
        const dashes: number = Math.ceil(newHeight / 2 / dashSize);
        const bottom = cy + this.y + newHeight;
        const dashGapLength = this.renderer.smuflMetrics.dashedBarlineGapLength;

        const lw = canvas.lineWidth;
        canvas.lineWidth = this.renderer.smuflMetrics.dashedBarlineThickness;
        canvas.beginPath();
        if (dashes < 1) {
            canvas.moveTo(x, cy + this.y);
            canvas.lineTo(x, bottom);
        } else {
            let dashY = cy + this.y;
            while (dashY < bottom) {
                canvas.moveTo(x, dashY);
                const remaining = Math.min(bottom - dashY, dashSize);
                canvas.lineTo(x, dashY + remaining);
                dashY += dashSize + dashGapLength;
            }
        }
        canvas.stroke();
        canvas.lineWidth = lw;
    }
}

/**
 * @internal
 */
class BarLineHeavyGlyph extends BarLineGlyphBase {
    public override doLayout(): void {
        this.width = this.renderer.smuflMetrics.thickBarlineThickness;
    }

    public override paintExtended(cx: number, cy: number, canvas: ICanvas, newHeight: number): void {
        canvas.fillRect(cx + this.x, cy + this.y, this.width, newHeight);
    }
}

/**
 * @internal
 */
class BarLineRepeatDotsGlyph extends BarLineGlyphBase {
    public override doLayout(): void {
        this.width = this.renderer.smuflMetrics.glyphWidths.get(MusicFontSymbol.RepeatDot)!;
    }

    public override paintExtended(cx: number, cy: number, canvas: ICanvas, _newHeight: number): void {
        const renderer = this.renderer as LineBarRenderer;

        const lineOffset = renderer.staffRowLineCount % 2 === 0 ? 1 : 0.5;

        const exactCenter = cy + this.y + this.height / 2;
        const lineHeight = renderer.getLineHeight(lineOffset);

        // SMuFL: the baseline of repeat dots seem inconsistent across fonts
        // we need to use the bounding box info to align.
        const dotTop = renderer.smuflMetrics.glyphTop.get(MusicFontSymbol.RepeatDot)!;
        const dotHeight = renderer.smuflMetrics.glyphHeights.get(MusicFontSymbol.RepeatDot)!;

        const dotOffset = dotTop - dotHeight / 2;

        for (let row = 0, count = renderer.staffRowCount; row < count; row++) {
            const center = exactCenter + renderer.getStaffRowOffset(row) + dotOffset;
            CanvasHelper.fillMusicFontSymbolSafe(
                canvas,
                cx + this.x,
                center - lineHeight,
                1,
                MusicFontSymbol.RepeatDot
            );
            CanvasHelper.fillMusicFontSymbolSafe(
                canvas,
                cx + this.x,
                center + lineHeight,
                1,
                MusicFontSymbol.RepeatDot
            );
        }
    }
}

/**
 * @internal
 */
class BarLineShortGlyph extends BarLineGlyphBase {
    public override paintExtended(cx: number, cy: number, canvas: ICanvas, _newHeight: number): void {
        const renderer = this.renderer as LineBarRenderer;
        const lines = renderer.drawnLineCount;
        const gaps = lines - 1;
        if (gaps <= 2) {
            return;
        }

        const padding = renderer.smuflMetrics.staffLineThickness / 2;
        const centerLine = (renderer.drawnLineCount - 1) / 2;
        const top = renderer.getLineY(centerLine - 1) - padding;
        const bottom = renderer.getLineY(centerLine + 1) + padding;

        canvas.fillRect(cx + this.x, cy + top, renderer.smuflMetrics.thinBarlineThickness, bottom - top);
    }
}

/**
 * @internal
 */
class BarLineTickGlyph extends BarLineGlyphBase {
    public override paintExtended(cx: number, cy: number, canvas: ICanvas, _newHeight: number): void {
        const renderer = this.renderer as LineBarRenderer;

        const lineHeight = renderer.getLineHeight(1);
        const lineY = -(lineHeight / 2) + 1;

        canvas.fillRect(cx + this.x, cy + this.y + lineY, 1, lineHeight);
    }
}

/**
 * @internal
 */
export class BarLineGlyph extends LeftToRightLayoutingGlyphGroup {
    /**
     * The bar header column of the start barline.
     */
    public static readonly HeaderRank: number = 0;

    private _isRight: boolean;
    private _extendToNextStaff: boolean;

    /**
     * Whether the barline is a single regular light line painted by this glyph itself instead of a child glyph,
     * placed at {@link _lineX}/{@link _lineY} with {@link _lineHeight}.
     */
    private _isSingleLightLine = false;
    private _lineX = 0;
    private _lineY = 0;
    private _lineHeight = 0;

    public constructor(isRight: boolean, extendToNextStaff: boolean) {
        super();
        this._isRight = isRight;
        this._extendToNextStaff = extendToNextStaff;
    }

    public override doLayout(): void {
        const bar = this._isRight ? this.renderer.lastBar : this.renderer.bar;
        const masterBar = bar.masterBar;
        const actualLineType = this._isRight
            ? bar.getActualBarLineRight()
            : bar.getActualBarLineLeft(this.renderer.index === 0);

        const isRepeatHeavy = (this._isRight && masterBar.isRepeatEnd) || (!this._isRight && masterBar.isRepeatStart);

        // ensure we don't draw the same line type twice (we prefer drawing it as part of the "right" line)
        let previousLineType = BarLineStyle.Automatic;
        if (!this._isRight) {
            const previousRenderer = this.renderer.previousRenderer;
            if (previousRenderer && previousRenderer.staff === this.renderer.staff) {
                previousLineType = previousRenderer.lastBar.getActualBarLineRight();
                if (actualLineType === previousLineType) {
                    return;
                }
            }
        }

        if (this._isRight) {
            if (masterBar.isRepeatEnd) {
                this.addGlyph(new BarLineRepeatDotsGlyph(0, 0));
                this.width += this.renderer.smuflMetrics.repeatBarlineDotSeparation;
            }
        }

        switch (actualLineType) {
            case BarLineStyle.Dashed:
                this.addGlyph(new BarLineDashedGlyph(0, 0));
                break;
            case BarLineStyle.Dotted:
                this.addGlyph(new BarLineDottedGlyph(0, 0));
                break;
            case BarLineStyle.Heavy:
                // use previous heavy bar (no double heavy)
                if (previousLineType !== BarLineStyle.LightHeavy && previousLineType !== BarLineStyle.HeavyHeavy) {
                    this.addGlyph(new BarLineHeavyGlyph(0, 0));
                }
                break;
            case BarLineStyle.HeavyHeavy:
                // use previous heavy bar (no double heavy)
                if (previousLineType !== BarLineStyle.LightHeavy && previousLineType !== BarLineStyle.Heavy) {
                    this.addGlyph(new BarLineHeavyGlyph(0, 0));
                }
                this.width += this.renderer.smuflMetrics.barlineSeparation;
                this.addGlyph(new BarLineHeavyGlyph(0, 0));
                break;
            case BarLineStyle.HeavyLight:
                // use previous heavy bar (no double heavy)
                if (
                    previousLineType !== BarLineStyle.LightHeavy &&
                    previousLineType !== BarLineStyle.Heavy &&
                    previousLineType !== BarLineStyle.HeavyHeavy
                ) {
                    this.addGlyph(new BarLineHeavyGlyph(0, 0));
                }
                this.width += this.renderer.smuflMetrics.thinThickBarlineSeparation;
                this.addGlyph(new BarLineLightGlyph(0, 0, isRepeatHeavy));
                break;

            case BarLineStyle.LightHeavy:
                // use previous light bar
                if (
                    previousLineType !== BarLineStyle.HeavyLight &&
                    previousLineType !== BarLineStyle.Regular &&
                    previousLineType !== BarLineStyle.LightLight
                ) {
                    this.addGlyph(new BarLineLightGlyph(0, 0, isRepeatHeavy));
                }
                this.width += this.renderer.smuflMetrics.thinThickBarlineSeparation;
                this.addGlyph(new BarLineHeavyGlyph(0, 0));
                break;
            case BarLineStyle.LightLight:
                // use previous light bar
                if (previousLineType !== BarLineStyle.HeavyLight && previousLineType !== BarLineStyle.Regular) {
                    this.addGlyph(new BarLineLightGlyph(0, 0, isRepeatHeavy));
                }
                this.width += this.renderer.smuflMetrics.barlineSeparation;
                this.addGlyph(new BarLineLightGlyph(0, 0, isRepeatHeavy));
                break;
            case BarLineStyle.None:
                break;
            case BarLineStyle.Regular:
                // use previous light bar
                if (previousLineType !== BarLineStyle.HeavyLight && previousLineType !== BarLineStyle.LightLight) {
                    if (this.isEmpty && !(!this._isRight && masterBar.isRepeatStart)) {
                        this._addSingleLightLine(isRepeatHeavy);
                    } else {
                        this.addGlyph(new BarLineLightGlyph(0, 0, isRepeatHeavy));
                    }
                }
                break;
            case BarLineStyle.Short:
                this.addGlyph(new BarLineShortGlyph(0, 0));
                break;

            case BarLineStyle.Tick:
                this.addGlyph(new BarLineTickGlyph(0, 0));
                break;
        }

        if (!this._isRight) {
            if (masterBar.isRepeatStart) {
                this.width += this.renderer.smuflMetrics.repeatBarlineDotSeparation;
                this.addGlyph(new BarLineRepeatDotsGlyph(0, 0));
            }
        }

        const lineRenderer = this.renderer as LineBarRenderer;

        const lineYOffset = lineRenderer.smuflMetrics.staffLineThickness;
        let top: number = this.y;
        let bottom: number = this.y;
        if (
            lineRenderer.drawnLineCount < 2 ||
            lineRenderer.getLineHeight(lineRenderer.drawnLineCount - 1) < lineRenderer.minStaffRowHeight ||
            (!this._isRight && lineRenderer.isFirstOfStaff) ||
            (this._isRight && lineRenderer.isLastOfStaff)
        ) {
            top -= lineYOffset;
            // without staff lines the layout covers the first staff row, so cached header profiles do not depend
            // on the bar height; the painted length follows the renderer height at paint time
            bottom += lineRenderer.drawnLineCount === 0 ? Math.ceil(lineRenderer.staffRowHeight) : lineRenderer.height;
        } else {
            top += lineRenderer.getLineY(0) - lineYOffset / 2;
            bottom += lineRenderer.getLineY(lineRenderer.drawnLineCount - 1) + lineYOffset / 2;
        }

        const h: number = bottom - top;

        // round up to have pixel-aligned bar lines, x-shift will be used during rendering
        // to avoid shifting again all glyphs
        let xShift = 0;
        if (this._extendToNextStaff && this._isRight) {
            const fullWidth = Math.ceil(this.width);
            xShift = fullWidth - this.width;
            this.width = fullWidth;
        }

        if (this._isSingleLightLine) {
            this._lineY = top;
            this._lineX += xShift;
            this._lineHeight = h;
        }
        const glyphs = this.glyphs;
        if (glyphs) {
            for (const g of glyphs) {
                g.y = top;
                g.x += xShift;
                g.height = h;
            }
        }
    }

    /**
     * Lays out the line like {@link addGlyph} would lay out a {@link BarLineLightGlyph}.
     */
    private _addSingleLightLine(isRepeat: boolean) {
        const metrics = this.renderer.smuflMetrics;
        this._isSingleLightLine = true;
        this._lineX = this.width;
        const lineWidth = isRepeat ? metrics.repeatEndingLineThickness : metrics.thinBarlineThickness;
        this.width = this._lineX + lineWidth + this.gap;
    }

    public override get isEmpty(): boolean {
        return !this._isSingleLightLine && super.isEmpty;
    }

    public override getBoundingBoxTop(): number {
        return this._isSingleLightLine ? this._lineY : super.getBoundingBoxTop();
    }

    public override getBoundingBoxBottom(): number {
        return this._isSingleLightLine ? this._lineY + this._lineHeight : super.getBoundingBoxBottom();
    }

    public override registerHeaderRod(info: IHeaderRodSink): void {
        if (!this._isRight) {
            info.addHeaderRod(BarLineGlyph.HeaderRank, 0, this.width, 0);
        }
    }

    public override applyHeaderRod(info: IHeaderRodSink): void {
        if (!this._isRight) {
            this.x = info.getHeaderRodX(BarLineGlyph.HeaderRank, 0);
        }
    }

    public override paint(cx: number, cy: number, canvas: ICanvas): void {
        const lines = this.glyphs;
        if (!lines && !this._isSingleLightLine) {
            return;
        }

        const renderer = this.renderer as LineBarRenderer;
        const previousColor = ElementStyleHelper.applyBar(
            canvas,
            renderer.barLineBarSubElement,
            this.renderer.bar,
            true
        );
        try {
            // extending across systems needs some more dynamic lookup, we do that during drawing
            // as during layout things are still moving
            let actualLineHeight = this.height;
            const thisStaff = renderer.staff!;
            const allStaves = thisStaff.system.allStaves;
            let isExtended = false;
            if (this._extendToNextStaff && thisStaff.index < allStaves.length - 1) {
                const nextStaff = allStaves[thisStaff.index + 1];
                const lineTop = thisStaff.y + renderer.y;
                const lineBottom = nextStaff.y + nextStaff.topOverflow + renderer.smuflMetrics.staffLineThickness;
                actualLineHeight = lineBottom - lineTop;
                isExtended = true;
            } else if (renderer.drawnLineCount === 0) {
                // the height of the renderer is final only once the staff is finalized (e.g. numbered voice rows)
                actualLineHeight = renderer.smuflMetrics.staffLineThickness + renderer.height;
                isExtended = true;
            }

            if (this._isSingleLightLine) {
                canvas.fillRect(
                    cx + this._lineX,
                    cy + this._lineY,
                    renderer.smuflMetrics.thinBarlineThickness,
                    isExtended ? actualLineHeight : this._lineHeight
                );
            } else {
                for (const line of lines!) {
                    if (isExtended) {
                        (line as BarLineGlyphBase).paintExtended(cx, cy, canvas, actualLineHeight);
                    } else {
                        (line as BarLineGlyphBase).paint(cx, cy, canvas);
                    }
                }
            }
        } finally {
            ElementStyleHelper.restore(canvas, previousColor);
        }
    }
}

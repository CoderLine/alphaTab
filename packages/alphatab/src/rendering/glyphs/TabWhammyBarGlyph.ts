import { type Beat, BeatSubElement } from '@coderline/alphatab/model/Beat';
import { BendPoint } from '@coderline/alphatab/model/BendPoint';
import { BendStyle } from '@coderline/alphatab/model/BendStyle';
import { WhammyType } from '@coderline/alphatab/model/WhammyType';
import { NotationElement, NotationMode } from '@coderline/alphatab/NotationSettings';
import { type ICanvas, TextAlign, TextBaseline } from '@coderline/alphatab/platform/ICanvas';
import type { BarRendererBase } from '@coderline/alphatab/rendering/BarRendererBase';
import { BeatXPosition } from '@coderline/alphatab/rendering/BeatXPosition';
import { EffectGlyph } from '@coderline/alphatab/rendering/glyphs/EffectGlyph';
import { TabBendGlyph } from '@coderline/alphatab/rendering/glyphs/TabBendGlyph';
import { ElementStyleHelper } from '@coderline/alphatab/rendering/utils/ElementStyleHelper';

/**
 * @internal
 */
export class TabWhammyBarGlyph extends EffectGlyph {
    private _beat: Beat;
    private _renderPoints: BendPoint[];
    private _isSimpleDip: boolean = false;

    public originalTopOffset = 0;
    public originalBottomOffset = 0;
    public topOffset = 0;
    public bottomOffset = 0;

    public constructor(beat: Beat) {
        super(0, 0);
        this._beat = beat;
        this._renderPoints = this._createRenderingPoints(beat);
    }

    /** Right edge may reach into the next renderer's x for cross-bar curves. */
    public override getBoundingBoxLeft(): number {
        if (this._isSimpleDip) {
            return this.renderer.getBeatX(this._beat, BeatXPosition.OnNotes, true);
        }
        return this.renderer.getBeatX(this._beat, BeatXPosition.MiddleNotes, true);
    }

    public override getBoundingBoxRight(): number {
        if (this._isSimpleDip) {
            return this.renderer.getBeatX(this._beat, BeatXPosition.PostNotes, true);
        }
        const endRenderer = this._endRenderer();
        if (endRenderer) {
            const nextBeat = this._beat.nextBeat!;
            return endRenderer.x - this.renderer.x + endRenderer.getBeatX(nextBeat, this._endPosition(nextBeat), true);
        }
        return (
            this.renderer.getBeatX(this._beat, BeatXPosition.EndBeat) - this.renderer.smuflMetrics.postNoteEffectPadding
        );
    }

    /**
     * The renderer of the next beat when the line runs to that beat (next beat in the same bar, or a whammy of its
     * own on the same staff); null when it ends at the end of this beat.
     */
    private _endRenderer(): BarRendererBase | null {
        const nextBeat = this._beat.nextBeat;
        if (!nextBeat) {
            return null;
        }
        const nextRenderer = this.renderer.scoreRenderer.layout!.getRendererForBar(
            this.renderer.staff!.staffId,
            nextBeat.voice.bar
        );
        if (
            !nextRenderer ||
            nextRenderer.staff !== this.renderer.staff ||
            (nextRenderer !== this.renderer && !nextBeat.hasWhammyBar)
        ) {
            return null;
        }
        return nextRenderer;
    }

    private _endPosition(nextBeat: Beat): BeatXPosition {
        return nextBeat.hasWhammyBar &&
            (this.renderer.settings.notation.notationMode !== NotationMode.SongBook ||
                nextBeat.whammyBarType !== WhammyType.Dip)
            ? BeatXPosition.MiddleNotes
            : BeatXPosition.PreNotes;
    }

    private _createRenderingPoints(beat: Beat): BendPoint[] {
        // advanced rendering
        if (beat.whammyBarType === WhammyType.Custom) {
            return beat.whammyBarPoints!;
        }
        const renderingPoints: BendPoint[] = [];
        // Guitar Pro Rendering Note:
        // Last point of bend is always at end of the beat even
        // though it might not be 100% correct from timing perspective.
        switch (beat.whammyBarType) {
            case WhammyType.Dive:
            case WhammyType.Hold:
            case WhammyType.PrediveDive:
            case WhammyType.Predive:
                renderingPoints.push(new BendPoint(0, beat.whammyBarPoints![0].value));
                renderingPoints.push(new BendPoint(BendPoint.MaxPosition, beat.whammyBarPoints![1].value));
                break;
            case WhammyType.Dip:
                renderingPoints.push(new BendPoint(0, beat.whammyBarPoints![0].value));
                renderingPoints.push(new BendPoint((BendPoint.MaxPosition / 2) | 0, beat.whammyBarPoints![1].value));
                renderingPoints.push(
                    new BendPoint(BendPoint.MaxPosition, beat.whammyBarPoints![beat.whammyBarPoints!.length - 1].value)
                );
                break;
        }
        return renderingPoints;
    }

    public override doLayout(): void {
        super.doLayout();
        if (this._beat.whammyBarType === WhammyType.Custom) {
            return;
        }

        this._isSimpleDip =
            this.renderer.settings.notation.notationMode === NotationMode.SongBook &&
            this._beat.whammyBarType === WhammyType.Dip;

        const minValue: BendPoint | null = this._beat.minWhammyPoint;
        const maxValue: BendPoint | null = this._beat.maxWhammyPoint;

        let topY: number = maxValue!.value > 0 ? -this._getOffset(maxValue!.value) : 0;
        let bottomY: number = minValue!.value < 0 ? -this._getOffset(minValue!.value) : 0;

        const c = this.renderer.scoreRenderer.canvas!;
        c.font = this.renderer.resources.tablatureFont;
        const labelMeasure = this.renderer.scoreRenderer.textMeasures.measure(c, '-1');

        const labelSize = labelMeasure.height + this.renderer.smuflMetrics.tabWhammyTextPadding;

        if (
            topY !== 0 ||
            this._beat.whammyBarPoints![0].value !== 0 ||
            this.renderer.settings.notation.isNotationElementVisible(NotationElement.ZerosOnDiveWhammys)
        ) {
            topY -= labelSize;
        }

        if (bottomY !== 0) {
            if (this._isSimpleDip) {
                topY -= labelSize;
            } else {
                const bottomYWithLabel = bottomY - labelSize;
                if (bottomYWithLabel < topY) {
                    topY = bottomYWithLabel;
                }
            }
        }

        topY = Math.abs(topY);
        bottomY = Math.abs(bottomY);

        this.topOffset = topY;
        this.bottomOffset = bottomY;
        this.originalTopOffset = topY;
        this.originalBottomOffset = bottomY;

        this.height = topY + bottomY;
        this.width = 0;
    }

    private _getOffset(value: number): number {
        if (value === 0) {
            return 0;
        }
        let offset: number =
            this.renderer.smuflMetrics.tabWhammyPerHalfHeight +
            Math.log2(Math.abs(value) / 2) * this.renderer.smuflMetrics.tabWhammyPerHalfHeight;
        if (value < 0) {
            offset = -offset;
        }
        return offset;
    }

    public override paint(cx: number, cy: number, canvas: ICanvas): void {
        using _ = ElementStyleHelper.beat(canvas, BeatSubElement.StandardNotationEffects, this._beat);

        const startNoteRenderer: BarRendererBase = this.renderer;
        let startX: number = 0;
        let endX: number = 0;
        if (this._isSimpleDip) {
            startX = cx + startNoteRenderer.getBeatX(this._beat, BeatXPosition.OnNotes, true);
            endX = cx + startNoteRenderer.getBeatX(this._beat, BeatXPosition.PostNotes, true);
        } else {
            startX = cx + startNoteRenderer.getBeatX(this._beat, BeatXPosition.MiddleNotes, true);
            const endRenderer = this._endRenderer();
            if (endRenderer) {
                const nextBeat = this._beat.nextBeat!;
                endX =
                    cx -
                    startNoteRenderer.x +
                    endRenderer.x +
                    endRenderer.getBeatX(nextBeat, this._endPosition(nextBeat), true);
            } else {
                endX =
                    cx +
                    startNoteRenderer.getBeatX(this._beat!, BeatXPosition.EndBeat) -
                    startNoteRenderer.smuflMetrics.postNoteEffectPadding;
            }
        }

        const oldAlign = canvas.textAlign;
        const oldBaseLine = canvas.textBaseline;
        canvas.textAlign = TextAlign.Center;
        canvas.textBaseline = TextBaseline.Alphabetic;
        canvas.font = this.renderer.resources.tablatureFont;

        if (this._renderPoints.length >= 2) {
            const dx: number = (endX - startX) / BendPoint.MaxPosition;
            canvas.beginPath();

            const zeroY: number = cy + this.topOffset;
            let slurText: string = this._beat.whammyStyle === BendStyle.Gradual ? 'grad.' : '';
            for (let i = 0, j = this._renderPoints.length - 1; i < j; i++) {
                const firstPt: BendPoint = this._renderPoints[i];
                const secondPt: BendPoint = this._renderPoints[i + 1];
                let isFirst: boolean = i === 0;
                // draw pre-bend if previous
                if (i === 0 && firstPt.value !== 0 && !this._beat.isContinuedWhammy) {
                    this._paintWhammy(false, new BendPoint(0, 0), firstPt, startX, zeroY, dx, canvas);
                    isFirst = false;
                }
                this._paintWhammy(isFirst, firstPt, secondPt, startX, zeroY, dx, canvas, slurText);
                slurText = '';
            }
            canvas.stroke();
        }
        canvas.textAlign = oldAlign;
        canvas.textBaseline = oldBaseLine;
    }

    private _paintWhammy(
        isFirst: boolean,
        firstPt: BendPoint,
        secondPt: BendPoint,
        cx: number,
        cy: number,
        dx: number,
        canvas: ICanvas,
        slurText?: string
    ): void {
        const x1: number = cx + dx * firstPt.offset;
        const x2: number = cx + dx * secondPt.offset;
        const y1: number = cy - this._getOffset(firstPt.value);
        const y2: number = cy - this._getOffset(secondPt.value);
        if (firstPt.offset === secondPt.offset) {
            this._paintVerticalDashes(canvas, x1, y1, x2, y2);
        } else if (firstPt.value === secondPt.value) {
            this._paintHorizontalDashes(canvas, x1, y1, x2, y2);
        } else {
            canvas.moveTo(x1, y1);
            canvas.lineTo(x2, y2);
        }

        const textOffset = this.renderer.smuflMetrics.tabWhammyTextPadding;
        const zerosVisible = this.renderer.settings.notation.isNotationElementVisible(
            NotationElement.ZerosOnDiveWhammys
        );

        if (isFirst && !this._beat.isContinuedWhammy && !this._isSimpleDip) {
            if (zerosVisible) {
                canvas.fillText('0', x1, y1 - textOffset);
            }
            if (slurText) {
                canvas.fillText(slurText, x1, y1 - textOffset);
            }
        }

        if ((secondPt.value !== 0 || (zerosVisible && !this._isSimpleDip)) && firstPt.value !== secondPt.value) {
            const y = this._isSimpleDip || firstPt.offset === secondPt.offset ? Math.min(y1, y2) : y2;
            canvas.fillText(TabWhammyBarGlyph._valueLabel(secondPt.value), x2, y - textOffset);
        }
    }

    private _paintVerticalDashes(canvas: ICanvas, x1: number, y1: number, x2: number, y2: number): void {
        const dashSize: number = this.renderer.smuflMetrics.tabWhammyDashSize;
        const dashes: number = Math.abs(y2 - y1) / (dashSize * 2);
        if (dashes < 1) {
            canvas.moveTo(x1, y1);
            canvas.lineTo(x2, y2);
        } else {
            const dashEndY: number = Math.max(y1, y2);
            let dashStartY: number = Math.min(y1, y2);
            while (dashEndY > dashStartY) {
                canvas.moveTo(x1, dashStartY);
                canvas.lineTo(x1, dashStartY + dashSize);
                dashStartY += dashSize * 2;
            }
        }
        canvas.stroke();
    }

    private _paintHorizontalDashes(canvas: ICanvas, x1: number, y1: number, x2: number, y2: number): void {
        const dashSize: number = this.renderer.smuflMetrics.tabWhammyDashSize;
        const dashes: number = Math.abs(x2 - x1) / (dashSize * 2);
        if (dashes < 1) {
            canvas.moveTo(x1, y1);
            canvas.lineTo(x2, y2);
        } else {
            let dashEndX: number = Math.max(x1, x2);
            const dashStartX: number = Math.min(x1, x2);
            while (dashEndX > dashStartX) {
                canvas.moveTo(dashEndX, y1);
                canvas.lineTo(dashEndX - dashSize, y1);
                dashEndX -= dashSize * 2;
            }
        }
        canvas.stroke();
    }

    /** The label of a whammy value in quarter tones: sign, full steps and quarter steps; "0" for no pitch change. */
    private static _valueLabel(value: number): string {
        let quarters: number = Math.abs(value);
        let label: string = value < 0 ? '-' : '';
        if (quarters >= 4) {
            const steps: number = (quarters / 4) | 0;
            label += steps;
            quarters -= steps * 4;
        } else if (quarters === 0) {
            label += '0';
        }
        if (quarters > 0) {
            label += TabBendGlyph.getFractionSign(quarters);
        }
        return label;
    }
}

import { BeatSubElement } from '@coderline/alphatab/model/Beat';
import type { Duration } from '@coderline/alphatab/model/Duration';
import type { ICanvas } from '@coderline/alphatab/platform/ICanvas';
import { MusicFontGlyph } from '@coderline/alphatab/rendering/glyphs/MusicFontGlyph';
import { ScoreRestGlyph } from '@coderline/alphatab/rendering/glyphs/ScoreRestGlyph';
import { ElementStyleHelper } from '@coderline/alphatab/rendering/utils/ElementStyleHelper';

/**
 * @internal
 */
export class TabRestGlyph extends MusicFontGlyph {
    private _isVisibleRest: boolean;

    public constructor(x: number, y: number, isVisibleRest: boolean, duration: Duration, scale: number) {
        super(x, y, scale, ScoreRestGlyph.getSymbol(duration));
        this._isVisibleRest = isVisibleRest;
    }

    public override doLayout(): void {
        super.doLayout();
    }

    public override getBoundingBoxTop(): number {
        // cue-sized rests are placed and collide by their scaled extent
        return this.y - this.offsetY - this.renderer.smuflMetrics.glyphTop.get(this.symbol)! * this.glyphScale;
    }

    public override paint(cx: number, cy: number, canvas: ICanvas): void {
        if (this._isVisibleRest) {
            const previousColor = ElementStyleHelper.applyBeat(canvas, BeatSubElement.GuitarTabRests, this.beat!);
            try {
                super.paint(cx, cy, canvas);
            } finally {
                ElementStyleHelper.restore(canvas, previousColor);
            }
        }
    }
}

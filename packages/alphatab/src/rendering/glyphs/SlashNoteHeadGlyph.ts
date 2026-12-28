import { EngravingSettings } from '@coderline/alphatab/EngravingSettings';
import { type Beat, BeatSubElement } from '@coderline/alphatab/model/Beat';
import { Duration } from '@coderline/alphatab/model/Duration';
import { MusicFontSymbol } from '@coderline/alphatab/model/MusicFontSymbol';
import { NoteSubElement } from '@coderline/alphatab/model/Note';
import type { ICanvas } from '@coderline/alphatab/platform/ICanvas';
import type { Glyph } from '@coderline/alphatab/rendering/glyphs/Glyph';
import { NoteHeadGlyphBase } from '@coderline/alphatab/rendering/glyphs/NoteHeadGlyph';
import type { LineBarRenderer } from '@coderline/alphatab/rendering/LineBarRenderer';
import { ElementStyleHelper } from '@coderline/alphatab/rendering/utils/ElementStyleHelper';

/**
 * @internal
 */
export class SlashNoteHeadGlyph extends NoteHeadGlyphBase {
    public beatEffects: Map<string, Glyph> = new Map();
    public noteHeadElement: NoteSubElement = NoteSubElement.SlashNoteHead;
    public effectElement: BeatSubElement = BeatSubElement.SlashEffects;

    public stemX: number = 0;

    public constructor(x: number, y: number, beat: Beat) {
        super(x, y, beat.isCueSized ? EngravingSettings.GraceScale : 1, SlashNoteHeadGlyph.getSymbol(beat.duration));
        this.beat = beat;
    }

    public override paint(cx: number, cy: number, canvas: ICanvas): void {
        const previousColor =
            this.beat!.notes.length === 0
                ? undefined
                : ElementStyleHelper.applyNote(canvas, this.noteHeadElement, this.beat!.notes[0]);
        try {
            super.paint(cx, cy, canvas);
            this._paintEffects(cx, cy, canvas);
        } finally {
            ElementStyleHelper.restore(canvas, previousColor);
        }
    }
    private _paintEffects(cx: number, cy: number, canvas: ICanvas) {
        const previousColor = ElementStyleHelper.applyBeat(canvas, this.effectElement, this.beat!);
        try {
            for (const g of this.beatEffects.values()) {
                g.paint(cx + this.x, cy + this.y, canvas);
            }
        } finally {
            ElementStyleHelper.restore(canvas, previousColor);
        }
    }

    public override doLayout(): void {
        super.doLayout();

        const lr = this.renderer as LineBarRenderer;
        const effectSpacing: number = lr.smuflMetrics.onNoteEffectPadding;
        let effectY = lr.smuflMetrics.glyphHeights.get(this.symbol)!;

        let minEffectY = Number.NaN;
        let maxEffectY = Number.NaN;

        for (const g of this.beatEffects.values()) {
            g.y += effectY;
            g.x += this.width / 2;
            g.renderer = lr;
            effectY += g.height + effectSpacing;
            g.doLayout();

            if (Number.isNaN(minEffectY) || minEffectY > effectY) {
                minEffectY = effectY;
            }
            if (Number.isNaN(maxEffectY) || maxEffectY < effectY) {
                maxEffectY = effectY;
            }
        }

        if (!Number.isNaN(minEffectY)) {
            lr.registerBeatEffectOverflowsForBeat(this.beat!, minEffectY, maxEffectY);
        }

        this.stemX = this.getStemX(lr.smuflMetrics, lr.getBeatDirection(this.beat!));
    }

    public static getSymbol(duration: Duration): MusicFontSymbol {
        switch (duration) {
            case Duration.QuadrupleWhole:
            case Duration.DoubleWhole:
            case Duration.Whole:
                return MusicFontSymbol.NoteheadSlashWhiteWhole;
            case Duration.Half:
                return MusicFontSymbol.NoteheadSlashWhiteHalf;
            default:
                return MusicFontSymbol.NoteheadSlashHorizontalEnds;
        }
    }
}

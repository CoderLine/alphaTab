import type { Bar } from '@coderline/alphatab/model/Bar';
import { BeatSubElement } from '@coderline/alphatab/model/Beat';
import type { Font } from '@coderline/alphatab/model/Font';
import type { ICanvas } from '@coderline/alphatab/platform/ICanvas';
import { AdditionalLyricsGlyph } from '@coderline/alphatab/rendering/glyphs/AdditionalLyricsGlyph';
import { EffectGlyph } from '@coderline/alphatab/rendering/glyphs/EffectGlyph';
import type { BarLayoutingInfo } from '@coderline/alphatab/rendering/staves/BarLayoutingInfo';
import { ElementStyleHelper } from '@coderline/alphatab/rendering/utils/ElementStyleHelper';

/**
 * The lyrics of one bar of a staff that is not displayed. For the bar renderer it is one glyph anchored to the bar.
 * It creates and places the glyphs of the syllables itself.
 * @internal
 */
export class AdditionalLyricsContainerGlyph extends EffectGlyph {
    private readonly _bar: Bar;
    private readonly _font: Font;
    public readonly syllables: AdditionalLyricsGlyph[] = [];

    public constructor(bar: Bar, font: Font) {
        super(0, 0);
        this._bar = bar;
        this._font = font;
    }

    public override doLayout(): void {
        super.doLayout();
        const verses = this._bar.staff.lyrics!;
        // the verses of each voice stand below those of the voice before
        let y = 0;
        for (const voiceIndex of this._bar.filledVoices) {
            let rank = 0;
            for (const verse of verses) {
                if (verse.voice === voiceIndex) {
                    rank++;
                }
            }
            if (rank === 0) {
                continue;
            }
            let bottom = 0;
            for (const beat of this._bar.voices[voiceIndex].beats) {
                if (AdditionalLyricsGlyph.isJoined(beat)) {
                    continue;
                }
                const glyph = new AdditionalLyricsGlyph(0, y, beat, this._font);
                glyph.renderer = this.renderer;
                glyph.band = this.band;
                glyph.doLayout();
                // also without syllables in this bar, the rows are the same in all bars
                bottom = glyph.rows!.bottoms[rank - 1];
                if (glyph.height > 0) {
                    this.syllables.push(glyph);
                    this.width += glyph.width;
                    this.height = Math.max(this.height, y + glyph.height);
                }
            }
            y += bottom + this.renderer.settings.display.effectBandPaddingBottom;
        }
    }

    /** Requires the room of the syllables at their times. */
    public override registerOverlayRods(info: BarLayoutingInfo, bandKey: number): void {
        for (const glyph of this.syllables) {
            if (glyph.width > 0) {
                const time = glyph.beat!.absoluteDisplayStart;
                info.addOverlayRod(bandKey, time, -glyph.getBoundingBoxLeft(), glyph.getBoundingBoxRight());
            }
        }
    }

    public alignSyllables(): void {
        for (const glyph of this.syllables) {
            glyph.alignToBeat();
        }
    }

    public layoutRuns(): void {
        for (const glyph of this.syllables) {
            glyph.layoutRuns();
        }
    }

    public override getBoundingBoxLeft(): number {
        let left = Number.NaN;
        for (const glyph of this.syllables) {
            const x = glyph.getBoundingBoxLeft();
            if (!(x >= left)) {
                left = Number.isNaN(x) ? left : x;
            }
        }
        return left;
    }

    public override getBoundingBoxRight(): number {
        let right = Number.NaN;
        for (const glyph of this.syllables) {
            const x = glyph.getBoundingBoxRight();
            if (!(x <= right)) {
                right = Number.isNaN(x) ? right : x;
            }
        }
        return right;
    }

    public override paint(cx: number, cy: number, canvas: ICanvas): void {
        const color = canvas.color;
        for (const glyph of this.syllables) {
            canvas.color = this.renderer.resources.additionalLyricsColor;
            ElementStyleHelper.applyBeat(canvas, BeatSubElement.Effects, glyph.beat!, false);
            glyph.paint(cx, cy + this.y, canvas);
        }
        canvas.color = color;
    }
}

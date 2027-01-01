import type { Beat } from '@coderline/alphatab/model/Beat';
import { LyricsPlacement } from '@coderline/alphatab/model/RenderStylesheet';
import { NotationElement } from '@coderline/alphatab/NotationSettings';
import type { BarRendererBase } from '@coderline/alphatab/rendering/BarRendererBase';
import type { EffectBand } from '@coderline/alphatab/rendering/EffectBand';
import { EffectBarGlyphSizing } from '@coderline/alphatab/rendering/EffectBarGlyphSizing';
import { EffectBandPlacementCategory, type EffectInfo } from '@coderline/alphatab/rendering/EffectInfo';
import { AdditionalLyricsContainerGlyph } from '@coderline/alphatab/rendering/glyphs/AdditionalLyricsContainerGlyph';
import type { EffectGlyph } from '@coderline/alphatab/rendering/glyphs/EffectGlyph';
import { LyricsGlyph } from '@coderline/alphatab/rendering/glyphs/LyricsGlyph';
import { OverlayRodPolicy } from '@coderline/alphatab/rendering/OverlayRodPolicy';

/**
 * Creates the lyrics effect for one side of the staff: a glyph on every beat with a syllable of a verse or inside
 * a hyphen or melisma run, on the cascade-primary staff (standard notation, else the next shown one) and only for the
 * `lyricsPlacement` of the score stylesheet.
 * @internal
 */
function createLyricsEffectInfo(placement: LyricsPlacement): EffectInfo {
    return {
        effectId: placement === LyricsPlacement.Above ? 'EffectLyricsAbove' : 'EffectLyrics',
        notationElement: NotationElement.EffectLyrics,
        hideOnMultiTrack: false,
        sizingMode: EffectBarGlyphSizing.SingleOnBeat,
        placementCategory: EffectBandPlacementCategory.HorizontalRow,
        overlayRodPolicy: OverlayRodPolicy.BoundingBox,
        shouldCreateGlyph: (renderer: BarRendererBase, beat: Beat): boolean => {
            const staff = beat.voice.bar.staff;
            if (
                staff.lyrics === null ||
                staff.track.score.stylesheet.lyricsPlacement !== placement ||
                !renderer.staff!.isCascadePrimary
            ) {
                return false;
            }
            for (const verse of staff.lyrics) {
                const index = verse.getSyllableIndex(beat);
                // an empty syllable occupies nothing, unless a hyphen or melisma line passes it
                if (index >= 0 && (verse.getSyllable(index).length > 0 || verse.getRunStart(index) >= 0)) {
                    return true;
                }
            }
            return false;
        },
        createNewGlyph: (renderer: BarRendererBase, beat: Beat): EffectGlyph => {
            return new LyricsGlyph(0, 0, beat, renderer.resources.elementFonts.get(NotationElement.EffectLyrics)!);
        },
        canExpand: (_from: Beat, _to: Beat): boolean => true,
        onAlignGlyphs: (band: EffectBand): void => {
            for (const g of band.glyphs) {
                (g as LyricsGlyph).alignHeldSyllables();
            }
        },
        // all bars of the system have their final positions here, runs can reach into the following bars
        finalizeBand: (band: EffectBand): void => {
            for (const g of band.glyphs) {
                (g as LyricsGlyph).layoutRuns();
            }
        }
    };
}

/**
 * @internal
 */
export const lyricsAboveEffectInfo: EffectInfo = createLyricsEffectInfo(LyricsPlacement.Above);

/**
 * @internal
 */
export const lyricsBelowEffectInfo: EffectInfo = createLyricsEffectInfo(LyricsPlacement.Below);

/**
 * Creates the effect for the lyrics of a track that is not displayed: one glyph per bar, on the first displayed part.
 * @internal
 */
function createAdditionalLyricsEffectInfo(placement: LyricsPlacement): EffectInfo {
    return {
        effectId: placement === LyricsPlacement.Above ? 'EffectAdditionalLyricsAbove' : 'EffectAdditionalLyrics',
        notationElement: NotationElement.EffectAdditionalLyrics,
        hideOnMultiTrack: true,
        sizingMode: EffectBarGlyphSizing.SingleStartBar,
        placementCategory: EffectBandPlacementCategory.HorizontalRow,
        overlayRodPolicy: OverlayRodPolicy.Glyph,
        shouldCreateGlyph: (renderer: BarRendererBase, beat: Beat): boolean =>
            beat.index === 0 &&
            beat.voice.index === 0 &&
            beat.voice.bar.staff.track.score.stylesheet.lyricsPlacement === placement &&
            renderer.scoreRenderer.layout!.additionalLyricsBar(renderer.staff!, renderer.bar.index) !== null,
        createNewGlyph: (renderer: BarRendererBase, _beat: Beat): EffectGlyph =>
            new AdditionalLyricsContainerGlyph(
                renderer.scoreRenderer.layout!.additionalLyricsBar(renderer.staff!, renderer.bar.index)!,
                renderer.resources.elementFonts.get(NotationElement.EffectAdditionalLyrics)!
            ),
        // only hyphens and lines across the bar line link the bars, see LyricsGlyph
        canExpand: (_from: Beat, _to: Beat): boolean => false,
        onAlignGlyphs: (band: EffectBand): void => {
            for (const g of band.glyphs) {
                (g as AdditionalLyricsContainerGlyph).alignSyllables();
            }
        },
        finalizeBand: (band: EffectBand): void => {
            for (const g of band.glyphs) {
                (g as AdditionalLyricsContainerGlyph).layoutRuns();
            }
        }
    };
}

/**
 * @internal
 */
export const additionalLyricsAboveEffectInfo: EffectInfo = createAdditionalLyricsEffectInfo(LyricsPlacement.Above);

/**
 * @internal
 */
export const additionalLyricsBelowEffectInfo: EffectInfo = createAdditionalLyricsEffectInfo(LyricsPlacement.Below);

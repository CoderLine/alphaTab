import type { Beat } from '@coderline/alphatab/model/Beat';
import { ModelUtils } from '@coderline/alphatab/model/ModelUtils';
import { LyricsPlacement } from '@coderline/alphatab/model/RenderStylesheet';
import { NotationElement } from '@coderline/alphatab/NotationSettings';
import type { BarRendererBase } from '@coderline/alphatab/rendering/BarRendererBase';
import type { EffectBand } from '@coderline/alphatab/rendering/EffectBand';
import { EffectBarGlyphSizing } from '@coderline/alphatab/rendering/EffectBarGlyphSizing';
import { EffectBandPlacementCategory, type EffectInfo } from '@coderline/alphatab/rendering/EffectInfo';
import type { EffectGlyph } from '@coderline/alphatab/rendering/glyphs/EffectGlyph';
import { LyricsGlyph } from '@coderline/alphatab/rendering/glyphs/LyricsGlyph';
import { OverlayRodPolicy } from '@coderline/alphatab/rendering/OverlayRodPolicy';
import type { RenderStaff } from '@coderline/alphatab/rendering/staves/RenderStaff';

/**
 * Creates the lyrics effect for one side of the staff: a glyph on every beat with a syllable of a verse or inside
 * a hyphen or melisma run, on the cascade-primary staff (standard notation, else the next shown one) and only for the
 * `lyricsPlacement` of the score stylesheet.
 * @internal
 */
function createLyricsEffectInfo(placement: LyricsPlacement, additional: boolean = false): EffectInfo {
    const element = additional ? NotationElement.EffectAdditionalLyrics : NotationElement.EffectLyrics;
    const id = additional ? 'EffectAdditionalLyrics' : 'EffectLyrics';
    return {
        effectId: placement === LyricsPlacement.Above ? `${id}Above` : id,
        notationElement: element,
        hideOnMultiTrack: additional,
        sourceStaff: additional
            ? (staff: RenderStaff) => {
                  if (
                      staff.modelStaff.index !== 0 ||
                      !staff.isCascadePrimary ||
                      staff.modelStaff.track.score.stylesheet.lyricsPlacement !== placement
                  ) {
                      return null;
                  }
                  return staff.system.layout.additionalLyricsStaff;
              }
            : undefined,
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
            if (additional) {
                const previous = beat.previousBeat;
                if (
                    previous &&
                    previous.voice === beat.voice &&
                    previous.isSingable &&
                    previous.displayStart === beat.displayStart
                ) {
                    return false;
                }
                return ModelUtils.hasLyricsAtBeat(beat, renderer.scoreRenderer.layout!.additionalVerses!);
            }
            return ModelUtils.hasLyricsAtBeat(beat);
        },
        createNewGlyph: (renderer: BarRendererBase, beat: Beat): EffectGlyph => {
            return new LyricsGlyph(
                0,
                0,
                beat,
                renderer.resources.elementFonts.get(element)!,
                additional ? renderer.scoreRenderer.layout!.additionalVerses! : beat.voice.bar.staff.lyrics!
            );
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

/** @internal */
export const additionalLyricsAboveEffectInfo = createLyricsEffectInfo(LyricsPlacement.Above, true);
/** @internal */
export const additionalLyricsBelowEffectInfo = createLyricsEffectInfo(LyricsPlacement.Below, true);

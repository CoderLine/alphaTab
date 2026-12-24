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

/**
 * Creates the lyrics effect for one side of the staff: a glyph on every beat with a syllable of a verse or inside
 * a hyphen or melisma run, on the cascade-primary staff (standard notation, else the next shown one) and only for the
 * `lyricsPlacement` of the score stylesheet.
 * @internal
 */
function createLyricsEffectInfo(placement: LyricsPlacement, shared: boolean = false): EffectInfo {
    return {
        effectId: shared ? 'SharedLyrics' : placement === LyricsPlacement.Above ? 'EffectLyricsAbove' : 'EffectLyrics',
        notationElement: NotationElement.EffectLyrics,
        hideOnMultiTrack: false,
        sizingMode: EffectBarGlyphSizing.SingleOnBeat,
        placementCategory: EffectBandPlacementCategory.HorizontalRow,
        overlayRodPolicy: OverlayRodPolicy.BoundingBox,
        shouldCreateGlyph: (renderer: BarRendererBase, beat: Beat): boolean => {
            return (
                beat.voice.bar.staff.lyrics !== null &&
                beat.voice.bar.staff.track.score.stylesheet.lyricsPlacement === placement &&
                renderer.staff!.isCascadePrimary &&
                ModelUtils.hasLyricsAtBeat(beat)
            );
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

/** Separate rows keep the part's own lyrics visible alongside those of the first track. */
export const sharedLyricsAboveEffectInfo: EffectInfo = createLyricsEffectInfo(LyricsPlacement.Above, true);
export const sharedLyricsBelowEffectInfo: EffectInfo = createLyricsEffectInfo(LyricsPlacement.Below, true);

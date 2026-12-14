import { EngravingSettings } from '@coderline/alphatab/EngravingSettings';
import type { Beat } from '@coderline/alphatab/model/Beat';
import { NotationElement } from '@coderline/alphatab/NotationSettings';
import type { BarRendererBase } from '@coderline/alphatab/rendering/BarRendererBase';
import type { EffectBand } from '@coderline/alphatab/rendering/EffectBand';
import { EffectBarGlyphSizing } from '@coderline/alphatab/rendering/EffectBarGlyphSizing';
import { EffectBandPlacementCategory, type EffectInfo } from '@coderline/alphatab/rendering/EffectInfo';
import { ArticulationStackGlyph } from '@coderline/alphatab/rendering/glyphs/ArticulationStackGlyph';
import type { EffectGlyph } from '@coderline/alphatab/rendering/glyphs/EffectGlyph';
import { NumberedBarRenderer } from '@coderline/alphatab/rendering/NumberedBarRenderer';
import { ArticulationMarks } from '@coderline/alphatab/rendering/utils/ArticulationMarks';

/**
 * The articulation marks of every beat above the cascade-primary staff, when it is not the standard notation
 * staff which shows them on its notes. Each beat's stack sits on the bottom of the band.
 * @internal
 */
export const articulationEffectInfo: EffectInfo = {
    effectId: 'EffectArticulations',
    notationElement: NotationElement.EffectArticulations,
    hideOnMultiTrack: false,
    sizingMode: EffectBarGlyphSizing.SingleOnBeat,
    placementCategory: EffectBandPlacementCategory.NoteAttached,
    shouldCreateGlyph: (renderer: BarRendererBase, beat: Beat): boolean => {
        return renderer.staff!.isCascadePrimary && ArticulationMarks.ofBeat(beat) !== 0;
    },
    createNewGlyph: (renderer: BarRendererBase, beat: Beat): EffectGlyph => {
        const marks = ArticulationMarks.ofBeat(beat);
        // numbered notation: a bolder staccato dot, clearly apart from the octave dots of the numbers
        if (renderer instanceof NumberedBarRenderer) {
            return new ArticulationStackGlyph(0, 0, marks, 1, (renderer as NumberedBarRenderer).dotSpacing);
        }
        return new ArticulationStackGlyph(0, 0, marks, EngravingSettings.GraceScale, 0);
    },
    canExpand: (_from: Beat, _to: Beat): boolean => false,
    onAlignGlyphs: (band: EffectBand): void => {
        for (const g of band.glyphs) {
            g.y = band.height - g.height;
        }
    }
};

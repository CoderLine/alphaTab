import { AutomationCloner } from '@coderline/alphatab/generated/model/AutomationCloner';
import type { Automation } from '@coderline/alphatab/model/Automation';
import type { Beat } from '@coderline/alphatab/model/Beat';
import { NotationElement } from '@coderline/alphatab/NotationSettings';
import type { BarRendererBase } from '@coderline/alphatab/rendering/BarRendererBase';
import { EffectBarGlyphSizing } from '@coderline/alphatab/rendering/EffectBarGlyphSizing';
import { EffectBandPlacementCategory, type EffectInfo } from '@coderline/alphatab/rendering/EffectInfo';
import { BarTempoGlyph } from '@coderline/alphatab/rendering/glyphs/BarTempoGlyph';
import type { EffectGlyph } from '@coderline/alphatab/rendering/glyphs/EffectGlyph';

/**
 * The tempo marks of the bar. The first rendered bar starts with the mark in effect there.
 */
function getTempoMarks(renderer: BarRendererBase): Automation[] {
    const automations = renderer.bar.masterBar.tempoAutomations;
    const marks = automations.filter(a => a.isVisible);
    if (renderer.previousRenderedMasterBar || automations.some(a => a.ratioPosition === 0)) {
        return marks;
    }
    let previous = renderer.bar.masterBar.previousMasterBar;
    while (previous && previous.tempoAutomations.length === 0) {
        previous = previous.previousMasterBar;
    }
    if (previous) {
        const mark = AutomationCloner.clone(previous.tempoAutomations[previous.tempoAutomations.length - 1]);
        mark.ratioPosition = 0;
        if (mark.isVisible) {
            marks.unshift(mark);
        }
    }
    return marks;
}

/**
 * @internal
 */
export const tempoEffectInfo: EffectInfo = {
    effectId: 'EffectTempo',
    notationElement: NotationElement.EffectTempo,
    hideOnMultiTrack: true,
    sizingMode: EffectBarGlyphSizing.SingleStartBar,
    shouldCreateGlyph: (renderer: BarRendererBase, beat: Beat): boolean => {
        return (
            beat.voice.bar.staff.index === 0 &&
            beat.voice.index === 0 &&
            beat.index === 0 &&
            getTempoMarks(renderer).length > 0
        );
    },
    createNewGlyph: (renderer: BarRendererBase, _beat: Beat): EffectGlyph => {
        return new BarTempoGlyph(getTempoMarks(renderer));
    },
    canExpand: (_from: Beat, _to: Beat): boolean => false,
    placementCategory: EffectBandPlacementCategory.SystemMarker
};

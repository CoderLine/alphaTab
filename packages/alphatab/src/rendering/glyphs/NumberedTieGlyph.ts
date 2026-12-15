import { NoteTieGlyph } from '@coderline/alphatab/rendering/glyphs/TieGlyph';
import type { NumberedBarRenderer } from '@coderline/alphatab/rendering/NumberedBarRenderer';
import { BeamDirection } from '@coderline/alphatab/rendering/utils/BeamDirection';

/**
 * @internal
 */
export class NumberedTieGlyph extends NoteTieGlyph {
    protected override shouldDrawBendSlur() {
        return (
            this.renderer.settings.notation.extendBendArrowsOnTiedNotes &&
            !!this.startNote.bendOrigin &&
            this.startNote.isTieOrigin
        );
    }

    protected override calculateTieDirection(): BeamDirection {
        return BeamDirection.Up;
    }

    protected override calculateStartY(): number {
        if (this.isLeftHandTap) {
            return super.calculateStartY();
        }
        return (this.lookupStartBeatRenderer() as NumberedBarRenderer).getNoteArcY(this.startNote);
    }

    protected override caclculateEndY(): number {
        const endNoteRenderer = this.lookupEndBeatRenderer() as NumberedBarRenderer | null;
        if (!endNoteRenderer || this.isLeftHandTap) {
            return super.caclculateEndY();
        }
        return endNoteRenderer.getNoteArcY(this.endNote);
    }
}

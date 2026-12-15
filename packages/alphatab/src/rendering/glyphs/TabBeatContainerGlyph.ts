import type { Beat } from '@coderline/alphatab/model/Beat';
import type { Note } from '@coderline/alphatab/model/Note';
import { SlideInType } from '@coderline/alphatab/model/SlideInType';
import { SlideOutType } from '@coderline/alphatab/model/SlideOutType';
import { BeatContainerGlyph } from '@coderline/alphatab/rendering/glyphs/BeatContainerGlyph';
import { TabBeatGlyph } from '@coderline/alphatab/rendering/glyphs/TabBeatGlyph';
import { TabBeatPreNotesGlyph } from '@coderline/alphatab/rendering/glyphs/TabBeatPreNotesGlyph';
import { TabBendGlyph } from '@coderline/alphatab/rendering/glyphs/TabBendGlyph';
import { TabSlideLineGlyph } from '@coderline/alphatab/rendering/glyphs/TabSlideLineGlyph';
import { TabSlurGlyph } from '@coderline/alphatab/rendering/glyphs/TabSlurGlyph';
import { TabTieGlyph } from '@coderline/alphatab/rendering/glyphs/TabTieGlyph';
import type { TabBarRenderer } from '@coderline/alphatab/rendering/TabBarRenderer';
import type { BeamDirection } from '@coderline/alphatab/rendering/utils/BeamDirection';
import type { BeamingHelper } from '@coderline/alphatab/rendering/utils/BeamingHelper';

/**
 * @internal
 */
export class TabBeatContainerGlyph extends BeatContainerGlyph {
    private _bend: TabBendGlyph | null = null;
    private _effectSlurStarts: Set<BeamDirection> | null = null;
    private _effectSlurEnds: Set<BeamDirection> | null = null;

    public constructor(beat: Beat) {
        super(beat);
        this.preNotes = new TabBeatPreNotesGlyph();
        this.onNotes = new TabBeatGlyph();
    }

    protected override drawBeamHelperAsFlags(helper: BeamingHelper): boolean {
        return helper.hasFlag((this.renderer as TabBarRenderer).drawBeamHelperAsFlags(helper), this.beat);
    }

    public override doLayout(): void {
        this._effectSlurStarts?.clear();
        this._effectSlurEnds?.clear();
        super.doLayout();
        if (this._bend) {
            this._bend.renderer = this.renderer;
            this._bend.doLayout();
            this.updateWidth();
        }
    }

    protected override createTies(n: Note): void {
        if (!n.isVisible) {
            return;
        }
        const renderer: TabBarRenderer = this.renderer as TabBarRenderer;
        if (n.isTieOrigin && renderer.showTiedNotes && n.tieDestination!.isVisible) {
            const tie: TabTieGlyph = new TabTieGlyph(`tab.tie.${n.id}`, n, n.tieDestination!, false);
            this.addTie(tie);
        }
        if (n.isTieDestination && renderer.showTiedNotes) {
            const tie: TabTieGlyph = new TabTieGlyph(`tab.tie.${n.tieOrigin!.id}`, n.tieOrigin!, n, true);
            this.addTie(tie);
        }
        if (n.isLeftHandTapped && !n.isHammerPullDestination) {
            const tapSlur: TabTieGlyph = new TabTieGlyph(`tab.tie.leftHandTap.${n.id}`, n, n, false);
            this.addTie(tapSlur);
        }
        // effect slurs: one arc per side of the beat (see TabSlurGlyph)
        // start effect slur on first beat
        if (n.isEffectSlurOrigin && n.effectSlurDestination) {
            const direction = TabTieGlyph.getBeamDirectionForString(renderer.getDisplayString(n));
            let slurStarts = this._effectSlurStarts;
            const group =
                slurStarts !== null && slurStarts.has(direction)
                    ? null
                    : TabSlurGlyph.getEffectSlurGroup(renderer, this.beat, direction);
            if (group) {
                if (!slurStarts) {
                    slurStarts = new Set<BeamDirection>();
                    this._effectSlurStarts = slurStarts;
                }
                slurStarts.add(direction);
                this.addTie(
                    new TabSlurGlyph(`tab.slur.effect.${group.startNote.id}`, group.startNote, group.endNote, false)
                );
            }
        }
        // end effect slur on last beat
        if (n.isEffectSlurDestination && n.effectSlurOrigin) {
            const direction = TabTieGlyph.getBeamDirectionForString(renderer.getDisplayString(n.effectSlurOrigin));
            let slurEnds = this._effectSlurEnds;
            const group =
                slurEnds !== null && slurEnds.has(direction)
                    ? null
                    : TabSlurGlyph.getEffectSlurGroup(renderer, n.effectSlurOrigin.beat, direction);
            if (group && group.endNote === n) {
                if (!slurEnds) {
                    slurEnds = new Set<BeamDirection>();
                    this._effectSlurEnds = slurEnds;
                }
                slurEnds.add(direction);
                this.addTie(
                    new TabSlurGlyph(`tab.slur.effect.${group.startNote.id}`, group.startNote, group.endNote, true)
                );
            }
        }
        if (n.hasUnconnectedEffectSlur(this.renderer.settings)) {
            const stub = new TabSlurGlyph(`tab.slur.unconnected.${n.id}`, n, n, false);
            stub.isDangling = true;
            this.addTie(stub);
        }
        if (n.slideInType !== SlideInType.None || n.slideOutType !== SlideOutType.None) {
            const l: TabSlideLineGlyph = new TabSlideLineGlyph(n.slideInType, n.effectiveSlideOutType, n, this);
            this.addTie(l);
        }
        if (n.hasBend) {
            if (!this._bend) {
                const bend = new TabBendGlyph();
                this._bend = bend;
                bend.renderer = this.renderer;
                this.addTie(bend);
            }
            this._bend.addBends(n);
        }
    }
}

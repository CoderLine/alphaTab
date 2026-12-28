import { EngravingSettings } from '@coderline/alphatab/EngravingSettings';
import type { Beat } from '@coderline/alphatab/model/Beat';
import type { GraceGroup } from '@coderline/alphatab/model/GraceGroup';
import { GraceType } from '@coderline/alphatab/model/GraceType';
import { ModelUtils } from '@coderline/alphatab/model/ModelUtils';
import { type Note, NoteSubElement } from '@coderline/alphatab/model/Note';
import type { TupletGroup } from '@coderline/alphatab/model/TupletGroup';
import { NotationElement } from '@coderline/alphatab/NotationSettings';
import type { ICanvas } from '@coderline/alphatab/platform/ICanvas';
import { NoteXPosition, NoteYPosition } from '@coderline/alphatab/rendering/BarRendererBase';
import { BeatXPosition } from '@coderline/alphatab/rendering/BeatXPosition';
import {
    Bow,
    BowAnchor,
    type BowEnd,
    BowKind,
    type BowPiece,
    type NoteBox
} from '@coderline/alphatab/rendering/bows/Bow';
import { BowEnds } from '@coderline/alphatab/rendering/bows/BowEnds';
import type { BeatGlyphBase } from '@coderline/alphatab/rendering/glyphs/BeatGlyphBase';
import type { BeatOnNoteGlyphBase } from '@coderline/alphatab/rendering/glyphs/BeatOnNoteGlyphBase';
import { Glyph } from '@coderline/alphatab/rendering/glyphs/Glyph';
import type { ITieGlyph } from '@coderline/alphatab/rendering/glyphs/ITieGlyph';
import type { LineBarRenderer } from '@coderline/alphatab/rendering/LineBarRenderer';
import type { BarLayoutingInfo } from '@coderline/alphatab/rendering/staves/BarLayoutingInfo';
import type { RenderStaff } from '@coderline/alphatab/rendering/staves/RenderStaff';
import type { Spring } from '@coderline/alphatab/rendering/staves/Spring';
import type { BeamDirection } from '@coderline/alphatab/rendering/utils/BeamDirection';
import type { BeamingHelper } from '@coderline/alphatab/rendering/utils/BeamingHelper';
import { ElementStyleHelper } from '@coderline/alphatab/rendering/utils/ElementStyleHelper';
import type { IBoundsLookupWriter } from '@coderline/alphatab/rendering/utils/IBoundsLookupWriter';

/**
 * Per-beat effect-glyph overflow; consumed by the per-beat skyline emission
 * walk in {@link BarRendererBase.scaleToWidth}.
 *
 * @record
 * @internal
 */
export interface BeatEffectOverflow {
    minY: number;
    maxY: number;
}

/**
 * @internal
 */
export abstract class BeatContainerGlyphBase extends Glyph {
    private _pendingEffectOverflows: BeatEffectOverflow[] | null = null;

    /**
     * The spring of the beat in the layouting info of its renderer, `null` for grace beats and
     * beats which are not registered there.
     */
    public spring: Spring | null = null;

    public get pendingEffectOverflows(): BeatEffectOverflow[] {
        let pending = this._pendingEffectOverflows;
        if (!pending) {
            pending = [];
            this._pendingEffectOverflows = pending;
        }
        return pending;
    }

    /** {@link pendingEffectOverflows} without creating the list; `null` when nothing was registered. */
    public get pendingEffectOverflowsOrNull(): BeatEffectOverflow[] | null {
        return this._pendingEffectOverflows;
    }

    /** Drain pending overflows before the next producer pass; consumer may not run. */
    public prepareForOverflowPass(): void {
        const pending = this._pendingEffectOverflows;
        if (pending && pending.length > 0) {
            pending.splice(0, pending.length);
        }
    }

    /**
     * Whether this is the main container of the given beat. Multi-bar rests, dashes and the further numbers of a
     * beat on numbered staves are not.
     */
    public isContainerOf(_beat: Beat): boolean {
        return false;
    }
    public abstract get absoluteDisplayStart(): number;
    public abstract get displayDuration(): number;
    /**
     * Whether this is a placeholder beat of an empty voice, which draws nothing.
     */
    public get isEmptyBeat(): boolean {
        return false;
    }
    public abstract get onTimeX(): number;
    /**
     * The factor by which the noteheads, stems, flags, beams, rests and dots of this beat are drawn.
     */
    public get scale(): number {
        return 1;
    }
    public abstract get graceType(): GraceType;
    public abstract get graceIndex(): number;
    public abstract get graceGroup(): GraceGroup | null;
    public abstract get voiceIndex(): number;
    public abstract get isFirstOfTupletGroup(): boolean;
    public abstract get tupletGroup(): TupletGroup | null;
    public abstract get isLastOfVoice(): boolean;
    public abstract getNoteY(note: Note, requestedPosition: NoteYPosition): number;
    public abstract doMultiVoiceLayout(): void;
    public abstract getRestY(requestedPosition: NoteYPosition): number;
    public abstract getNoteX(note: Note, requestedPosition: NoteXPosition): number;
    public abstract getBeatX(requestedPosition: BeatXPosition, useSharedSizes: boolean): number;
    public abstract getLowestNoteY(requestedPosition: NoteYPosition): number;
    public abstract getHighestNoteY(requestedPosition: NoteYPosition): number;
    public abstract registerLayoutingInfo(layoutings: BarLayoutingInfo): void;
    public abstract applyLayoutingInfo(info: BarLayoutingInfo): void;
    public abstract buildBoundingsLookup(writer: IBoundsLookupWriter, cx: number, cy: number): void;
    public scaleToWidth(beatWidth: number) {
        this.width = beatWidth;
    }

    /**
     * Repositions this beat so its {@link onTimeX} anchor lands at `target`, used for the
     * centered full-bar note/rest (see {@link RenderStylesheet.fullBarCenteringMode}). The default
     * shifts the whole container, matching the regular (non-centered) positioning formula.
     * {@link BeatContainerGlyph} overrides this to shift only its ink, keeping `x`/`width`
     * spanning the full bar so bounds lookups and skyline emission stay correct.
     */
    public applyCenterOffset(target: number): void {
        this.x = target - this.onTimeX;
    }

    /**
     * Called for each pair of neighbouring beats of a voice once both are positioned,
     * to adjust glyphs depending on the distance to the next beat.
     */
    public fitToNextBeat(_next: BeatContainerGlyphBase): void {
        // nothing by default
    }

    /**
     * Emits ink outside the staff which the notehead extent of {@link getBoundingBoxTop} and
     * {@link getBoundingBoxBottom} does not describe into the renderer's bar-local skyline.
     * @param base The renderer-local x of this container.
     */
    public emitSkyline(_base: number): void {
        // nothing by default
    }

    /**
     * The top of the ink the skyline covers with one box from the pre notes to the post notes. Glyphs which
     * emit their drawn shape into the skyline themselves (ties, bend and whammy slurs) are not part of it.
     */
    public getNotesBoundingBoxTop(): number {
        return this.getBoundingBoxTop();
    }

    /** The bottom counterpart of {@link getNotesBoundingBoxTop}. */
    public getNotesBoundingBoxBottom(): number {
        return this.getBoundingBoxBottom();
    }

    /** The container-local x at which the accidentals (with the parentheses opening before them) start. */
    public getAccidentalsX(): number {
        return this.getBeatX(BeatXPosition.PreNotes, false);
    }

    /**
     * The top (`top`) or bottom of the ink of the accidentals with the parentheses opening before them, with `lead` of
     * what stands before those (fingerings and the like), for the skyline of notations that trace their content; NaN
     * without any.
     */
    public getPreNotesExtent(_lead: boolean, _top: boolean): number {
        return Number.NaN;
    }

    /**
     * The top (`top`) or bottom of the ink of the notes or the rest alone, for the skyline of notations that trace
     * their content; NaN without any. Glyphs which emit their drawn shape into the skyline themselves are not part of
     * it.
     */
    public getOnNotesExtent(top: boolean): number {
        return top ? this.getNotesBoundingBoxTop() : this.getNotesBoundingBoxBottom();
    }

    /**
     * {@link getOnNotesExtent} on side `top` together with the marks stacked on the notes
     * ({@link pendingEffectOverflowsOrNull}).
     */
    public getMarkedOnNotesExtent(top: boolean): number {
        let edge = this.getOnNotesExtent(top);
        const pending = this.pendingEffectOverflowsOrNull;
        if (pending) {
            for (let i = 0; i < pending.length; i++) {
                edge = top
                    ? ModelUtils.minBoundingBox(edge, pending[i].minY)
                    : ModelUtils.maxBoundingBox(edge, pending[i].maxY);
            }
        }
        return edge;
    }
}

/**
 * @internal
 */
export class BeatContainerGlyph extends BeatContainerGlyphBase {
    private _ties: ITieGlyph[] | null = null;
    private _bows: Bow[] | null = null;
    private _endedBows: Bow[] | null = null;
    private _tieRoom = 0;
    /** {@link getGroupId} of the beat, empty until it is painted. */
    private _groupId = '';
    public beat: Beat;
    /**
     * The glyphs before the notes (accidentals, spacing, effects), `null` after the layout when there are none.
     */
    public preNotes: BeatGlyphBase | null = null;
    public onNotes!: BeatOnNoteGlyphBase;

    public override getLowestNoteY(requestedPosition: NoteYPosition): number {
        return this.onNotes.getLowestNoteY(requestedPosition);
    }

    public override getHighestNoteY(requestedPosition: NoteYPosition): number {
        return this.onNotes.getHighestNoteY(requestedPosition);
    }

    public override isContainerOf(beat: Beat): boolean {
        return this.beat === beat;
    }

    public override get isLastOfVoice(): boolean {
        return this.beat.isLastOfVoice;
    }

    public override get displayDuration(): number {
        return this.beat.displayDuration;
    }

    public override get isEmptyBeat(): boolean {
        return this.beat.isEmpty;
    }

    public override get graceIndex(): number {
        return this.beat.graceIndex;
    }

    public override get graceType(): GraceType {
        return this.beat.graceType;
    }

    public override get scale(): number {
        return this.beat.isCueSized ? EngravingSettings.GraceScale : 1;
    }

    public override get absoluteDisplayStart(): number {
        return this.beat.absoluteDisplayStart;
    }

    public override get graceGroup(): GraceGroup | null {
        return this.beat.graceGroup;
    }

    public override get voiceIndex(): number {
        return this.beat.voice.index;
    }

    public override get isFirstOfTupletGroup(): boolean {
        return this.beat.hasTuplet && this.beat.tupletGroup!.beats[0] === this.beat;
    }

    public override get tupletGroup(): TupletGroup | null {
        return this.beat.tupletGroup;
    }

    public get onTimeX(): number {
        return this.onNotes.x + this.onNotes.onTimeX;
    }

    public constructor(beat: Beat) {
        super(0, 0);
        this.beat = beat;
    }

    public override getNoteY(note: Note, requestedPosition: NoteYPosition): number {
        return this.onNotes.y + this.onNotes.getNoteY(note, requestedPosition);
    }

    public override getRestY(requestedPosition: NoteYPosition): number {
        return this.onNotes.y + this.onNotes.getRestY(requestedPosition);
    }

    public override getNoteX(note: Note, requestedPosition: NoteXPosition): number {
        return this.onNotes.x + this.onNotes.getNoteX(note, requestedPosition);
    }

    public addTie(tie: ITieGlyph) {
        const tg = tie as unknown as Glyph;
        tg.renderer = this.renderer;
        if (!this._ties) {
            this._ties = [];
        }
        this._ties.push(tie);
        this.renderer.registerTie(tie);
    }

    /**
     * Creates the bow of `kind` from the note `s` of the beat `start` to the note `e` of the beat `end` (`null` at a
     * rest), curving as `forced` says, otherwise as {@link tieUp} says for its start, a tap arc up. A bow that does not leave this
     * beat ends here and is created only when its start lies before the rendered bars. Extends the reach of the
     * renderer's curves to the bow; the container paints the bow's piece at this beat inside the beat's group.
     */
    protected connect(
        kind: BowKind,
        start: Beat,
        s: Note | null,
        end: Beat,
        e: Note | null,
        forced: BeamDirection | null
    ): void {
        const renderer = this.renderer;
        const leaves = start === this.beat;
        if (!leaves && start.voice.bar.index >= renderer.scoreRenderer.layout!.firstBarIndex) {
            return;
        }
        const bow = new Bow(kind, leaves ? this : null, start, s, end, e, forced);
        bow.direct(s === null || kind === BowKind.Tap || this.tieUp(s));
        if (leaves) {
            this._bows = this._registerBow(this._bows, bow);
            renderer.curveReach = Math.max(renderer.curveReach, end.voice.bar.index);
        } else {
            bow.endContainer = this;
            this._endedBows = this._registerBow(this._endedBows, bow);
            renderer.hangingSlurReach = Math.max(renderer.hangingSlurReach, renderer.bar.index);
        }
    }

    /** Links a bow ending at this beat, created elsewhere; the container paints its {@link Bow.endPiece}. */
    public addEndedBow(bow: Bow): void {
        let bows = this._endedBows;
        if (bows === null) {
            bows = [];
            this._endedBows = bows;
        }
        bows.push(bow);
    }

    /** Whether the notation writes `note`, so that bows can attach to it. */
    protected showsNote(note: Note): boolean {
        return note.isVisible;
    }

    /** Whether a tie at `note` of this beat curves up when its direction is not forced. */
    public tieUp(_note: Note): boolean {
        return false;
    }

    /**
     * Creates the ties at `n`, of the kind {@link tieKind} gives: the one to its destination, and the one from an
     * origin before the rendered bars. A tie needs both notes written ({@link showsNote}) and an origin whose tie the
     * notation draws ({@link drawsTie}).
     */
    protected createNoteTies(n: Note): void {
        this._addTie(n, n.tieDestination);
        this._addTie(n.tieOrigin, n);
    }

    private _addTie(origin: Note | null, destination: Note | null): void {
        if (
            origin !== null &&
            destination !== null &&
            this.showsNote(origin) &&
            this.showsNote(destination) &&
            this.drawsTie(origin)
        ) {
            this.connect(
                this.tieKind(origin),
                origin.beat,
                origin,
                destination.beat,
                destination,
                destination.tieDirection
            );
        }
    }

    /**
     * Creates the note slurs of the beat: one per pair of beats and forced direction, leaving the beat or ending here
     * from a start before the rendered bars. With `effect` the effect slurs instead (hammer-on, pull-off and legato
     * slide chains): one per group of notes that {@link sharesEffectSlur}, their direction never forced. With `hidden`, notes the notation
     * does not write ({@link showsNote}) take part too.
     */
    protected createSlurs(effect: boolean, hidden: boolean): void {
        const notes = this.beat.notes;
        for (let i = 0; i < notes.length; i++) {
            this._addSlurGroup(effect, i, true, hidden);
            this._addSlurGroup(effect, i, false, hidden);
        }
    }

    /**
     * Creates the beat legato of a legato group: at the group's first origin the slur to the beat after its last
     * origin, at that beat the slur from a first origin before the rendered bars. An origin without a following beat
     * draws nothing, and so does a slur with an end without a note ({@link slurNote}) unless `atRests`.
     */
    protected createLegato(atRests: boolean): void {
        const beat = this.beat;
        // only the first origin and the beat after the last origin are either one or the other
        if (beat.isLegatoOrigin === beat.isLegatoDestination) {
            return;
        }
        const start = BeatContainerGlyph._legatoStart(beat);
        const end = BeatContainerGlyph._legatoEnd(beat);
        if (end === null) {
            return;
        }
        const s = this.slurNote(start);
        const e = this.slurNote(end);
        if (atRests || (s !== null && e !== null)) {
            this.connect(BowKind.Slur, start, s, end, e, start.legatoDirection);
        }
    }

    /** The first origin of the legato group holding `beat`, or `beat` when it is no destination. */
    private static _legatoStart(beat: Beat): Beat {
        let start = beat;
        while (start.isLegatoDestination) {
            start = start.previousBeat!;
        }
        return start;
    }

    /** The beat after the last origin of the legato group holding `beat`, or `beat` when it is no origin. */
    private static _legatoEnd(beat: Beat): Beat | null {
        let end: Beat | null = beat;
        while (end !== null && end.isLegatoOrigin) {
            end = end.nextBeat;
        }
        return end;
    }

    /**
     * Adds the note slur (with `effect` the effect slur) for the group of the `i`-th note of the beat, unless an
     * earlier note of the group made it. The group are the notes taking part (written ones, any with `hidden`) whose
     * slur leaves the beat when `outgoing`, otherwise ends here, and that share it: note slurs to the same beat with
     * the same forced direction, effect slurs that share one ({@link sharesEffectSlur}). The slur runs from the outermost origin
     * ({@link isBeyond}) to the outermost other end at the latest other beat, curving like a tie at its
     * origin until the notation directs it ({@link slurUp}); effect slurs are never forced.
     */
    private _addSlurGroup(effect: boolean, i: number, outgoing: boolean, hidden: boolean): void {
        const notes = this.beat.notes;
        const first = notes[i];
        const partner = this._partner(effect, first, outgoing, hidden);
        if (partner === null) {
            return;
        }
        let own: Note | null = null;
        let far: Note | null = null;
        for (let k = 0; k < notes.length; k++) {
            const n = notes[k];
            const other = this._partner(effect, n, outgoing, hidden);
            if (other === null || !this._shares(effect, first, partner, n, other, outgoing)) {
                continue;
            }
            if (k < i) {
                return;
            }
            own = this._outer(n, own);
            far = this._further(other, far);
        }
        const origin = outgoing ? own! : far!;
        const destination = outgoing ? far! : own!;
        this.connect(
            BowKind.Slur,
            origin.beat,
            origin,
            destination.beat,
            destination,
            effect ? null : origin.slurDirection
        );
    }

    /**
     * Whether the notes `a` and `b` of this beat, whose slurs leaving it when `outgoing` (otherwise ending here) have
     * the other ends `pa` and `pb`, share one slur: effect slurs (`effect`) by {@link sharesEffectSlur}, note slurs
     * to one beat with one forced direction.
     */
    private _shares(effect: boolean, a: Note, pa: Note, b: Note, pb: Note, outgoing: boolean): boolean {
        if (effect) {
            return this.sharesEffectSlur(a, b);
        }
        return pa.beat === pb.beat && (outgoing ? a : pa).slurDirection === (outgoing ? b : pb).slurDirection;
    }

    /**
     * The other end of the note slur (with `effect` the effect slur) at `n` of this beat, its destination when
     * `outgoing`, otherwise its origin; `null` when there is none or, unless `hidden`, either note is not written
     * ({@link showsNote}).
     */
    private _partner(effect: boolean, n: Note, outgoing: boolean, hidden: boolean): Note | null {
        let partner = outgoing ? n.slurDestination : n.slurOrigin;
        if (effect) {
            partner = outgoing ? n.effectSlurDestination : n.effectSlurOrigin;
        }
        return partner !== null && (hidden || (this.showsNote(n) && this.showsNote(partner))) ? partner : null;
    }

    /** `a` when it lies beyond `b` ({@link isBeyond}) or `b` is `null`, otherwise `b`. */
    private _outer(a: Note, b: Note | null): Note {
        return b === null || this.isBeyond(a, b) ? a : b;
    }

    /** The destination `a` when it lies after `b`, or at the same beat beyond it, or `b` is `null`; otherwise `b`. */
    private _further(a: Note, b: Note | null): Note {
        if (b === null) {
            return a;
        }
        const later = a.beat.absolutePlaybackStart - b.beat.absolutePlaybackStart;
        return later > 0 || (later === 0 && this.isBeyond(a, b)) ? a : b;
    }

    /** The note a beat legato attaches to at `beat`, `null` at a rest. */
    protected slurNote(beat: Beat): Note | null {
        return beat.maxNote;
    }

    /** Whether the effect slurs of two notes of the beat are drawn as one. */
    protected sharesEffectSlur(_a: Note, _b: Note): boolean {
        return true;
    }

    /** Whether the note `a` lies beyond the note `b` on the side of the bows of `a`. */
    protected isBeyond(a: Note, b: Note): boolean {
        return a.realValue > b.realValue;
    }

    /**
     * Whether a slur of `bow` curves up when its direction is not forced, decided at the piece holding its start
     * (at the end when the start lies before the rendered bars) on `staff`; `end` is the end container when it lies
     * on `staff`. By default the direction set at creation.
     */
    public slurUp(bow: Bow, _end: BeatContainerGlyph | null, _staff: RenderStaff): boolean {
        return bow.up;
    }

    /**
     * Writes the end of the slur `bow` at this beat on the side of {@link Bow.up} into `end`: {@link BowEnd.x},
     * {@link BowEnd.y}, {@link BowEnd.home} and {@link BowEnd.anchor}; `start` when the
     * slur leaves the beat. By default over the centre of its note where an outer tie there ends.
     */
    public slurEnd(bow: Bow, start: boolean, end: BowEnd): void {
        this.tieEnd(start ? bow.startNote! : bow.endNote!, bow.up, false, 0, end);
        end.anchor = BowAnchor.Heads;
    }

    /**
     * The renderer-local y at which the slur `bow`, hanging at a system break beside this beat, would start (`start`)
     * or end here, or half a staff space outside the staff when it is not attached to a beat on it (`free`); NaN where
     * the notation keeps hanging ends level with the attached one.
     */
    public hangingSlurY(_bow: Bow, _start: boolean, _free: boolean): number {
        return Number.NaN;
    }

    /** The renderer-local y of the beam at the stem of this beat, after the current horizontal layout. */
    public stemTipY(): number {
        return Number.NaN;
    }

    /** How far a curve end at a head stands from the head centre toward the curve. */
    public get headEndInset(): number {
        return 0.1 * this.renderer.smuflMetrics.oneStaffSpace;
    }

    /** The kind of the tie leaving `origin`: a {@link BowKind.Tie} by default. */
    protected tieKind(_origin: Note): BowKind {
        return BowKind.Tie;
    }

    /** Whether the notation draws the tie leaving `origin`: by default not at a whammy bar or a bend grace beat. */
    protected drawsTie(origin: Note): boolean {
        return !origin.beat.hasWhammyBar && origin.beat.graceType !== GraceType.BendGrace;
    }

    /**
     * Adds the arc after `n` when its effect slur has no note to connect to ({@link Note.hasUnconnectedEffectSlur}).
     */
    protected addUnconnected(n: Note): void {
        if (n.hasUnconnectedEffectSlur(this.renderer.settings)) {
            this.connect(BowKind.Unconnected, n.beat, n, n.beat, n, null);
        }
    }

    /** Adds the arc before `n` when it is left-hand tapped and not a hammer or pull destination. */
    protected addTap(n: Note): void {
        if (n.isLeftHandTapped && !n.isHammerPullDestination) {
            this.connect(BowKind.Tap, n.beat, n, n.beat, n, null);
        }
    }

    /** Appends `bow` to `bows`, a list of this beat registered with the renderer once it exists. */
    private _registerBow(bows: Bow[] | null, bow: Bow): Bow[] {
        if (bows === null) {
            bows = [];
            this.renderer.registerBows(bows);
        }
        bows.push(bow);
        return bows;
    }

    /**
     * Vertical extent of {@link preNotes} and {@link onNotes}. Their glyphs only move vertically in
     * {@link doLayout} and {@link doMultiVoiceLayout}, which invalidate the cache when done.
     * Horizontal positioning (layouting info, scaling, centering) keeps it valid.
     */
    private _noteExtentValid = false;
    private _noteExtentTop = 0;
    private _noteExtentBottom = 0;

    protected invalidateNoteExtent(): void {
        this._noteExtentValid = false;
    }

    /**
     * Writes where a tie curving up when `up` is attaches at `note` into `end`: {@link BowEnd.x} relative to the
     * on-notes origin, {@link BowEnd.y} renderer-local. `toward` is +1 when the tie leaves the note to the right, -1
     * when it arrives, 0 for an end over the note. An outer end stands over the centre of the note's end box
     * ({@link noteBox}) at its edge on side `up`; an `inner` end ({@link isOuterHead}) at the note's centre height,
     * 0.2 staff spaces off the heads of the chord. Both then stand beyond what the beat draws in the tie's way
     * ({@link clearTieX}). The height of an outer end is also where slurs over the note and the arcs of effect slurs
     * without a note to connect to end.
     */
    public tieEnd(note: Note, up: boolean, inner: boolean, toward: number, end: BowEnd): void {
        const box = this.renderer.scoreRenderer.layout!.bows.noteBox;
        this.noteBox(note, box);
        let x = box.centreX;
        if (inner) {
            const heads = toward > 0 ? this.onNotes.width : 0;
            x = BowEnds.beyond(x, heads + toward * 0.2 * this.renderer.smuflMetrics.oneStaffSpace, toward);
        }
        end.y = inner ? box.centreY : up ? box.top : box.bottom;
        end.x = this.clearTieX(box, end.y, up, inner, toward, x);
        end.nearX = end.x;
    }

    /**
     * The end x `x` of a tie at the note with the end box `box` and the end height `y`, moved beyond what the beat
     * draws in the tie's way ({@link tieEnd}); by default nothing.
     */
    protected clearTieX(_box: NoteBox, _y: number, _up: boolean, _inner: boolean, _toward: number, x: number): number {
        return x;
    }

    /**
     * Writes the end box of `note` into `box`: the head as the note position getters ({@link getNoteX},
     * {@link getNoteY}) give it, x relative to the on-notes origin, y renderer-local; notations widen its top and
     * bottom by the gap curve ends keep from what the note draws.
     */
    public noteBox(note: Note, box: NoteBox): void {
        const origin = this.onNotes.x;
        box.left = this.getNoteX(note, NoteXPosition.Left) - origin;
        box.centreX = this.getNoteX(note, NoteXPosition.Center) - origin;
        box.right = this.getNoteX(note, NoteXPosition.Right) - origin;
        box.top = this.y + this.getNoteY(note, NoteYPosition.Top);
        box.centreY = this.y + this.getNoteY(note, NoteYPosition.Center);
        box.bottom = this.y + this.getNoteY(note, NoteYPosition.Bottom);
        box.line = Number.NaN;
    }

    /**
     * The note whose head lies outermost on side `up` among the beat's notes, `null` without notes; by default the
     * highest (`up`) or lowest by pitch.
     */
    public outerNote(up: boolean): Note | null {
        return up ? this.beat.maxNote : this.beat.minNote;
    }

    /**
     * Whether no head of the beat lies beyond the head of `note` on side `up`, which makes a tie there an outer tie:
     * its head stands less than a quarter staff space inside the head of {@link outerNote}.
     */
    public isOuterHead(note: Note, up: boolean): boolean {
        const outer = this.outerNote(up);
        const position = up ? NoteYPosition.Top : NoteYPosition.Bottom;
        return (
            outer === null ||
            outer === note ||
            Math.abs(this.getNoteY(note, position) - this.getNoteY(outer, position)) <
                this.renderer.smuflMetrics.oneStaffSpace / 4
        );
    }

    /**
     * The tie or arc of an unconnected effect slur ({@link BowKind.Unconnected}) leaving `note` of this beat, or with
     * `arriving` the tie arriving at it and linked here, `null` without one.
     */
    public tieAt(note: Note, arriving: boolean): Bow | null {
        const bows = arriving ? this._endedBows : this._bows;
        if (bows === null) {
            return null;
        }
        const leaving = arriving ? BowKind.Tie : BowKind.Unconnected;
        for (let i = 0; i < bows.length; i++) {
            const bow = bows[i];
            const own = arriving ? bow.endNote : bow.startNote;
            if ((bow.kind === BowKind.Tie || bow.kind === leaving) && own === note) {
                return bow;
            }
        }
        return null;
    }

    /** The bows starting at this beat, `null` without one. */
    protected get bowsOrNull(): Bow[] | null {
        return this._bows;
    }

    /** The bows ending at this beat, `null` without one; during `doLayout` only those created here. */
    protected get endedBowsOrNull(): Bow[] | null {
        return this._endedBows;
    }

    private _updateNoteExtent(): void {
        const preNotes = this.preNotes;
        let top = preNotes
            ? ModelUtils.minBoundingBox(preNotes.getBoundingBoxTop(), this.onNotes.getBoundingBoxTop())
            : this.onNotes.getBoundingBoxTop();
        if (Number.isNaN(top)) {
            top = (this.renderer as LineBarRenderer).middleYPosition;
        }
        let bottom = preNotes
            ? ModelUtils.maxBoundingBox(preNotes.getBoundingBoxBottom(), this.onNotes.getBoundingBoxBottom())
            : this.onNotes.getBoundingBoxBottom();
        if (Number.isNaN(bottom)) {
            bottom = (this.renderer as LineBarRenderer).middleYPosition;
        }
        this._noteExtentTop = top;
        this._noteExtentBottom = bottom;
        this._noteExtentValid = true;
    }

    public override getBoundingBoxTop(): number {
        if (!this._noteExtentValid) {
            this._updateNoteExtent();
        }
        return this._noteExtentTop;
    }

    public override getBoundingBoxBottom(): number {
        if (!this._noteExtentValid) {
            this._updateNoteExtent();
        }
        return this._noteExtentBottom;
    }

    public override getAccidentalsX(): number {
        const preNotes = this.preNotes;
        return preNotes ? preNotes.x + preNotes.accidentalsX : this.onNotes.x;
    }

    public override getPreNotesExtent(lead: boolean, top: boolean): number {
        const preNotes = this.preNotes;
        return preNotes ? preNotes.getPartExtent(lead, top) : Number.NaN;
    }

    public override getOnNotesExtent(top: boolean): number {
        return top ? this.onNotes.getBoundingBoxTop() : this.onNotes.getBoundingBoxBottom();
    }

    protected drawBeamHelperAsFlags(helper: BeamingHelper): boolean {
        return helper.hasFlag(false, undefined);
    }

    protected get postBeatStretch() {
        return this.onNotes.computedWidth - this.onNotes.onTimeX;
    }

    /** The room a grace beat needs between its content and the next beat, 0 for any other beat. */
    protected get graceRoom(): number {
        return this.beat.graceType === GraceType.None ? 0 : this.renderer.smuflMetrics.beatContentPadding * this.scale;
    }

    public registerLayoutingInfo(layoutings: BarLayoutingInfo): void {
        const preNotes = this.preNotes;
        const preBeatStretch: number = preNotes ? preNotes.computedWidth + this.onNotes.onTimeX : this.onNotes.onTimeX;

        const room = Math.max(this._tieRoom, this.graceRoom);
        // fractional tuplet ticks: only the start of the next beat is exact
        const beat = this.beat;
        const roomEnd = beat.isLastOfVoice
            ? beat.absoluteDisplayStart + beat.displayDuration
            : beat.nextBeat!.absoluteDisplayStart;
        layoutings.addBeatSpring(this, preBeatStretch, this.postBeatStretch, room, roomEnd);

        // store sizes for usages in effects
        // we might have empty content in the individual bar renderers, but need to know
        // the "shared" maximum widths
        layoutings.setBeatSizes(this, preNotes ? preNotes.width : 0, this.onNotes.width);
    }

    public applyLayoutingInfo(_info: BarLayoutingInfo): void {
        this.updateWidth();
    }

    public override doLayout(): void {
        const preNotes = this.preNotes;
        if (preNotes) {
            preNotes.x = 0;
            preNotes.renderer = this.renderer;
            preNotes.container = this;
            preNotes.doLayout();
            if (preNotes.isEmpty) {
                this.preNotes = null;
            }
        }
        // preNotes.width is only final once preNotes.doLayout() has run, so onNotes.x must be
        // derived here, not before.
        this._layoutOnsetX();
        this.onNotes.renderer = this.renderer;
        this.onNotes.container = this;
        this.onNotes.doLayout();
        this.createBeatTies();
        this.updateWidth();
        this.invalidateNoteExtent();
    }

    /**
     * Resets `preNotes.x`/`onNotes.x` to their natural (un-centered) baseline.
     * Shared by {@link doLayout} and {@link applyCenterOffset} so the latter can be called
     * repeatedly (once per `_scaleToForce` pass) without compounding a previous offset.
     */
    private _layoutOnsetX(): void {
        const preNotes = this.preNotes;
        if (preNotes) {
            preNotes.x = 0;
            this.onNotes.x = preNotes.x + preNotes.width;
        } else {
            this.onNotes.x = 0;
        }
    }

    public override applyCenterOffset(target: number): void {
        this._layoutOnsetX();
        const offset = target - this.onTimeX;
        const preNotes = this.preNotes;
        if (preNotes) {
            preNotes.x = offset;
            this.onNotes.x = preNotes.x + preNotes.width;
        } else {
            this.onNotes.x = offset;
        }
    }

    protected createBeatTies() {
        let i: number = this.beat.notes.length - 1;
        while (i >= 0) {
            this.createTies(this.beat.notes[i--]);
        }
    }

    /** Overrides that move note glyphs vertically must call {@link invalidateNoteExtent} when done. */
    public override doMultiVoiceLayout(): void {
        // do nothing by default, overridden when needed
    }

    protected updateWidth(): void {
        const preNotes = this.preNotes;
        let width = preNotes ? preNotes.width + this.onNotes.width : this.onNotes.width;
        let tieRoom: number = 0;
        const ties = this._ties;
        if (ties) {
            for (const tie of ties) {
                tieRoom = Math.max(tieRoom, tie.postBeatRoom);
            }
        }
        this._tieRoom = tieRoom;
        width += tieRoom;
        this.width = width;
    }

    protected createTies(_n: Note): void {
        // no default ties
    }

    /**
     * The name of the groups painted for the given beat, made from its position in the score. The indexes are packed
     * into one short number, positions beyond its range list them, so every beat has its own name.
     */
    public static getGroupId(beat: Beat): string {
        const b = beat.index - ModelUtils.countBendTargets(beat.voice, beat.index);
        const v = beat.voice.index;
        const bar = beat.voice.bar;
        const m = bar.index;
        const s = bar.staff.index;
        const t = bar.staff.track.index;
        if (t < 64 && s < 4 && m < 1024 && v < 4 && b < 64) {
            return `_${((((t * 4 + s) * 1024 + m) * 4 + v) * 64 + b).toString(36)}`;
        }
        return `_${t}_${s}_${m}_${v}_${b}`;
    }

    public override paint(cx: number, cy: number, canvas: ICanvas): void {
        // var c = canvas.color;
        // canvas.color = Color.random();
        // canvas.fillRect(cx + this.x, cy + this.y + this.preNotes.getBoundingBoxTop(), this.width, this.renderer.height);
        // canvas.fillRect(cx + this.x, cy + this.y + this.onNotes.getBoundingBoxTop(), this.width, this.renderer.height);
        // canvas.color = Color.random();
        // const top = this.getBoundingBoxTop();
        // const bottom = this.getBoundingBoxBottom();
        // canvas.fillRect(cx + this.x, cy + this.y + top, this.width, bottom-top);
        // canvas.color = c;

        // var c = canvas.color;
        // var ta = canvas.textAlign;
        // canvas.color = new Color(255, 0, 0);
        // canvas.textAlign = TextAlign.Left;
        // canvas.fillText(this.beat.playbackStart.toString(), cx + this.x, cy + this.y - 10);
        // canvas.color = c;
        // canvas.textAlign = ta;
        // canvas.color = Color.random();
        // canvas.fillRect(cx + this.x, cy + this.y, this.width, this.renderer.height);
        // var oldColor = canvas.color;
        // canvas.color = Color.random(100);
        // canvas.fillRect(cx + this.x, cy + this.y, this.width, this.renderer.height);
        // canvas.color = oldColor;
        // canvas.color = new Color(200, 0, 0, 100);
        // canvas.strokeRect(cx + this.x, cy + this.y + 15 * this.beat.voice.index, this.width, 10);
        // canvas.font = new Font("Arial", 10);
        // canvas.color = new Color(0, 0, 0);
        // canvas.fillText(this.beat.voice.index + ":" + this.beat.index, cx + this.x, cy + this.y + 15 * this.beat.voice.index);

        // const c = canvas.color;
        // if (this.beat.voice.index === 0) {
        //     canvas.color = new Color(0, 0, 200, 100);
        //     canvas.strokeRect(cx + this.x, cy + this.y, this.width, 10);

        //     canvas.color = new Color(200, 0, 0, 100);
        //     canvas.strokeRect(cx + this.x + this.preNotes.x, cy + this.y + 10, this.preNotes.width, 10);

        // canvas.color = new Color(0, 200, 0, 100);
        // canvas.strokeRect(
        //     cx + this.x + this.onNotes.x,
        //     cy + this.y + this.beat.voice.index * 1,
        //     this.onNotes.width,
        //     10
        // );

        //     canvas.color = new Color(0, 200, 200, 100);
        //     canvas.strokeRect(cx + this.x  + this.onNotes.x + this.onNotes.centerX, cy, 1, this.renderer.height);
        // }
        // canvas.color = c;

        const ties = this._ties;
        const bows = this._bows;
        const ended = this._endedBows;
        const preNotes = this.preNotes;
        const isEmptyGlyph: boolean =
            !preNotes && this.onNotes.isEmpty && (!ties || ties.length === 0) && bows === null && ended === null;
        if (isEmptyGlyph) {
            return;
        }
        if (this._groupId === '') {
            this._groupId = BeatContainerGlyph.getGroupId(this.beat);
        }
        canvas.beginGroup(this._groupId);

        const x = cx + this.x;
        const y = cy + this.y;
        if (preNotes) {
            preNotes.paint(x, y, canvas);
        }
        this.onNotes.paint(x, y, canvas);

        // reason: we have possibly multiple staves involved and need to calculate the correct positions.
        const staffX: number = cx - this.renderer.beatGlyphsStart - this.renderer.x;
        const staffY: number = cy - this.renderer.y;
        if (ties) {
            for (let i = 0, j = ties.length; i < j; i++) {
                const t = ties[i] as unknown as Glyph;
                t.renderer = this.renderer;
                t.paint(staffX, staffY, canvas);
            }
        }
        const rendererY = staffY + this.renderer.y;
        if (bows !== null) {
            for (let i = 0, j = bows.length; i < j; i++) {
                this._paintBow(bows[i], bows[i].pieces[0], staffX, rendererY, canvas);
            }
        }
        if (ended !== null) {
            for (let i = 0, j = ended.length; i < j; i++) {
                const piece = ended[i].endPiece;
                if (piece !== null) {
                    this._paintBow(ended[i], piece, staffX, rendererY, canvas);
                }
            }
        }
        canvas.endGroup();
    }

    /** Paints `piece` of `bow`, a bend slur in the style and font of the effects of its note. */
    private _paintBow(bow: Bow, piece: BowPiece, x: number, y: number, canvas: ICanvas): void {
        if (!piece.bend) {
            piece.paint(x, y, canvas);
            return;
        }
        using _ = ElementStyleHelper.note(canvas, NoteSubElement.StandardNotationEffects, bow.startNote!);
        canvas.font = this.renderer.resources.elementFonts.get(NotationElement.ScoreBendSlur)!;
        piece.paint(x, y, canvas);
    }

    public buildBoundingsLookup(writer: IBoundsLookupWriter, cx: number, cy: number) {
        const scale = this.renderer.settings.display.scale;
        const x = cx + this.x;
        let visualX = x;
        let visualW = this.width;
        const preNotes = this.preNotes;
        if (!this.beat.isEmpty) {
            if (preNotes) {
                visualX = x + preNotes.x;
            } else if (!this.onNotes.isEmpty) {
                visualX = x + this.onNotes.x;
            }

            let visualEndX = 0;
            if (!this.onNotes.isEmpty) {
                visualEndX = x + this.onNotes.x + this.onNotes.onTimeX + this.postBeatStretch + this._tieRoom;
            } else if (preNotes) {
                visualEndX = x + preNotes.x + preNotes.width;
            } else {
                visualEndX = x + this.width;
            }
            visualW = visualEndX - visualX;
        }
        visualW = this.getBoundsVisualWidth(visualX, visualW);
        const realW = this.getBoundsRealWidth(x, this.width);

        writer.addBeat(
            this.beat,
            visualX * scale,
            visualW * scale,
            x * scale,
            realW * scale,
            (x + this.onNotes.x + this.onNotes.onTimeX) * scale
        );

        if (this.renderer.settings.core.includeNoteBounds) {
            this.onNotes.buildBoundingsLookup(writer, x, cy + this.y);
        }
    }

    /**
     * The unscaled width of the visual beat bounds starting at `visualX`.
     * @param width The width covered by the beat glyphs.
     */
    protected getBoundsVisualWidth(_visualX: number, width: number): number {
        return width;
    }

    /**
     * The unscaled width of the real beat bounds starting at `realX`.
     * @param width The width of the beat container.
     */
    protected getBoundsRealWidth(_realX: number, width: number): number {
        return width;
    }

    public getBeatX(requestedPosition: BeatXPosition, useSharedSizes: boolean = false) {
        switch (requestedPosition) {
            case BeatXPosition.PreNotes:
                return this.preNotes ? this.preNotes.x : this.onNotes.x;
            case BeatXPosition.OnNotes:
                return this.onNotes.x;
            case BeatXPosition.MiddleNotes:
                return this.onNotes.x + this.onNotes.middleX;
            case BeatXPosition.Stem:
                return this.onNotes.x + this.onNotes.stemX;
            case BeatXPosition.PostNotes:
                const onNoteSize = useSharedSizes
                    ? (this.renderer.layoutingInfo.getBeatSizes(this.beat)?.onBeatSize ?? this.onNotes.width)
                    : this.onNotes.width;
                return this.onNotes.x + onNoteSize;
            case BeatXPosition.EndBeat:
                return this.width;
        }
        return this.preNotes ? this.preNotes.x : this.onNotes.x;
    }
}

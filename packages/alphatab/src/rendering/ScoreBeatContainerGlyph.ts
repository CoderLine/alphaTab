import type { Beat } from '@coderline/alphatab/model/Beat';
import { Duration } from '@coderline/alphatab/model/Duration';
import { GraceType } from '@coderline/alphatab/model/GraceType';
import { ModelUtils } from '@coderline/alphatab/model/ModelUtils';
import { MusicFontSymbol } from '@coderline/alphatab/model/MusicFontSymbol';
import type { Note } from '@coderline/alphatab/model/Note';
import { SlideInType } from '@coderline/alphatab/model/SlideInType';
import { SlideOutType } from '@coderline/alphatab/model/SlideOutType';
import { WhammyType } from '@coderline/alphatab/model/WhammyType';
import { NotationElement, NotationMode } from '@coderline/alphatab/NotationSettings';
import { BeatXPosition } from '@coderline/alphatab/rendering/BeatXPosition';
import { type Bow, BowAnchor, type BowEnd, BowKind, type NoteBox } from '@coderline/alphatab/rendering/bows/Bow';
import { BowDirection } from '@coderline/alphatab/rendering/bows/BowDirection';
import { BowEnds } from '@coderline/alphatab/rendering/bows/BowEnds';
import {
    BeatContainerGlyph,
    type BeatContainerGlyphBase
} from '@coderline/alphatab/rendering/glyphs/BeatContainerGlyph';
import type { Glyph } from '@coderline/alphatab/rendering/glyphs/Glyph';
import { FlagGlyph } from '@coderline/alphatab/rendering/glyphs/FlagGlyph';
import { ScoreBeatGlyph } from '@coderline/alphatab/rendering/glyphs/ScoreBeatGlyph';
import { ScoreBeatPreNotesGlyph } from '@coderline/alphatab/rendering/glyphs/ScoreBeatPreNotesGlyph';
import { ScoreBendGlyph } from '@coderline/alphatab/rendering/glyphs/ScoreBendGlyph';
import { ScoreSlideLineGlyph } from '@coderline/alphatab/rendering/glyphs/ScoreSlideLineGlyph';
import type { ScoreBarRenderer } from '@coderline/alphatab/rendering/ScoreBarRenderer';
import type { RenderStaff } from '@coderline/alphatab/rendering/staves/RenderStaff';
import { BeamDirection } from '@coderline/alphatab/rendering/utils/BeamDirection';

/**
 * @internal
 */
export class ScoreBeatContainerGlyph extends BeatContainerGlyph {
    private _bend: ScoreBendGlyph | null = null;

    public constructor(beat: Beat) {
        super(beat);
        this.preNotes = new ScoreBeatPreNotesGlyph();
        this.onNotes = new ScoreBeatGlyph();
    }

    public get prebendNoteHeadOffset() {
        const preNotes = this.preNotes as ScoreBeatPreNotesGlyph | null;
        return preNotes ? preNotes.prebendNoteHeadOffset : 0;
    }

    public get accidentalsWidth() {
        const preNotes = this.preNotes as ScoreBeatPreNotesGlyph | null;
        if (preNotes && preNotes.accidentals) {
            return preNotes.accidentals.width;
        }
        return 0;
    }

    public override doMultiVoiceLayout(): void {
        const preNotes = this.preNotes as ScoreBeatPreNotesGlyph | null;
        if (preNotes) {
            preNotes.x = 0;
            preNotes.doMultiVoiceLayout();
            this.onNotes.x = preNotes.x + preNotes.width;
        } else {
            this.onNotes.x = 0;
        }
        (this.onNotes as ScoreBeatGlyph).doMultiVoiceLayout();
        this.invalidateNoteExtent();

        this._bend?.doMultiVoiceLayout();
    }

    public override doLayout(): void {
        // make space for flag
        const sr = this.renderer as ScoreBarRenderer;
        const beat = this.beat;
        const isGrace = beat.graceType !== GraceType.None;
        const down = !beat.isRest && !isGrace && sr.getBeatDirection(beat) !== BeamDirection.Up;
        this.downStems = this._downStemsBefore() + (down ? 1 : 0);
        const scale = this.scale;
        this._flagInkWidth = Number.NaN;
        this._flagInkHeight = Number.NaN;
        if (sr.hasFlag(beat)) {
            const direction = sr.getBeatDirection(beat);
            const symbol = FlagGlyph.getSymbol(beat.duration, direction);
            const flagWidth = sr.smuflMetrics.glyphWidths.get(symbol)! * scale;
            this._flagStretch = flagWidth;
            this._flagInkWidth = flagWidth;
            this._flagInkHeight = sr.smuflMetrics.glyphHeights.get(symbol)! * scale;
        } else if (isGrace) {
            // always use flag size as spacing on grace notes
            this._flagStretch = sr.smuflMetrics.glyphWidths.get(MusicFontSymbol.Flag8thUp)! * scale;
        }

        super.doLayout();
        if (this._bend) {
            this._bend.renderer = this.renderer;
            this._bend.doLayout();
            this.updateWidth();
        }
        if (this.renderer.bar.isMultiVoice) {
            this._bend?.reserveNoteColumn(this);
            (this.onNotes as ScoreBeatGlyph).whammy?.reserveNoteColumn(this);
        }
    }

    public override getBoundingBoxTop(): number {
        if (this._bend !== null) {
            return ModelUtils.minBoundingBox(this._bend.getEstimatedBoundingBoxTop(), super.getBoundingBoxTop());
        } else {
            return super.getBoundingBoxTop();
        }
    }

    public override getBoundingBoxBottom(): number {
        if (this._bend !== null) {
            return ModelUtils.maxBoundingBox(this._bend.getEstimatedBoundingBoxBottom(), super.getBoundingBoxBottom());
        } else {
            return super.getBoundingBoxBottom();
        }
    }

    /** The heads or the rest with the tremolo strokes and the dead-slap cross; a dead slap without notes is its cross. */
    public override getOnNotesExtent(up: boolean): number {
        const on = this.onNotes as ScoreBeatGlyph;
        const notes = up ? on.getNotesBoundingBoxTop() : on.getNotesBoundingBoxBottom();
        const chord = on.noteHeads;
        if (chord === null) {
            return notes;
        }
        const strokes = on.y + chord.getStrokesY(up);
        if (chord.minStepsNote === null) {
            return Number.isNaN(strokes) ? notes : strokes;
        }
        return up ? ModelUtils.minBoundingBox(notes, strokes) : ModelUtils.maxBoundingBox(notes, strokes);
    }

    protected override createTies(n: Note): void {
        // create a tie if any effect requires it
        if (!n.isVisible) {
            return;
        }
        this.createNoteTies(n);
        this.addUnconnected(n);
        if (n.slideInType !== SlideInType.None || n.slideOutType !== SlideOutType.None) {
            const l: ScoreSlideLineGlyph = new ScoreSlideLineGlyph(n.slideInType, n.effectiveSlideOutType, n, this);
            this.addTie(l);
        }
        if (n.hasBend || ScoreBendGlyph.heldReleaseOrigin(n)) {
            if (!this._bend) {
                const bend = new ScoreBendGlyph(this);
                this._bend = bend;
                bend.renderer = this.renderer;
                this.addTie(bend);
            }
            // tslint:disable-next-line: no-unnecessary-type-assertion
            this._bend!.addBends(n);
        }
    }

    protected override createBeatTies(): void {
        super.createBeatTies();
        this.createSlurs(false, false);
        this.createLegato(true);
        this.createSlurs(true, false);
        const renderer = this.renderer as ScoreBarRenderer;
        const bows = this.bowsOrNull;
        if (bows !== null) {
            BowDirection.tieChord(bows, this, renderer);
            (this.onNotes as ScoreBeatGlyph).whammy?.prepareTies(bows);
            this._bend?.prepareTies(bows);
        }
        const incoming = this.endedBowsOrNull;
        if (incoming !== null) {
            BowDirection.tieChord(incoming, this, renderer);
        }
    }

    /**
     * Standard notation: opposite the stem, in a bar with several voices on the stem side. Ties take the direction of
     * their chord ({@link BowDirection.tieChord}) and slurs that of {@link slurUp}, so this directs the arcs of effect
     * slurs without a note to connect to.
     */
    public override tieUp(_note: Note): boolean {
        const stemUp = (this.renderer as ScoreBarRenderer).getBeatDirection(this.beat) === BeamDirection.Up;
        return this.renderer.bar.isMultiVoice ? stemUp : !stemUp;
    }

    /** The outer note head on side `up` by staff steps. */
    public override outerNote(up: boolean): Note | null {
        const heads = (this.onNotes as ScoreBeatGlyph).noteHeads;
        const head = heads === null ? null : up ? heads.minStepsNote : heads.maxStepsNote;
        return head === null ? null : head.note;
    }

    /**
     * Standard notation: the head of `note` stands on the staff step of the outer head on side `up`, which may be a
     * second head the same note draws (an artificial harmonic).
     */
    public override isOuterHead(note: Note, up: boolean): boolean {
        const heads = (this.onNotes as ScoreBeatGlyph).noteHeads;
        const head = heads !== null && !this.beat.slashed ? heads.getNoteGlyph(note) : null;
        if (head === null) {
            return super.isOuterHead(note, up);
        }
        return head.steps === (up ? heads!.minStepsNote! : heads!.maxStepsNote!).steps;
    }

    /**
     * Standard notation: in a bar with several voices a slur goes to the stem side of its voice; from a grace beat to
     * the heads' side of the grace, but up when the end has accidentals or is a chord; otherwise opposite the stem,
     * but up when a stem of its voice after the start, up to its end or the end of `staff`, points the other way
     * ({@link downStems}). A slur from before the rendered bars skips that last check.
     */
    public override slurUp(bow: Bow, end: BeatContainerGlyph | null, staff: RenderStaff): boolean {
        const start = bow.startBeat;
        const stemUp = (this.renderer as ScoreBarRenderer).getBeatDirection(this.beat) === BeamDirection.Up;
        if (start.voice.bar.isMultiVoice) {
            return stemUp;
        }
        if (start.graceType !== GraceType.None) {
            return (
                !stemUp ||
                bow.endBeat.notes.length > 1 ||
                (end !== null && end.preNotes !== null && end.preNotes.width > 0)
            );
        }
        return !stemUp || (bow.startContainer !== null && this._downStemsAt(end, staff) > this.downStems);
    }

    /**
     * The stems pointing down in the voice of this beat up to and including it, counted from the first rendered
     * bar; rests and grace beats count none. Set by {@link doLayout} from the previous beat's container.
     */
    public downStems: number = 0;

    private _downStemsBefore(): number {
        const previous = this.beat.previousBeat;
        const owner =
            previous === null || previous.voice.bar === this.beat.voice.bar
                ? this.renderer
                : this.renderer.previousRenderer;
        const before = previous !== null && owner !== null ? owner.getBeatContainer(previous) : undefined;
        return before instanceof ScoreBeatContainerGlyph ? before.downStems : 0;
    }

    /**
     * {@link downStems} at the end `end` of a slur from this beat, or with the end off `staff` at the last beat of
     * this beat's voice on `staff`.
     */
    private _downStemsAt(end: BeatContainerGlyph | null, staff: RenderStaff): number {
        if (end instanceof ScoreBeatContainerGlyph) {
            return end.downStems;
        }
        const last = staff.edgeBeat(this.beat.voice.index, false);
        return last instanceof ScoreBeatContainerGlyph ? last.downStems : this.downStems;
    }

    /**
     * Standard notation: the end stands over the centre of the outer note on the slur's side, or at the stem where
     * the stem is on that side, half a staff space beyond what the beat draws on that side (its heads or rest with
     * the marks on them, or its stem tip at the beam) and what a crossing voice draws in its column at its time, a
     * quarter staff space off the staff lines,
     * and off the ledger lines unless the slur starts at a grace beat. An end beside a stem without a beam or flag on
     * its side stands half a staff space inside the stem tip and may float toward its heads ({@link BowEnd.home}).
     * An end stands beside its note, at the note's
     * centre, where a voice written on that side reaches beyond it in its column, and at the main note of a grace
     * slur whose stem is on the slur's side.
     */
    public override slurEnd(bow: Bow, start: boolean, end: BowEnd): void {
        const up = bow.up;
        const s = up ? -1 : 1;
        const head = this.outerNote(up);
        const box = this.renderer.scoreRenderer.layout!.bows.noteBox;
        if (head !== null) {
            this.noteBox(head, box);
        }
        const stemSide = this._stemOnSide(up);
        const grace = bow.startBeat.graceType !== GraceType.None;
        const marked = this.y + this.getMarkedOnNotesExtent(up);
        const own = stemSide ? this._stemEnd(start, s, marked, end) : marked;
        const ink = this._columnEdge(up, own);
        const graceEnd = stemSide && !start && grace && this.beat.graceType === GraceType.None;
        if (head !== null && this._besideEnd(box, start, graceEnd, Number.isNaN(ink) && !stemSide, end)) {
            return;
        }
        end.y = this._offLines(Number.isNaN(ink) ? own : ink, s);
        if (stemSide) {
            return;
        }
        end.anchor = BowAnchor.Heads;
        end.x = head !== null ? box.centreX : this.onNotes.width / 2;
        if (head !== null && !grace) {
            end.x = this._offLedger(box, up, false, start ? 1 : -1, end.x);
        }
    }

    public override hangingSlurY(bow: Bow, start: boolean, free: boolean): number {
        if (free) {
            const r = this.renderer as ScoreBarRenderer;
            const gap = 0.5 * r.smuflMetrics.oneStaffSpace;
            return bow.up ? r.getLineY(0) - gap : r.getLineY(r.drawnLineCount - 1) + gap;
        }
        return BowEnds.slurAt(bow, start ? bow.start : bow.end, this, start).y;
    }

    /**
     * Writes an end beside the note with the box `head`, at the note's centre, and returns true: at the main note
     * of a grace slur (`graceEnd`), and 0.2 staff spaces off the beat where a voice written on that side reaches
     * beyond it (`voiceBeyond`). Otherwise returns false.
     */
    private _besideEnd(head: NoteBox, start: boolean, graceEnd: boolean, voiceBeyond: boolean, end: BowEnd): boolean {
        if (!graceEnd && !voiceBeyond) {
            return false;
        }
        const gap = graceEnd ? 0 : 0.2 * this.renderer.smuflMetrics.oneStaffSpace;
        end.anchor = BowAnchor.Beside;
        end.home = Number.NaN;
        end.x = start ? head.right + gap : this.getBeatX(BeatXPosition.PreNotes, false) - this.onNotes.x - gap;
        end.y = head.centreY;
        return true;
    }

    /**
     * Writes the anchor, x and {@link BowEnd.home} of an end on the stem side and returns the renderer-local edge it
     * stands beyond, at least the edge `marked` of the marked notes: the stem tip at the beam, or a staff space inside
     * the tip beside a stem without a beam or flag on that side.
     */
    private _stemEnd(start: boolean, s: number, marked: number, end: BowEnd): number {
        const sp = this.renderer.smuflMetrics.oneStaffSpace;
        let tip = this.stemTipY();
        end.anchor = BowAnchor.Stem;
        end.x = (this.onNotes as ScoreBeatGlyph).stemX;
        if (this.beat.duration <= Duration.Quarter || (!start && !Number.isNaN(this._flagInkHeight))) {
            end.x += (start ? 0.35 : -0.35) * sp;
            end.home = this._offLines(marked, s);
            tip -= s * sp;
        }
        return BowEnds.beyond(marked, tip, s);
    }

    /**
     * `own`, or the edge of the notes of another voice that overlap this beat's notes in the bar's
     * {@link BarRendererBase.obstacles} and reach beyond it on side `up`; NaN where such a voice is written on that
     * side, so that an end cannot stand beyond it.
     */
    private _columnEdge(up: boolean, own: number): number {
        const s = up ? -1 : 1;
        const index = this.beat.voice.index;
        const o = this.renderer.obstacles;
        const left = this.renderer.beatGlyphsStart + this.x + this.onNotes.x;
        const right = left + this.onNotes.width;
        let ink = own;
        for (let k = 0; k < this.renderer.obstacleCount; k += 7) {
            const w = o[k + 4];
            const edge = o[k + (up ? 2 : 3)];
            if (o[k] < right && o[k + 1] > left && o[k + 5] >= 2 && w !== index && s * edge > s * own) {
                if (up ? w < index : w > index) {
                    return Number.NaN;
                }
                ink = s * edge > s * ink ? edge : ink;
            }
        }
        return ink;
    }

    /**
     * The renderer-local y half a staff space beyond `ink` along `s` (−1 up, 1 down), kept a quarter staff space off
     * the staff lines: toward the ink while a quarter staff space stays to it, else beyond the line.
     */
    private _offLines(ink: number, s: number): number {
        const sp = this.renderer.smuflMetrics.oneStaffSpace;
        const y = ink + s * 0.5 * sp;
        const line = (this.renderer as ScoreBarRenderer).getNearestLineY(y, false);
        if (Math.abs(y - line) >= 0.25 * sp) {
            return y;
        }
        const inward = line - s * 0.25 * sp;
        // a head on a line stands exactly a quarter staff space from that position
        return s * (inward - ink) > 0.24 * sp ? inward : line + s * 0.25 * sp;
    }

    /** Writes the start of the bend slur into the tied note of `note`: at the note, or at the helper head of a dip. */
    public bendSlurStart(note: Note, up: boolean, end: BowEnd): void {
        if (!(this.onNotes as ScoreBeatGlyph).whammy?.dipEnd(note, up, end)) {
            this.bendSlurEnd(note, up, 1, end);
        }
    }

    /**
     * Standard notation: also beyond the ledger lines of a note beyond the staff where the end is inner or the tie
     * curves toward the staff.
     */
    public override tieEnd(note: Note, up: boolean, inner: boolean, toward: number, end: BowEnd): void {
        super.tieEnd(note, up, inner, toward, end);
        end.x = this._offLedger(this.renderer.scoreRenderer.layout!.bows.noteBox, up, inner, toward, end.x);
    }

    /**
     * Writes the end of a bend slur at `note` curving up when `up` is into `end`, leaving the note when `toward` is 1:
     * the outer tie end, moved beyond the head's edge by the stem's thickness where the slur leaves or arrives on the
     * stem's side and would otherwise cross the stem.
     */
    public bendSlurEnd(note: Note, up: boolean, toward: number, end: BowEnd): void {
        super.tieEnd(note, up, false, toward, end);
        const stemUp = toward > 0;
        if (this._stemOnSide(stemUp) && !(up !== stemUp && this.isOuterHead(note, up))) {
            const box = this.renderer.scoreRenderer.layout!.bows.noteBox;
            this.noteBox(note, box);
            const side = toward > 0 ? box.right : box.left;
            end.x = BowEnds.beyond(end.x, side + toward * this.renderer.smuflMetrics.stemThickness, toward);
        }
    }

    /**
     * A tie is a {@link BowKind.BendSlur} where a bend or whammy bar changes the pitch into the tied note; the dip of
     * {@link NotationMode.SongBook} shows no pitches.
     */
    protected override tieKind(origin: Note): BowKind {
        const pitches =
            origin.hasBend ||
            origin.beat.whammyBarType !== WhammyType.Dip ||
            this.renderer.settings.notation.notationMode === NotationMode.GuitarPro;
        return pitches && origin.pitchChangesIntoTie ? BowKind.BendSlur : BowKind.Tie;
    }

    /** Standard notation: the tie from a bent note is one of the slurs of its bend. */
    protected override drawsTie(origin: Note): boolean {
        return origin.hasBend
            ? this.renderer.settings.notation.isNotationElementVisible(NotationElement.ScoreBendSlur)
            : origin.beat.graceType !== GraceType.BendGrace;
    }

    /** Whether the beat draws a stem on side `up`. */
    private _stemOnSide(up: boolean): boolean {
        const chord = (this.onNotes as ScoreBeatGlyph).noteHeads;
        return chord !== null && chord.stemOnSide(up);
    }

    /** The beamed stem tip, read from the beam at its current slope. */
    public override stemTipY(): number {
        return (this.renderer as ScoreBarRenderer).getStemTipY(this.beat);
    }

    /** The head widened by {@link headEndGap}. */
    public override noteBox(note: Note, box: NoteBox): void {
        const on = this.onNotes as ScoreBeatGlyph;
        const chord = on.noteHeads;
        const head = chord !== null && !this.beat.slashed ? chord.getNoteGlyph(note) : null;
        if (head === null) {
            super.noteBox(note, box);
            box.line = (this.renderer as ScoreBarRenderer).getLinePosition(box.centreY);
        } else {
            const left = chord!.x + head.x;
            const y = this.y + on.y + chord!.y + head.y;
            box.place(left, left + head.width / 2, left + head.width, y, head.height, head.steps);
        }
        const gap = this.headEndGap;
        box.top -= gap;
        box.bottom += gap;
    }

    /**
     * Standard notation: the end stands {@link headEndInset} from the head centre toward the tie and 0.2 staff spaces
     * beyond a stem on the tie's side, beyond a flag there that reaches the end's height, before the accidentals
     * and parentheses where an inner end arrives at a note with a parenthesis or an accidental within 0.2 staff spaces
     * of its centre.
     */
    protected override clearTieX(box: NoteBox, y: number, up: boolean, inner: boolean, toward: number, x: number): number {
        const sp = this.renderer.smuflMetrics.oneStaffSpace;
        const gap = toward * 0.2 * sp;
        x = BowEnds.beyond(x, box.centreX + toward * this.headEndInset, toward);
        if (this._stemOnSide(up)) {
            const on = this.onNotes as ScoreBeatGlyph;
            const stem = on.stemX;
            x = BowEnds.beyond(x, stem + gap, toward);
            // the end of the flag nearest the notes, NaN without a flag
            const flag = this.y + on.y + on.noteHeads!.stemTipY + (up ? 1 : -1) * this._flagInkHeight;
            if ((flag - y) * (up ? 1 : -1) >= 0) {
                x = BowEnds.beyond(x, (toward > 0 ? stem + this._flagInkWidth : stem) + gap, toward);
            }
        }
        if (inner && toward < 0 && this._accidentalNear(box.centreY, 0.2 * sp)) {
            x = BowEnds.beyond(x, this.getAccidentalsX() - this.onNotes.x + gap, toward);
        }
        return x;
    }

    /** How far a curve end over a head stands beyond the head. */
    public get headEndGap(): number {
        return 0.3 * this.renderer.smuflMetrics.oneStaffSpace;
    }

    /**
     * The end x `x` at the note with the head box `head`, kept 0.2 staff spaces beyond its ledger lines when the note
     * lies beyond the staff and the end is inner or on the side toward the staff.
     */
    private _offLedger(head: NoteBox, up: boolean, inner: boolean, toward: number, x: number): number {
        const renderer = this.renderer as ScoreBarRenderer;
        const metrics = renderer.smuflMetrics;
        const position = head.line;
        const above = position < 0;
        if (renderer.isLedgerPosition(position) && (inner || up !== above)) {
            const edge = toward > 0 ? head.right : head.left;
            return BowEnds.beyond(
                x,
                edge + toward * (metrics.legerLineExtension + 0.2 * metrics.oneStaffSpace),
                toward
            );
        }
        return x;
    }

    /**
     * Whether an opening parenthesis of this beat stands at the renderer-local `y` or the ink of an accidental reaches
     * within `range` of it.
     */
    private _accidentalNear(y: number, range: number): boolean {
        const preNotes = this.preNotes as ScoreBeatPreNotesGlyph | null;
        if (preNotes === null) {
            return false;
        }
        const local = y - this.y;
        const parenthesis = preNotes.parenthesis;
        if (parenthesis !== null && ScoreBeatContainerGlyph._reaches(parenthesis, local, 0)) {
            return true;
        }
        const accidentals = preNotes.accidentals;
        const glyphs = accidentals !== null ? accidentals.glyphs : null;
        return glyphs !== null && glyphs.some(g => ScoreBeatContainerGlyph._reaches(g, local, range));
    }

    /** Whether the ink of `glyph` reaches within `range` of `y`. */
    private static _reaches(glyph: Glyph, y: number, range: number): boolean {
        return glyph.getBoundingBoxTop() - range <= y && y <= glyph.getBoundingBoxBottom() + range;
    }

    public override fitToNextBeat(next: BeatContainerGlyphBase): void {
        const own = (this.onNotes as ScoreBeatGlyph).noteHeads;
        const other = next instanceof ScoreBeatContainerGlyph ? (next.onNotes as ScoreBeatGlyph).noteHeads : null;
        const both = own !== null && other !== null;
        const sharesTop = both && own!.hasTopLedgerLines && other!.hasTopLedgerLines;
        const sharesBottom = both && own!.hasBottomLedgerLines && other!.hasBottomLedgerLines;

        let ownTrim = 0;
        let otherTrim = 0;
        if (sharesTop || sharesBottom) {
            const ownExtension = own!.ledgerLineExtension;
            const otherExtension = other!.ledgerLineExtension;
            const ownEnd = this.x + this.onNotes.x + own!.x + own!.width + ownExtension;
            const otherStart =
                next.x + (next as ScoreBeatContainerGlyph).onNotes.x + other!.x + other!.noteStartX - otherExtension;
            const missing =
                ScoreBeatContainerGlyph.ledgerLineGap * this.renderer.smuflMetrics.oneStaffSpace -
                (otherStart - ownEnd);
            if (missing > 0) {
                // shorten both facing ledger lines equally, but never shorter than the note heads
                ownTrim = Math.min(ownExtension, missing / 2);
                otherTrim = Math.min(otherExtension, missing - ownTrim);
                ownTrim = Math.min(ownExtension, missing - otherTrim);
            }
        }

        if (own) {
            own.setLedgerLineTrimsRight(sharesTop ? ownTrim : 0, sharesBottom ? ownTrim : 0);
        }
        if (other) {
            other.setLedgerLineTrimsLeft(sharesTop ? otherTrim : 0, sharesBottom ? otherTrim : 0);
        }
    }

    /**
     * The minimum gap between the ledger lines of neighbouring notes in stave-spaces (MuseScore's ledger line padding).
     */
    public static readonly ledgerLineGap: number = 0.25;

    private _flagStretch = 0;
    /** The width ({@link FlagGlyph.getWidth}) and height of the flag symbol, NaN without one. */
    private _flagInkWidth = Number.NaN;
    private _flagInkHeight = Number.NaN;

    protected override get postBeatStretch(): number {
        return super.postBeatStretch + this._flagStretch;
    }

    /** A grace beat drawn without a flag has the width of one as its room, see {@link postBeatStretch}. */
    protected override get graceRoom(): number {
        const sr = this.renderer as ScoreBarRenderer;
        return sr.hasFlag(this.beat) && sr.drawsStem(this.beat) ? super.graceRoom : 0;
    }

    protected override updateWidth(): void {
        super.updateWidth();
        this.width += this._flagStretch;
    }
}

import { MusicFontSymbol } from '@coderline/alphatab/model/MusicFontSymbol';
import { NoteXPosition } from '@coderline/alphatab/rendering/BarRendererBase';
import type { Bow, BowPiece } from '@coderline/alphatab/rendering/bows/Bow';
import { BowShape } from '@coderline/alphatab/rendering/bows/BowShape';
import { TieFit } from '@coderline/alphatab/rendering/bows/TieFit';
import type { BeatContainerGlyph } from '@coderline/alphatab/rendering/glyphs/BeatContainerGlyph';
import type { ScoreBeatGlyph } from '@coderline/alphatab/rendering/glyphs/ScoreBeatGlyph';
import type { LineBarRenderer } from '@coderline/alphatab/rendering/LineBarRenderer';
import { ScoreRenderer } from '@coderline/alphatab/rendering/ScoreRenderer';
import type { RenderStaff } from '@coderline/alphatab/rendering/staves/RenderStaff';
import { Settings } from '@coderline/alphatab/Settings';
import { VisualTestHelper } from 'test/visualTests/VisualTestHelper';
import { describe, expect, it } from 'vitest';

describe('TieFitTests', () => {
    async function render(tex: string, width: number): Promise<RenderStaff> {
        const settings = new Settings();
        VisualTestHelper.prepareSettingsForTest(settings);
        const score = await VisualTestHelper.loadTex(tex, settings);
        const renderer = new ScoreRenderer(settings);
        renderer.width = width;
        renderer.error.on(e => {
            throw e;
        });
        renderer.renderScore(score, [0]);
        return renderer.layout!.systems[0].allStaves[0];
    }

    function bowsOf(staff: RenderStaff): Bow[] {
        const bows: Bow[] = [];
        for (const r of staff.barRenderers) {
            const groups = r.bowGroupsOrNull;
            if (groups) {
                for (const list of groups) {
                    for (const b of list) {
                        bows.push(b);
                    }
                }
            }
        }
        return bows;
    }

    /** The y of the outline edge starting at `offset` (0 outer, 8 inner) at the middle of the piece. */
    function middle(p: BowPiece, offset: number): number {
        const o = p.outline;
        return (o[offset + 1] + 3 * o[offset + 3] + 3 * o[offset + 5] + o[offset + 7]) / 8;
    }

    function distanceToLine(r: LineBarRenderer, y: number): number {
        let d = Number.POSITIVE_INFINITY;
        for (let i = 0; i < r.drawnLineCount; i++) {
            d = Math.min(d, Math.abs(y - r.getLineY(i)));
        }
        return d;
    }

    it('tie-ends-and-apexes-keep-off-the-staff-lines', async () => {
        const staff = await render(
            '\\staff {score} :4 C4 C4{t} D4 D4{t} | E4 E4{t} F4 F4{t} | G4 G4{t} A4 A4{t} | B4 B4{t} C5 C5{t} | ' +
                'D5 D5{t} E5 E5{t} | F5 F5{t} G5 G5{t}',
            1300
        );
        const r = staff.barRenderers[0] as LineBarRenderer;
        const sp = r.smuflMetrics.oneStaffSpace;
        const line = r.smuflMetrics.staffLineThickness / 2;
        const bows = bowsOf(staff);
        expect(bows.length).toBe(12);
        for (const b of bows) {
            const p = b.pieces[0];
            const outer = middle(p, 0);
            const inner = middle(p, 8);
            const mid = Math.abs(outer - inner);
            expect(distanceToLine(r, outer)).toBeGreaterThanOrEqual(mid / 2 + line + 0.15 * sp - 1e-6);
            // the ends sit in the middle of the end thickness, horizontally level
            const y0 = (p.outline[1] + p.outline[9]) / 2;
            const y3 = (p.outline[7] + p.outline[15]) / 2;
            expect(y3).toBeCloseTo(y0, 6);
        }
    });

    it('tab-ties-and-effect-slurs-keep-their-apexes-off-the-string-lines', async () => {
        const staff = await render(
            '\\staff {tabs} :4 5.1 5.1{t} 5.2 5.2{t} | 5.3 5.3{t} 5.4 5.4{t} | 5.5 5.5{t} 5.6 5.6{t} | ' +
                '5.1{h} 7.1 5.2{h} 7.2 | 5.5{h} 7.5 5.6{h} 7.6',
            1300
        );
        const r = staff.barRenderers[0] as LineBarRenderer;
        const sp = r.smuflMetrics.oneStaffSpace;
        const line = r.smuflMetrics.staffLineThickness / 2;
        const bows = bowsOf(staff);
        expect(bows.length).toBe(10);
        for (const b of bows) {
            const p = b.pieces[0];
            const outer = middle(p, 0);
            const mid = Math.abs(outer - middle(p, 8));
            expect(distanceToLine(r, outer)).toBeGreaterThanOrEqual(mid / 2 + line + 0.1 * sp - 1e-6);
            // the ends stay level, beyond their fret numbers
            expect((p.outline[7] + p.outline[15]) / 2).toBeCloseTo((p.outline[1] + p.outline[9]) / 2, 6);
        }
    });

    it('an-apex-just-past-a-line-flattens-back-into-its-space', async () => {
        // a down tie from F4 whose default apex passes the bottom line by less than its margin + 0.075 sp
        const staff = await render('\\staff {score} :1 F4', 800);
        const r = staff.barRenderers[0] as LineBarRenderer;
        const metrics = r.smuflMetrics;
        const sp = metrics.oneStaffSpace;
        const bottom = r.getLineY(r.drawnLineCount - 1);
        const length = 13 * sp;
        let found = 0;
        for (let k = 0; k < 40; k++) {
            const y = r.getLineY(r.drawnLineCount - 2) + (0.1 + 0.01 * k) * sp;
            const c = [0, y, 0, 0, 0, 0, length, y];
            BowShape.bow(c, false, BowShape.tieLimit * metrics.oneStaffSpace, BowShape.tieRatio);
            const mid = BowShape.tieMidThickness(length, metrics.tieMidpointThickness, sp);
            const margin = mid / 2 + metrics.staffLineThickness / 2 + 0.15 * sp;
            const beyond = BowShape.middleY(c) + mid / 2 - bottom;
            const apex = BowShape.middleY(c) - y;
            if (beyond > margin && beyond < margin + 0.075 * sp && margin + beyond <= 0.75 * apex) {
                TieFit.fit(c, false, length, mid, r, false);
                expect(bottom - (BowShape.middleY(c) + mid / 2)).toBeCloseTo(margin, 6);
                expect(c[1]).toBe(y);
                found++;
            }
        }
        expect(found).toBeGreaterThan(0);
    });

    it('ties-within-a-bar-span-at-least-one-and-a-half-staff-spaces', async () => {
        const staff = await render(`\\staff {score} :32 ${'C5 C5{t} '.repeat(16)}`, 900);
        const sp = staff.barRenderers[0].smuflMetrics.oneStaffSpace;
        const bows = bowsOf(staff);
        expect(bows.length).toBe(16);
        for (const b of bows) {
            const o = b.pieces[0].outline;
            expect((o[6] + o[14]) / 2 - (o[0] + o[8]) / 2).toBeGreaterThanOrEqual(1.5 * sp - 0.05 * sp);
        }
    });

    it('ties-at-ledger-notes-end-beyond-the-ledger-lines', async () => {
        // the lower tie of the chord curves down toward the staff, through the ledger lines of C6
        const staff = await render('\\staff {score} :2 (C6 E6) (C6{t} E6{t})', 800);
        const r = staff.barRenderers[0];
        const metrics = r.smuflMetrics;
        const bows = bowsOf(staff);
        const bow = bows[0].up ? bows[1] : bows[0];
        expect(bow.up).toBe(false);
        const o = bow.pieces[0].outline;
        const reach = metrics.legerLineExtension + 0.2 * metrics.oneStaffSpace;
        const startHead = r.x + r.getNoteX(bow.startNote!, NoteXPosition.Right);
        const endHead = r.x + r.getNoteX(bow.endNote!, NoteXPosition.Left);
        expect((o[0] + o[8]) / 2).toBeGreaterThanOrEqual(startHead + reach - 1e-6);
        expect((o[6] + o[14]) / 2).toBeLessThanOrEqual(endHead - reach + 1e-6);
    });

    it('a-tie-on-the-stem-side-starts-after-the-flag', async () => {
        const staff = await render('\\staff {score} \\voice C5.8 C5{t}.4 r.8 r.2 \\voice :2 C4 C4', 800);
        const r = staff.barRenderers[0];
        const bow = bowsOf(staff)[0];
        expect(bow.up).toBe(true);
        const start = bow.startContainer as BeatContainerGlyph;
        const stem = (start.onNotes as ScoreBeatGlyph).stemX;
        const flagRight = stem + r.smuflMetrics.glyphWidths.get(MusicFontSymbol.Flag8thUp)!;
        expect(flagRight).toBeGreaterThan(stem);
        const originX = r.x + r.beatGlyphsStart + start.x + start.onNotes.x;
        const o = bow.pieces[0].outline;
        expect((o[0] + o[8]) / 2).toBeGreaterThanOrEqual(
            originX + flagRight + 0.2 * r.smuflMetrics.oneStaffSpace - 1e-6
        );
    });
    it('inner-tie-ends-go-before-an-accidental-reaching-their-height', async () => {
        // the sharp of F#5 stands a third above the tied inner D5, its ink reaches down to the tie's height
        const staff = await render('\\staff {score} :2 (C5 D5 F5) (C5 D5{t} F#5)', 1300);
        const bows = bowsOf(staff);
        let inner: Bow | null = null;
        for (let i = 0; i < bows.length; i++) {
            if (bows[i].endNote!.realValue === 74) {
                inner = bows[i];
            }
        }
        expect(inner).toBeTruthy();
        const end = inner!.endContainer!;
        const sp = end.renderer.smuflMetrics.oneStaffSpace;
        const accidentals = end.getAccidentalsX() - end.onNotes.x;
        const origin = end.renderer.x + end.renderer.beatGlyphsStart + end.x + end.onNotes.x;
        const o = inner!.pieces[0].outline;
        expect(Math.max(o[6], o[14])).toBeLessThanOrEqual(origin + accidentals - 0.2 * sp + 0.06 * sp);
    });
});

import type { Bow } from '@coderline/alphatab/rendering/bows/Bow';
import { ScoreRenderer } from '@coderline/alphatab/rendering/ScoreRenderer';
import type { RenderStaff } from '@coderline/alphatab/rendering/staves/RenderStaff';
import { Settings } from '@coderline/alphatab/Settings';
import { VisualTestHelper } from 'test/visualTests/VisualTestHelper';
import { describe, expect, it } from 'vitest';

describe('BowPlacementTests', () => {
    async function render(tex: string): Promise<ScoreRenderer> {
        const settings = new Settings();
        VisualTestHelper.prepareSettingsForTest(settings);
        const score = await VisualTestHelper.loadTex(tex, settings);
        const renderer = new ScoreRenderer(settings);
        renderer.width = 1300;
        renderer.error.on(e => {
            throw e;
        });
        renderer.renderScore(score, [0]);
        return renderer;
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

    function snapshot(staff: RenderStaff): number[] {
        const values: number[] = [staff.topOverflow, staff.bottomOverflow, staff.height];
        for (const b of bowsOf(staff)) {
            const p = b.pieces[0];
            for (let i = 0; i < 16; i++) {
                values.push(p.outline[i]);
            }
            values.push(p.left, p.right, p.top, p.bottom);
        }
        staff.systemSkyline.upSky.forEachSegment((x0, x1, h) => values.push(x0, x1, h));
        staff.systemSkyline.downSky.forEachSegment((x0, x1, h) => values.push(x0, x1, h));
        return values;
    }

    it('places-whole-ties-of-the-staff', async () => {
        const renderer = await render('\\staff {score} :4 C4 C4{t} G4 G4{t} | D5 D5{t} A5 A5{t}');
        const staff = renderer.layout!.systems[0].allStaves[0];
        const bows = bowsOf(staff);
        expect(bows.length).toBe(4);
        for (const b of bows) {
            expect(b.endPiece).toBe(null);
            const p = b.pieces[0];
            expect(p.right).toBeGreaterThan(p.left);
        }
        // low notes have up stems and tie below, high notes tie above
        expect(bows.map(b => b.up)).toEqual([false, false, true, true]);
    });

    it('layout-staff-is-idempotent', async () => {
        const renderer = await render('\\staff {score} :4 C4 C4{t} G4 G4{t} | D5 D5{t} A5 A5{t} | A3 A3{t} C6 C6{t}');
        const staff = renderer.layout!.systems[0].allStaves[0];
        const first = snapshot(staff);
        staff.finalizeStaff();
        staff.finalizeStaff();
        expect(snapshot(staff)).toEqual(first);
    });

    it('ties-raise-the-staff-overflow-and-skyline', async () => {
        const renderer = await render('\\staff {score} :4 C6 C6{t} r r');
        const staff = renderer.layout!.systems[0].allStaves[0];
        const bow = bowsOf(staff)[0];
        expect(bow.up).toBe(true);
        const piece = bow.pieces[0];
        expect(piece.top).toBeLessThan(0);
        expect(staff.topOverflow).toBeGreaterThanOrEqual(-piece.top);
        // the skyline covers the tie within half a pixel
        expect(staff.systemSkyline.upSky.maxHeightInRange(piece.left, piece.right)).toBeGreaterThan(-piece.top - 0.5);
    });
});

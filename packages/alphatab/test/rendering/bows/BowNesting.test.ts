import { NoteYPosition } from '@coderline/alphatab/rendering/BarRendererBase';
import { type Bow, BowAnchor, BowKind, type BowPiece } from '@coderline/alphatab/rendering/bows/Bow';
import { BowShape } from '@coderline/alphatab/rendering/bows/BowShape';
import type { BeatContainerGlyph } from '@coderline/alphatab/rendering/glyphs/BeatContainerGlyph';
import type { LineBarRenderer } from '@coderline/alphatab/rendering/LineBarRenderer';
import { ScoreRenderer } from '@coderline/alphatab/rendering/ScoreRenderer';
import { BeamDirection } from '@coderline/alphatab/rendering/utils/BeamDirection';
import { Settings } from '@coderline/alphatab/Settings';
import { VisualTestHelper } from 'test/visualTests/VisualTestHelper';
import { describe, expect, it } from 'vitest';

describe('BowNestingTests', () => {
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

    /** The bows of `kind` created on the rendered bars, in creation order. */
    function bowsOf(renderer: ScoreRenderer, kind: BowKind): Bow[] {
        const bows: Bow[] = [];
        for (const system of renderer.layout!.systems) {
            for (const staff of system.allStaves) {
                for (const bar of staff.barRenderers) {
                    const groups = bar.bowGroupsOrNull;
                    if (groups) {
                        for (const list of groups) {
                            for (const b of list) {
                                if (b.kind === kind) {
                                    bows.push(b);
                                }
                            }
                        }
                    }
                }
            }
        }
        return bows;
    }

    function span(bow: Bow): number {
        const o = bow.pieces[0].outline;
        return o[6] - o[0];
    }

    /**
     * The smallest outward distance from the outer edge of `inner` at t = 0, ¼, ½, ¾ and 1 to the inner edge of `outer`
     * over the points `outer` spans, in staff spaces.
     */
    function gap(outer: BowPiece, inner: BowPiece): number {
        const o = outer.outline;
        const s = outer.up ? -1 : 1;
        const p = inner.outline;
        let min = 1e9;
        for (let k = 0; k < 5; k++) {
            const x = BowShape.cubic(p[0], p[2], p[4], p[6], k / 4);
            if (x > o[8] && x < o[14]) {
                const y = BowShape.cubic(o[9], o[11], o[13], o[15], BowShape.tAtX(o, 8, x));
                min = Math.min(min, s * (y - BowShape.cubic(p[1], p[3], p[5], p[7], k / 4)));
            }
        }
        return min;
    }

    it('places-shorter-slurs-inside-and-longer-ones-clear-them', async () => {
        const renderer = await render(
            '\\staff {score} :8 C5{slur outer} D5{slur inner1} E5 F5{slur inner1} G5 A5{slur inner2} G5{slur inner2} C5{slur outer}'
        );
        const slurs = bowsOf(renderer, BowKind.Slur);
        expect(slurs.length).toBe(3);
        let outer = slurs[0];
        for (let i = 1; i < slurs.length; i++) {
            if (span(slurs[i]) > span(outer)) {
                outer = slurs[i];
            }
        }
        for (let i = 0; i < slurs.length; i++) {
            if (slurs[i] !== outer) {
                expect(slurs[i].up).toBe(outer.up);
                expect(gap(outer.pieces[0], slurs[i].pieces[0])).toBeGreaterThan(0.2 - 0.02);
            }
        }
    });

    it('a-slur-over-a-tie-clears-it', async () => {
        const renderer = await render('\\staff {score} :4 D5{slur s} F5 F5{t} D5{slur s}');
        const slur = bowsOf(renderer, BowKind.Slur)[0];
        const tie = bowsOf(renderer, BowKind.Tie)[0];
        expect(tie.up).toBe(slur.up);
        expect(gap(slur.pieces[0], tie.pieces[0])).toBeGreaterThan(0.2 - 0.02);
    });

    /** The least distance from the inner edge of `outer` to the outer edge of `inner`, both sampled densely. */
    function nearest(outer: BowPiece, inner: BowPiece): number {
        const a = outer.outline;
        const b = inner.outline;
        let min = 1e9;
        for (let i = 0; i <= 200; i++) {
            const ax = BowShape.cubic(a[8], a[10], a[12], a[14], i / 200);
            const ay = BowShape.cubic(a[9], a[11], a[13], a[15], i / 200);
            for (let j = 0; j <= 200; j++) {
                const dx = ax - BowShape.cubic(b[0], b[2], b[4], b[6], j / 200);
                const dy = ay - BowShape.cubic(b[1], b[3], b[5], b[7], j / 200);
                min = Math.min(min, Math.sqrt(dx * dx + dy * dy));
            }
        }
        return min;
    }

    it('a-slur-clears-a-tie-that-converges-with-it-at-their-shared-ends', async () => {
        const renderer = await render('\\staff {score} (C4 E4{slur s} G4).2 (C4{t} F4{slur s} A4).2');
        const slur = bowsOf(renderer, BowKind.Slur)[0];
        const tie = bowsOf(renderer, BowKind.Tie)[0];
        expect(tie.up).toBe(slur.up);
        expect(tie.startBeat).toBe(slur.startBeat);
        expect(tie.endBeat).toBe(slur.endBeat);
        const sp = slur.startContainer!.renderer.smuflMetrics.oneStaffSpace;
        expect(nearest(slur.pieces[0], tie.pieces[0])).toBeGreaterThan(0.1 * sp);
    });

    it('chained-slurs-do-not-lift-over-each-other', async () => {
        const alone = bowsOf(await render('\\staff {score} :4 C5 D5{slur b} E5 F5{slur b}'), BowKind.Slur);
        const chained = bowsOf(
            await render('\\staff {score} :4 C5{legatoOrigin} D5{slur b} E5 F5{slur b}'),
            BowKind.Slur
        );
        expect(chained.length).toBe(2);
        const later = chained[0].startBeat.index === 1 ? chained[0] : chained[1];
        expect(later.up).toBe(alone[0].up);
        const o = later.pieces[0].outline;
        const a = alone[0].pieces[0].outline;
        // the start of the centre line lies midway between the two edges
        expect((o[1] + o[9]) / 2).toBeCloseTo((a[1] + a[9]) / 2, 6);
        // both ends sit at the shared note, 0.2 staff spaces apart
        const earlier = later === chained[0] ? chained[1] : chained[0];
        const e = earlier.pieces[0].outline;
        const sp = later.startContainer!.renderer.smuflMetrics.oneStaffSpace;
        expect(((o[0] + o[8]) / 2 - (e[6] + e[14]) / 2) / sp).toBeCloseTo(0.2, 6);
        expect(earlier.endBeat).toBe(later.startBeat);
    });

    /** The container of the start (`atStart`) or end beat of `bow`. */
    function containerAt(bow: Bow, atStart: boolean): BeatContainerGlyph {
        return atStart ? bow.startContainer! : bow.endContainer!;
    }

    it('a-tuplet-bracket-reaching-a-slur-end-keeps-the-stem-gap', async () => {
        const renderer = await render('\\staff {score} :8 {tu 3} E4{slur (s up)} F4 G4{slur s} :4 r r r');
        const slur = bowsOf(renderer, BowKind.Slur)[0];
        expect(slur.up).toBe(true);
        const bar = slur.startContainer!.renderer as LineBarRenderer;
        const group = bar.voiceContainer.tupletGroups!.get(0)![0];
        const line = new Float64Array(6);
        expect(bar.getTupletBracket(group, bar.tupletSymbols(group), line, 0, 2)).toBe(BeamDirection.Up);
        const metrics = bar.smuflMetrics;
        const o = slur.pieces[0].outline;
        // the bracket reaches beyond the start: it is cut where the slur's span begins
        const x = o[8] + metrics.slurEndpointThickness;
        expect(bar.x + line[0]).toBeLessThan(x);
        const k = (line[3] - line[1]) / (line[2] - line[0]);
        const bracket = line[1] + k * (x - bar.x - line[0]) - metrics.tupletBracketThickness / 2;
        const inner = BowShape.cubic(o[9], o[11], o[13], o[15], BowShape.tAtX(o, 8, x));
        expect(bracket - inner).toBeGreaterThan(0.35 * metrics.oneStaffSpace - 0.01);
    });

    it('slur-ends-toward-another-voice-stay-beside-their-notes', async () => {
        const renderer = await render(
            '\\staff {score} \\voice :2 E5 E5 | (C5 E5{slur (s1 down)}) G5{slur s1} \\voice :2 C4 C4 | A4 F4'
        );
        const slur = bowsOf(renderer, BowKind.Slur)[0];
        expect(slur.up).toBe(false);
        expect(slur.start.anchor).toBe(BowAnchor.Beside);
        expect(slur.end.anchor).toBe(BowAnchor.Beside);
        const start = containerAt(slur, true);
        const sp = start.renderer.smuflMetrics.oneStaffSpace;
        const low = start.beat.notes[0].realValue < start.beat.notes[1].realValue ? 0 : 1;
        const centre = start.y + start.getNoteY(start.beat.notes[low], NoteYPosition.Center);
        expect(Math.abs(slur.pieces[0].outline[9] - centre)).toBeLessThan(0.2 * sp);
    });
});

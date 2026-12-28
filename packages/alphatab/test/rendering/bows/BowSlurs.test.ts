import { NoteXPosition, NoteYPosition } from '@coderline/alphatab/rendering/BarRendererBase';
import { type Bow, BowKind } from '@coderline/alphatab/rendering/bows/Bow';
import { BowEnds } from '@coderline/alphatab/rendering/bows/BowEnds';
import { BowShape } from '@coderline/alphatab/rendering/bows/BowShape';
import { ScoreRenderer } from '@coderline/alphatab/rendering/ScoreRenderer';
import { Settings } from '@coderline/alphatab/Settings';
import { VisualTestHelper } from 'test/visualTests/VisualTestHelper';
import { describe, expect, it } from 'vitest';

describe('BowSlursTests', () => {
    async function slursOf(tex: string): Promise<Bow[]> {
        return slursIn(await render(tex, new Settings()));
    }

    async function render(tex: string, settings: Settings): Promise<ScoreRenderer> {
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

    function slursIn(renderer: ScoreRenderer): Bow[] {
        const slurs: Bow[] = [];
        for (const system of renderer.layout!.systems) {
            for (const staff of system.allStaves) {
                for (const bar of staff.barRenderers) {
                    const groups = bar.bowGroupsOrNull;
                    if (groups) {
                        for (const list of groups) {
                            for (const b of list) {
                                if (b.kind === BowKind.Slur) {
                                    slurs.push(b);
                                }
                            }
                        }
                    }
                }
            }
        }
        return slurs;
    }

    /** The apex of a horizontal default slur of length `length`, in staff spaces. */
    function apex(length: number): number {
        const c = new Array<number>(8).fill(0);
        c[6] = length;
        BowShape.bow(c, true, 2.5, 0.3);
        return -BowShape.middleY(c);
    }

    it('slur-apex-saturates', () => {
        const lengths = [1, 2, 4, 8, 16, 32, 64];
        const apexes = [0.22, 0.43, 0.77, 1.18, 1.49, 1.68, 1.78];
        for (let i = 0; i < lengths.length; i++) {
            expect(Math.abs(apex(lengths[i]) - apexes[i])).toBeLessThanOrEqual(0.01);
        }
    });

    it('one-slur-between-two-chords', async () => {
        const slurs = await slursOf(
            '\\staff {score} (C4{slur a} E4{slur b} G4{slur c}).2 (D4{slur a} F4{slur b} A4{slur c}).2'
        );
        expect(slurs.length).toBe(1);
    });

    it('slurs-go-opposite-the-stems', async () => {
        const high = await slursOf('\\staff {score} :4 C5{slur s} D5 E5{slur s} r');
        expect(high[0].up).toBe(true);
        const low = await slursOf('\\staff {score} :4 C4{slur s} D4 E4{slur s} r');
        expect(low[0].up).toBe(false);
    });

    it('slurs-over-mixed-stems-go-up', async () => {
        // the stems change from up to down within the slur
        const slurs = await slursOf('\\staff {score} :4 C4{slur s} D4 A5 B5{slur s}');
        expect(slurs[0].up).toBe(true);
    });

    it('slur-ends-at-rests-stand-over-the-beat-middle-beyond-the-rest', async () => {
        // a beat legato from a rest and one to a rest; both curve up, over the rests' middles
        const slurs = await slursOf('\\staff {score} :4 r{legatoOrigin} C5 D5{legatoOrigin} r');
        expect(slurs.length).toBe(2);
        for (let i = 0; i < 2; i++) {
            const bow = slurs[i];
            const atStart = bow.startBeat.isRest;
            const rest = atStart ? bow.startContainer! : bow.endContainer!;
            const metrics = rest.renderer.smuflMetrics;
            const o = bow.pieces[0].outline;
            const k = atStart ? 0 : 6;
            expect(bow.up, `slur ${i}`).toBe(true);
            expect((o[k] + o[k + 8]) / 2, `slur ${i}`).toBeCloseTo(BowEnds.originX(rest) + rest.onNotes.width / 2, 6);
            // the gap lies between the rest's top and the slur's inner edge
            const top = rest.y + rest.getRestY(NoteYPosition.Top);
            const centre = top - 0.5 * metrics.oneStaffSpace - 0.5 * metrics.slurEndpointThickness;
            // half a staff space beyond the rest, a quarter staff space off the staff lines
            expect(Math.abs((o[k + 1] + o[k + 9]) / 2 - centre), `slur ${i}`).toBeLessThan(2.5);
        }
    });

    it('slur-ends-toward-the-staff-keep-off-the-ledger-lines', async () => {
        // A3 lies below the staff with a ledger line between it and the staff; the forced up slur ends beyond it
        const slurs = await slursOf('\\staff {score} :4 A3{slur (s up)}{beam down} B4 C5 A3{slur s}{beam down}');
        expect(slurs.length).toBe(1);
        const bow = slurs[0];
        expect(bow.up).toBe(true);
        const o = bow.pieces[0].outline;
        const ends = [bow.startContainer!, bow.endContainer!];
        for (let i = 0; i < 2; i++) {
            const container = ends[i];
            const metrics = container.renderer.smuflMetrics;
            const note = container.beat.notes[0];
            const toward = i === 0 ? 1 : -1;
            const head =
                BowEnds.originX(container) -
                container.onNotes.x +
                container.getNoteX(note, i === 0 ? NoteXPosition.Right : NoteXPosition.Left);
            const x = (o[6 * i] + o[6 * i + 8]) / 2;
            expect(toward * (x - head), `end ${i}`).toBeGreaterThan(
                metrics.legerLineExtension + 0.2 * metrics.oneStaffSpace - 1e-6
            );
        }
    });

    it('slurs-take-the-stem-side-of-their-voice', async () => {
        const slurs = await slursOf(
            '\\staff {score} \\voice :4 C5{slur s} D5{slur s} r.2 \\voice :4 C4{slur t} D4{slur t} r.2'
        );
        expect(slurs.length).toBe(2);
        expect(slurs[0].up).toBe(true);
        expect(slurs[1].up).toBe(false);
    });

    it('grace-slurs-go-to-the-heads-side-of-the-grace', async () => {
        // the grace stem points up; a chord at the end turns the slur up
        const plain = await slursOf('\\staff {score} :4 E4{gr slur s} D4{slur s} r.2');
        expect(plain[0].up).toBe(false);
        const chord = await slursOf('\\staff {score} :4 E4{gr slur s} (D4{slur s} F4) r.2');
        expect(chord[0].up).toBe(true);
    });

    it('legato-origin-on-the-last-beat-draws-nothing', async () => {
        const slurs = await slursOf('\\staff {score} :4 C5 D5 E5 F5{legatoOrigin}');
        expect(slurs.length).toBe(0);
    });

    it('legato-chain-is-one-slur', async () => {
        const slurs = await slursOf('\\staff {numbered} C4.4{legatoOrigin} D4.4{legatoOrigin} E4.4{legatoOrigin} F4.4');
        expect(slurs.length).toBe(1);
        expect(slurs[0].startBeat.index).toBe(0);
        expect(slurs[0].endBeat.index).toBe(3);
    });

    it('numbered-chord-slur-above-the-top-numbers', async () => {
        const slurs = await slursOf(
            '\\staff {numbered} (C4{slur a} E4{slur b} G4{slur c}).2 (D4{slur a} F4{slur b} A4{slur c}).2'
        );
        expect(slurs.length).toBe(1);
        expect(slurs[0].startNote!.realValue).toBe(67);
        expect(slurs[0].endNote!.realValue).toBe(69);
        expect(slurs[0].up).toBe(true);
    });

    it('numbered-common-tone-keeps-its-tie-under-the-chord-slur', async () => {
        // the C4 of both chords is tied; the one slur over the top numbers covers that tie
        const renderer = await render(
            '\\staff {numbered} (C4 E4{slur a} G4{slur b}).2 (C4{t} F4{slur a} A4{slur b}).2',
            new Settings()
        );
        const slurs = slursIn(renderer);
        expect(slurs.length).toBe(1);
        let tie: Bow | null = null;
        for (const list of renderer.layout!.systems[0].allStaves[0].barRenderers[0].bowGroupsOrNull!) {
            for (const b of list) {
                if (b.kind === BowKind.Tie) {
                    tie = b;
                }
            }
        }
        expect(tie).toBeTruthy();
        expect(tie!.endNote!.realValue).toBe(60);
        // at the middle, the slur's inner edge lies above the tie's outer edge
        const o = slurs[0].pieces[0].outline;
        expect((o[9] + o[15]) * 0.125 + (o[11] + o[13]) * 0.375).toBeLessThan(tie!.pieces[0].top);
    });

    it('numbered-slur-ends-are-level-from-a-dotted-to-a-plain-number', async () => {
        const slurs = await slursOf('\\staff {numbered} :4 C6{slur s} D5 E5 F5{slur s}');
        expect(slurs.length).toBe(1);
        const o = slurs[0].pieces[0].outline;
        expect(o[1]).toBeCloseTo(o[7], 6);
        expect(o[9]).toBeCloseTo(o[15], 6);
    });

    it('numbered-chord-slur-below-a-tied-top-number', async () => {
        // the top G4 is tied across, so the slur connects C4 and D4 below it
        const slurs = await slursOf('\\staff {numbered} (C4{slur a} G4).2 (D4{slur a} G4{t}).2');
        expect(slurs.length).toBe(1);
        expect(slurs[0].startNote!.realValue).toBe(60);
        expect(slurs[0].endNote!.realValue).toBe(62);
    });

    it('numbered-slur-of-a-hidden-chord-note', async () => {
        const slurs = await slursOf(
            `\\staff {numbered} \\staffDisplay numbered { notes singleNote }
            (C4{slur a} E4).2 (D4{slur a} F4).2`
        );
        expect(slurs.length).toBe(1);
        expect(slurs[0].startNote!.realValue).toBe(64);
        expect(slurs[0].endNote!.realValue).toBe(65);
    });

    it('slurs-need-both-notes-written', async () => {
        // each slur has one invisible chord note as an end (MusicXML print-object="no"): neither is drawn
        const settings = new Settings();
        VisualTestHelper.prepareSettingsForTest(settings);
        const score = await VisualTestHelper.loadTex(
            '\\staff {score} :4 (A4{slur a} E4) C5{slur a} A4{slur b} (C5{slur b} E5)',
            settings
        );
        const beats = score.tracks[0].staves[0].bars[0].voices[0].beats;
        for (const beat of [beats[0], beats[3]]) {
            for (const n of beat.notes) {
                n.isVisible = n.isSlurOrigin || n.isSlurDestination ? false : n.isVisible;
            }
        }
        const renderer = new ScoreRenderer(settings);
        renderer.width = 1300;
        renderer.error.on(e => {
            throw e;
        });
        renderer.renderScore(score, [0]);
        expect(slursIn(renderer).length).toBe(0);
    });

    it('tab-draws-effect-slurs-only', async () => {
        const slurs = await slursOf('\\staff {tabs} :4 5.3{h slur s} 7.3{slur s} 5.3{legatoOrigin} 7.3');
        expect(slurs.length).toBe(1);
    });

    it('slurs-meet-the-ties-at-their-shared-notes', async () => {
        // the slur ends at the tie leaving its end note and starts at the tie arriving at its start note
        const renderer = await render(
            '\\staff {score} :4 D5{slur s1} E5 F5{slur s1} F5{t} | B4 B4{t slur s2} B4 B4{slur s2}',
            new Settings()
        );
        const staff = renderer.layout!.systems[0].allStaves[0];
        const sp = staff.barRenderers[0].smuflMetrics.oneStaffSpace;
        const slurs = slursIn(renderer);
        const ties: Bow[] = [];
        for (const bar of staff.barRenderers) {
            for (const list of bar.bowGroupsOrNull ?? []) {
                for (const b of list) {
                    if (b.kind === BowKind.Tie) {
                        ties.push(b);
                    }
                }
            }
        }
        expect(slurs.length).toBe(2);
        expect(ties.length).toBe(2);
        expect(slurs[0].up).toBe(ties[0].up);
        expect(slurs[1].up).toBe(ties[1].up);
        const s = slurs[0].pieces[0].outline;
        const t = ties[0].pieces[0].outline;
        expect((s[6] + s[14]) / 2).toBeCloseTo((t[0] + t[8]) / 2 - 0.1 * sp, 6);
        expect((s[7] + s[15]) / 2).toBeCloseTo((t[1] + t[9]) / 2, 6);
        const u = slurs[1].pieces[0].outline;
        const v = ties[1].pieces[0].outline;
        expect((u[0] + u[8]) / 2).toBeCloseTo((v[6] + v[14]) / 2 + 0.1 * sp, 6);
        expect((u[1] + u[9]) / 2).toBeCloseTo((v[7] + v[15]) / 2, 6);
    });

    it('incoming-slurs-skip-the-mixed-stem-check', async () => {
        // the stems change between the ends, which turns the slur up; from before the rendered bars it goes
        // opposite the stem of its end
        const tex = '\\staff {score} :4 C4{slur s} D4 A5 B5 | C4 D4 E4 F4{slur s}';
        const full = await slursOf(tex);
        expect(full.length).toBe(1);
        expect(full[0].up).toBe(true);
        const settings = new Settings();
        settings.display.startBar = 2;
        const incoming = slursIn(await render(tex, settings));
        expect(incoming.length).toBe(1);
        expect(incoming[0].startContainer).toBe(null);
        expect(incoming[0].up).toBe(false);
    });
});

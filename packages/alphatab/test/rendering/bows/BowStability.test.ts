import { Environment, RenderEngineFactory } from '@coderline/alphatab/Environment';
import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import type { Score } from '@coderline/alphatab/model/Score';
import { CssFontSvgCanvas } from '@coderline/alphatab/platform/svg/CssFontSvgCanvas';
import type { BowPiece } from '@coderline/alphatab/rendering/bows/Bow';
import type { RenderHints } from '@coderline/alphatab/rendering/IScoreRenderer';
import type { RenderFinishedEventArgs } from '@coderline/alphatab/rendering/RenderFinishedEventArgs';
import { ScoreRenderer } from '@coderline/alphatab/rendering/ScoreRenderer';
import { BeamDirection } from '@coderline/alphatab/rendering/utils/BeamDirection';
import { Settings } from '@coderline/alphatab/Settings';
import { describe, expect, it } from 'vitest';

/**
 * @internal
 */
class BowStabilityRenderHints implements RenderHints {
    public reuseViewport?: boolean;
    public firstChangedMasterBar?: number;
}

/**
 * An SVG canvas whose result is the list of the bow outlines it filled (a move, two cubic curves joined by lines), in
 * paint order: the points of each outline.
 * @internal
 */
class BowStabilityCanvas extends CssFontSvgCanvas {
    private _bows: number[] = [];
    private _path: string = '';
    private readonly _points: number[] = [];

    public override beginRender(width: number, height: number): void {
        super.beginRender(width, height);
        this._bows = [];
        this._startPath();
    }

    public override beginPath(): void {
        super.beginPath();
        this._startPath();
    }

    public override closePath(): void {
        super.closePath();
        this._path += 'Z';
    }

    public override moveTo(x: number, y: number): void {
        super.moveTo(x, y);
        this._add('M', x, y);
    }

    public override lineTo(x: number, y: number): void {
        super.lineTo(x, y);
        this._add('L', x, y);
    }

    public override quadraticCurveTo(cpx: number, cpy: number, x: number, y: number): void {
        super.quadraticCurveTo(cpx, cpy, x, y);
        this._path += 'Q';
    }

    public override bezierCurveTo(cp1X: number, cp1Y: number, cp2X: number, cp2Y: number, x: number, y: number): void {
        super.bezierCurveTo(cp1X, cp1Y, cp2X, cp2Y, x, y);
        this._add('C', cp1X, cp1Y);
        this._points.push(cp2X, cp2Y, x, y);
    }

    public override fill(): void {
        super.fill();
        if (this._path === 'MCLCL') {
            const points = this._points;
            for (let i = 0; i < points.length; i++) {
                this._bows.push(points[i]);
            }
        }
        this._startPath();
    }

    public override stroke(): void {
        super.stroke();
        this._startPath();
    }

    public override endRender(): unknown {
        super.endRender();
        return this._bows;
    }

    private _startPath(): void {
        this._path = '';
        this._points.splice(0, this._points.length);
    }

    private _add(command: string, x: number, y: number): void {
        this._path += command;
        this._points.push(x, y);
    }
}

/**
 * Records the partials a renderer registers and paints them on request, as a lazy viewer does.
 * @internal
 */
class BowStabilityViewer {
    public static readonly engine: string = 'bow-stability';
    public readonly renderer: ScoreRenderer;
    private readonly _layouts: RenderFinishedEventArgs[] = [];
    private readonly _painted: Map<string, number[]> = new Map<string, number[]>();

    public constructor(settings: Settings, width: number) {
        if (!Environment.renderEngines.has(BowStabilityViewer.engine)) {
            Environment.renderEngines.set(
                BowStabilityViewer.engine,
                new RenderEngineFactory(false, () => new BowStabilityCanvas())
            );
        }
        settings.core.engine = BowStabilityViewer.engine;
        const renderer = new ScoreRenderer(settings);
        renderer.width = width;
        renderer.error.on(e => {
            throw e;
        });
        renderer.partialLayoutFinished.on(e => {
            this._layouts.push(e);
        });
        renderer.partialRenderFinished.on(e => {
            this._painted.set(e.id, e.renderResult as number[]);
        });
        this.renderer = renderer;
    }

    /**
     * Runs `action` and paints every partial it registered, top to bottom: per partial its y and height, then its
     * bow outlines.
     */
    public picture(action: () => void): number[][] {
        const layouts = this._layouts;
        layouts.splice(0, layouts.length);
        action();
        return this.repaint();
    }

    /** Paints the partials of the last {@link picture} again. */
    public repaint(): number[][] {
        const ordered = this._layouts.slice();
        ordered.sort((a, b) => a.y - b.y);
        const picture: number[][] = [];
        for (let i = 0; i < ordered.length; i++) {
            const layout = ordered[i];
            this.renderer.renderResult(layout.id);
            const partial: number[] = [layout.y, layout.height];
            const curves = this._painted.get(layout.id)!;
            for (let j = 0; j < curves.length; j++) {
                partial.push(curves[j]);
            }
            picture.push(partial);
        }
        return picture;
    }
}

describe('BowStabilityTests', () => {
    /** Where two pictures first differ by more than a thousandth, or '' when they do not. */
    function difference(actual: number[][], expected: number[][]): string {
        if (actual.length !== expected.length) {
            return `partials ${actual.length} != ${expected.length}`;
        }
        for (let i = 0; i < actual.length; i++) {
            const a = actual[i];
            const e = expected[i];
            if (a.length !== e.length) {
                return `partial ${i}: ${a.length} != ${e.length} numbers`;
            }
            for (let k = 0; k < a.length; k++) {
                if (Math.abs(a[k] - e[k]) > 0.001) {
                    return `partial ${i} number ${k}: ${a[k]} != ${e[k]}`;
                }
            }
        }
        return '';
    }

    // ties cross most bar lines, so every width breaks some of them, and some systems change height
    const tex =
        '\\staff {score} :2 C5 (E4 G4) | (E4{t} G4{t}) A5 | A5{t} (C4 D4) | (C4{t} D4{t}) B3 | B3{t} F5 | ' +
        'F5{t} (A5 C6) | (A5{t} C6{t}) G4 | G4{t} :4 E4 E4{t} | :1 E4{t} | E4{t} | :2 (D4 F4 A4) C6 | ' +
        '(D4{t} F4{t} A4{t}) C6{t} | :4 B4 C5 D5 E5 | E5{t} F5 G5 A5';

    function createSettings(barsPerRow: number): Settings {
        const settings = new Settings();
        settings.core.enableLazyLoading = true;
        settings.display.barsPerRow = barsPerRow;
        return settings;
    }

    function fresh(score: Score, settings: Settings, width: number): number[][] {
        const viewer = new BowStabilityViewer(settings, width);
        return viewer.picture(() => viewer.renderer.renderScore(score, [0]));
    }

    // slurs across one and two breaks at most widths, from both stem directions
    const slurTex =
        '\\staff {score} :4 C5{slur a} D5 E5 F5 | G5 A5 B5 C6 | D6 C6 B5 A5{slur a} | :2 E4{slur b} G4 | C4 A3{slur b} | ' +
        ':4 F5{slur c} E5 D5 C5 | B4 A4 G4 F4 | E4 D4 C4 D4 | E4 F4 G4 A4{slur c}';

    function checkResizes(source: string, barsPerRow: number, widths: number[]): void {
        const settings = createSettings(barsPerRow);
        const score = ScoreLoader.loadAlphaTex(source, settings);
        const viewer = new BowStabilityViewer(settings, 1300);
        viewer.picture(() => viewer.renderer.renderScore(score, [0]));
        for (let i = 0; i < widths.length; i++) {
            viewer.renderer.width = widths[i];
            const resized = viewer.picture(() => viewer.renderer.resizeRender());
            expect(`${widths[i]}: ${difference(resized, fresh(score, settings, widths[i]))}`).toBe(`${widths[i]}: `);
        }
    }

    it('resize-equals-a-fresh-render', () => {
        checkResizes(tex, -1, [800, 500, 1500, 800, 430, 1300]);
    });

    it('bars-per-row-resize-equals-a-fresh-render', () => {
        checkResizes(tex, 2, [600, 350, 900, 350]);
    });

    it('slurs-across-breaks-resize-equal-a-fresh-render', () => {
        checkResizes(slurTex, -1, [800, 500, 1500, 430, 1300]);
        checkResizes(slurTex, 2, [600, 350, 900]);
    });

    it('bars-per-row-systems-move-with-tie-heights', () => {
        // the high chord ties of bar 6 widen the system holding them at the narrow width only
        const settings = createSettings(2);
        const score = ScoreLoader.loadAlphaTex(tex, settings);
        const viewer = new BowStabilityViewer(settings, 900);
        const wide = viewer.picture(() => viewer.renderer.renderScore(score, [0]));
        viewer.renderer.width = 350;
        const narrow = viewer.picture(() => viewer.renderer.resizeRender());
        expect(narrow.length).toBe(wide.length);
        let moved = false;
        for (let i = 1; i < narrow.length; i++) {
            expect(narrow[i][0]).toBe(narrow[i - 1][0] + narrow[i - 1][1]);
            moved = moved || narrow[i][1] !== wide[i][1];
        }
        expect(moved).toBe(true);
        expect(difference(narrow, fresh(score, settings, 350))).toBe('');
    });

    function checkPartialUpdate(partialTex: string, changedBar: number): void {
        const settings = createSettings(1);
        const score = ScoreLoader.loadAlphaTex(partialTex, settings);
        const viewer = new BowStabilityViewer(settings, 600);
        viewer.picture(() => viewer.renderer.renderScore(score, [0]));
        // the tie ending in the changed bar now curves up, which changes its piece on the system before
        const note = score.tracks[0].staves[0].bars[changedBar].voices[0].beats[0].notes[0];
        note.tieDirection = BeamDirection.Up;
        const hints = new BowStabilityRenderHints();
        hints.firstChangedMasterBar = changedBar;
        const updated = viewer.picture(() => viewer.renderer.render(hints));
        expect(difference(updated, fresh(score, settings, 600))).toBe('');
    }

    it('partial-update-repaints-the-start-piece', () => {
        checkPartialUpdate('\\staff {score} :1 G4 | G4{t} | C5 | D5', 1);
    });

    it('partial-update-keeps-continuations-into-the-rebuilt-systems', () => {
        // the update starts at the system holding the start of the tie into bar 2, which also ends the tie from bar 0
        checkPartialUpdate('\\staff {score} :1 G4 | G4{t} | G4{t} | D5', 2);
    });

    it('partial-update-repaints-slur-pieces-and-keeps-continuations', () => {
        // a slur over three systems ends at a tie destination; the tie from the middle system is open there too
        checkPartialUpdate('\\staff {score} :1 C5{slur s} | D5 | D5{t slur s} | E5', 2);
        checkPartialUpdate('\\staff {score} :1 C5{slur s} | D5{slur s} | D5 | D5{t}', 3);
    });

    it('partial-update-of-a-lengthened-slur-equals-a-fresh-render', () => {
        // the slur from bar 2 is lengthened to bar 5
        const settings = createSettings(1);
        const score = ScoreLoader.loadAlphaTex(
            '\\staff {score} :1 C5 | D5 | E5{slur s} | F5{slur s} | G5 | A5 | B5',
            settings
        );
        const viewer = new BowStabilityViewer(settings, 600);
        viewer.picture(() => viewer.renderer.renderScore(score, [0]));
        const bars = score.tracks[0].staves[0].bars;
        const origin = bars[2].voices[0].beats[0].notes[0];
        const oldEnd = bars[3].voices[0].beats[0].notes[0];
        const newEnd = bars[5].voices[0].beats[0].notes[0];
        oldEnd.slurOrigin = null;
        oldEnd.isSlurDestination = false;
        origin.slurDestination = newEnd;
        newEnd.slurOrigin = origin;
        newEnd.isSlurDestination = true;
        const hints = new BowStabilityRenderHints();
        hints.firstChangedMasterBar = 2;
        const updated = viewer.picture(() => viewer.renderer.render(hints));
        expect(difference(updated, fresh(score, settings, 600))).toBe('');
    });

    it('lazy-partials-paint-the-geometry-final-at-their-registration', () => {
        // with lazy loading the partials paint after the whole layout; every piece is final when the partial of its
        // system is registered, and painting does not change it
        const settings = createSettings(1);
        const score = ScoreLoader.loadAlphaTex(slurTex, settings);
        const viewer = new BowStabilityViewer(settings, 600);
        const pieces: BowPiece[] = [];
        const outlines: number[][] = [];
        viewer.renderer.partialLayoutFinished.on(() => {
            const systems = viewer.renderer.layout!.systems;
            for (let i = 0; i < systems.length; i++) {
                const staff = systems[i].allStaves[0];
                for (let r = 0; r < staff.barRenderers.length; r++) {
                    const groups = staff.barRenderers[r].bowGroupsOrNull;
                    for (let g = 0; groups !== null && g < groups.length; g++) {
                        for (let b = 0; b < groups[g].length; b++) {
                            const bow = groups[g][b];
                            for (let k = 0; k < bow.pieces.length && bow.startSystem + k < systems.length; k++) {
                                if (pieces.indexOf(bow.pieces[k]) < 0) {
                                    pieces.push(bow.pieces[k]);
                                    outlines.push(Array.from(bow.pieces[k].outline));
                                }
                            }
                        }
                    }
                }
            }
        });
        const first = viewer.picture(() => viewer.renderer.renderScore(score, [0]));
        expect(pieces.length).toBeGreaterThan(5);
        for (let p = 0; p < pieces.length; p++) {
            for (let i = 0; i < 16; i++) {
                expect(pieces[p].outline[i]).toBe(outlines[p][i]);
            }
        }
        expect(difference(viewer.repaint(), first)).toBe('');
    });

    it('repeated-finalize-is-idempotent', () => {
        const settings = createSettings(1);
        const score = ScoreLoader.loadAlphaTex('\\staff {score} :1 G4 | G4{t} | (C4 E4) | (C4{t} E4{t})', settings);
        const viewer = new BowStabilityViewer(settings, 600);
        const first = viewer.picture(() => viewer.renderer.renderScore(score, [0]));
        const systems = viewer.renderer.layout!.systems;
        // the first system alone, then all of them in order
        systems[0].finalizeSystem();
        expect(difference(viewer.repaint(), first)).toBe('');
        for (let i = 0; i < systems.length; i++) {
            systems[i].finalizeSystem();
        }
        expect(difference(viewer.repaint(), first)).toBe('');
    });
});

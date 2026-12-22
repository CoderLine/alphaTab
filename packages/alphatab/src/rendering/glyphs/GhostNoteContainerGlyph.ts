import type { Color } from '@coderline/alphatab/model/Color';
import { type Note, NoteSubElement } from '@coderline/alphatab/model/Note';
import { NotationElement } from '@coderline/alphatab/NotationSettings';
import type { ICanvas } from '@coderline/alphatab/platform/ICanvas';
import type { BarRendererBase } from '@coderline/alphatab/rendering/BarRendererBase';
import { GhostParenthesisGlyph } from '@coderline/alphatab/rendering/glyphs/GhostParenthesisGlyph';
import { Glyph } from '@coderline/alphatab/rendering/glyphs/Glyph';
import type { ScoreBarRenderer } from '@coderline/alphatab/rendering/ScoreBarRenderer';
import { ElementStyleHelper } from '@coderline/alphatab/rendering/utils/ElementStyleHelper';

/**
 * @internal
 */
export class GhostNoteInfo {
    public steps: number = 0;
    public isGhost: boolean;
    public color: Color | undefined;

    public constructor(line: number, isGhost: boolean, color: Color | undefined) {
        this.steps = line;
        this.isGhost = isGhost;
        this.color = color;
    }
}

/**
 * @internal
 */
export class GhostNoteContainerGlyph extends Glyph {
    private _isOpen: boolean;
    private _infos: GhostNoteInfo[] = [];
    private _glyphs: Glyph[] = [];
    public isEmpty: boolean = true;

    public constructor(isOpen: boolean) {
        super(0, 0);
        this._isOpen = isOpen;
    }

    /**
     * Whether any visible note of the given ones is shown with parentheses.
     */
    public static hasAnyParenthesis(renderer: BarRendererBase, notes: Note[]): boolean {
        for (const n of notes) {
            if (n.isVisible && GhostNoteContainerGlyph._hasParenthesis(renderer, n)) {
                return true;
            }
        }
        return false;
    }

    private static _hasParenthesis(renderer: BarRendererBase, n: Note): boolean {
        return (
            n.isGhost ||
            (GhostNoteContainerGlyph._isTiedBend(n) &&
                renderer.settings.notation.isNotationElementVisible(NotationElement.ParenthesisOnTiedBends))
        );
    }

    public addParenthesis(n: Note): void {
        const sr: ScoreBarRenderer = this.renderer as ScoreBarRenderer;
        const steps: number = sr.getNoteSteps(n);
        const hasParenthesis: boolean = GhostNoteContainerGlyph._hasParenthesis(sr, n);

        const color = ElementStyleHelper.noteColor(sr.resources, NoteSubElement.Effects, n);

        this._add(new GhostNoteInfo(steps, hasParenthesis, color));
    }

    public addParenthesisOnSteps(line: number, hasParenthesis: boolean): void {
        const info: GhostNoteInfo = new GhostNoteInfo(line, hasParenthesis, undefined);
        this._add(info);
    }

    private _add(info: GhostNoteInfo): void {
        this._infos.push(info);
        if (info.isGhost) {
            this.isEmpty = false;
        }
    }

    private static _isTiedBend(note: Note): boolean {
        if (note.isTieDestination) {
            if (note.tieOrigin!.hasBend) {
                return true;
            }
            return GhostNoteContainerGlyph._isTiedBend(note.tieOrigin!);
        }
        return false;
    }

    public override doLayout(): void {
        const sr: ScoreBarRenderer = this.renderer as ScoreBarRenderer;
        this._infos.sort((a, b) => {
            return a.steps - b.steps;
        });
        let previousGlyph: GhostParenthesisGlyph | null = null;
        const sizePerLine: number = sr.getScoreHeight(1);

        for (let i = 0, j = this._infos.length; i < j; i++) {
            let g: GhostParenthesisGlyph;
            if (!this._infos[i].isGhost) {
                previousGlyph = null;
            } else if (!previousGlyph) {
                g = new GhostParenthesisGlyph(this._isOpen);
                g.colorOverride = this._infos[i].color;
                g.renderer = this.renderer;
                g.y = sr.getScoreY(this._infos[i].steps) - sizePerLine;
                g.height = sizePerLine * 2;
                this._glyphs.push(g);
                previousGlyph = g;
            } else {
                const y: number = sr.getScoreY(this._infos[i].steps) + sizePerLine;
                previousGlyph.height = y - previousGlyph.y;
            }
        }
        for (const g of this._glyphs) {
            g.doLayout();
        }
        this.width = this._glyphs.length > 0 ? this._glyphs[0].width : 0;
    }

    public override getBoundingBoxTop(): number {
        let top = Number.NaN;
        for (const g of this._glyphs) {
            top = !(top <= g.y) ? g.y : top;
        }
        return this.y + top;
    }

    public override getBoundingBoxBottom(): number {
        let bottom = Number.NaN;
        for (const g of this._glyphs) {
            bottom = !(bottom >= g.y + g.height) ? g.y + g.height : bottom;
        }
        return this.y + bottom;
    }

    public override paint(cx: number, cy: number, canvas: ICanvas): void {
        super.paint(cx, cy, canvas);
        for (const g of this._glyphs) {
            g.paint(cx + this.x, cy + this.y, canvas);
        }
    }
}

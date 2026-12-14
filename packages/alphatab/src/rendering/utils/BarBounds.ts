import type { Bar } from '@coderline/alphatab/model/Bar';
import type { BeatBounds } from '@coderline/alphatab/rendering/utils/BeatBounds';
import type { Bounds } from '@coderline/alphatab/rendering/utils/Bounds';
import type { MasterBarBounds } from '@coderline/alphatab/rendering/utils/MasterBarBounds';

/**
 * Represents the boundaries of a single bar.
 * @public
 */
export class BarBounds {
    /**
     * Gets or sets the reference to the related {@link MasterBarBounds}
     */
    public masterBarBounds!: MasterBarBounds;

    /**
     * Gets or sets the bounds of the staff body of this bar: the full width of the bar, from the top to the
     * bottom of the staff. Effect bands above or below the staff and ink reaching out of the staff (ledger
     * lines, stems) are not included.
     * @remarks
     * The visual and real bounds of a bar are the same.
     */
    public visualBounds!: Bounds;

    /**
     * Gets or sets the bounds of the staff body of this bar, the same as {@link visualBounds}.
     */
    public realBounds!: Bounds;

    /**
     * Gets or sets the kind of staff this bar is rendered on: `score` (standard notation), `tab` (tablature),
     * `slash` (slash notation) or `numbered` (numbered notation).
     * @remarks
     * A staff shown as standard notation and tablature renders every bar twice: both bar bounds reference the
     * same {@link bar} and differ in their staff kind.
     *
     * The staff kind defines the number of staff lines: `Staff.standardNotationLineCount` for `score`,
     * the number of strings (`Staff.tuning`) for `tab`, one line for `slash` and none for `numbered`.
     *
     * Empty for bounds loaded through `BoundsLookup.fromJson` from JSON written by an older version.
     * @since 1.10.0
     */
    public staffId: string = '';

    /**
     * Gets or sets the absolute y position of the top staff line (the middle of its stroke).
     * @remarks
     * Slash notation has a single line, in the middle of the staff body. Numbered notation draws no lines:
     * this is the vertical middle of the first row, rows of further voices are placed below.
     * @since 1.10.0
     */
    public firstLineY: number = 0;

    /**
     * Gets or sets the distance between two neighbouring staff lines. On standard notation a step (a line
     * or a space) is half of it.
     * @since 1.10.0
     */
    public lineSpacing: number = 0;

    /**
     * Gets or sets the bar related to this boundaries.
     */
    public bar!: Bar;

    /**
     * Gets or sets a list of the beats contained in this lookup.
     */
    public beats: BeatBounds[] = [];

    /**
     * Gets the absolute y position of a staff line (the middle of its stroke).
     * @param line The index of the line, 0 being the top line. Fractional values address the spaces between
     * the lines, values outside of the staff the positions of ledger lines.
     * @returns The y position of the line.
     * @since 1.10.0
     */
    public getLineY(line: number): number {
        return this.firstLineY + line * this.lineSpacing;
    }

    /**
     * Adds a new beat to this lookup.
     * @param bounds The beat bounds to add.
     */
    public addBeat(bounds: BeatBounds): void {
        bounds.barBounds = this;
        this.beats.push(bounds);
        this.masterBarBounds.addBeat(bounds);
    }

    /**
     * Tries to find the beat at the given X-position.
     * @param x The X-position of the beat to find.
     * @returns The beat at the given X-position or null if none was found.
     */
    public findBeatAtPos(x: number): BeatBounds | null {
        let beat: BeatBounds | null = null;
        for (const t of this.beats) {
            if (!beat || t.realBounds.x < x) {
                beat = t;
            } else if (t.realBounds.x > x) {
                break;
            }
        }
        return beat;
    }

    /**
     * Finishes the lookup object and optimizes itself for fast access.
     */
    public finish(scale: number = 1): void {
        this.realBounds.scaleWith(scale);
        this.visualBounds.scaleWith(scale);
        this.firstLineY *= scale;
        this.lineSpacing *= scale;

        this.sortBeats();
        for (const b of this.beats) {
            b.finish(scale);
        }
    }

    /**
     * Orders the beats by their x-position, keeping the order of beats at the same position.
     * @internal
     */
    public sortBeats(): void {
        const beats = this.beats;
        for (let i = 1; i < beats.length; i++) {
            if (beats[i].realBounds.x < beats[i - 1].realBounds.x) {
                beats.sort((a, b) => a.realBounds.x - b.realBounds.x);
                return;
            }
        }
    }
}

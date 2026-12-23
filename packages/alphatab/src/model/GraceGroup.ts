import type { Beat } from '@coderline/alphatab/model/Beat';

/**
 * Represents a group of grace beats that belong together
 * @public
 */
export class GraceGroup {
    /**
     * All beats within this group.
     */
    public beats: Beat[] = [];

    /**
     * Gets the id of this grace group.
     * @deprecated Use the first of the {@link beats} to identify the group. Ids can repeat after another file is loaded.
     */
    public id: string = 'empty';

    /**
     * true if the grace beat are followed by a normal beat within the same
     * bar.
     */
    public isComplete: boolean = false;

    /**
     * Adds a new beat to this group
     * @param beat The beat to add
     */
    public addBeat(beat: Beat) {
        beat.graceIndex = this.beats.length;
        beat.graceGroup = this;
        this.beats.push(beat);
    }

    public finish() {
        if (this.beats.length > 0) {
            this.id = `${this.beats[0].voice.bar.id}_${this.beats[0].voice.index}_${this.beats[0].absoluteDisplayStart}`;
        }
    }
}

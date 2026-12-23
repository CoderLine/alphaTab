import type { Beat } from '@coderline/alphatab/model/Beat';
import { GraceType } from '@coderline/alphatab/model/GraceType';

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

    /**
     * Adds a new beat behind the given beat of this group.
     * @internal
     */
    public insertBeat(after: Beat, beat: Beat) {
        this.beats.splice(after.graceIndex + 1, 0, beat);
        beat.graceGroup = this;
        for (let i = 0; i < this.beats.length; i++) {
            this.beats[i].graceIndex = i;
        }
    }

    /**
     * The number of grace beats with an own time, {@link GraceType.BendGrace} beats are played in the time of others.
     * @internal
     */
    public get timedBeatCount(): number {
        let count = 0;
        for (const beat of this.beats) {
            if (beat.graceType !== GraceType.BendGrace) {
                count++;
            }
        }
        return count;
    }

    /**
     * The number of before-beat grace beats at the start of the group which are followed by on-beat ones. They end the
     * previous beat, while the rest of the group belongs to the following beat.
     * @internal
     */
    public get endingBeatCount(): number {
        let count = 0;
        while (count < this.beats.length && this.beats[count].playedGraceType === GraceType.BeforeBeat) {
            count++;
        }
        return count < this.beats.length && this.beats[count].playedGraceType === GraceType.OnBeat ? count : 0;
    }

    public finish() {
        if (this.beats.length > 0) {
            this.id = `${this.beats[0].voice.bar.id}_${this.beats[0].voice.index}_${this.beats[0].absoluteDisplayStart}`;
        }
    }
}

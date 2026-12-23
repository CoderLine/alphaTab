import type { PlaybackInformation } from '@coderline/alphatab/model/PlaybackInformation';

/**
 * This public enumeration lists all types of automations.
 * @public
 */
export enum AutomationType {
    /**
     * Tempo change.
     */
    Tempo = 0,
    /**
     * Colume change.
     */
    Volume = 1,
    /**
     * Instrument change: the value is the MIDI program the track plays from this position on.
     * @remarks
     * The program the track starts with is {@link PlaybackInformation.program}, not an automation. An instrument
     * automation acts on the whole track, no matter on which staff or voice its beat is, and may restate the
     * program already playing.
     */
    Instrument = 2,
    /**
     * Balance change.
     */
    Balance = 3,
    /**
     * A sync point for synchronizing the internal time axis with an external audio track.
     */
    SyncPoint = 4,
    /**
     * MIDI bank change: the value is the bank the track plays from this position on.
     * @remarks
     * The bank the track starts with is {@link PlaybackInformation.bank}, not an automation. Like an
     * instrument automation, a bank automation acts on the whole track and may restate the bank already playing.
     */
    Bank = 5
}

/**
 * A simple flat sync point for easy persistence separate to the main data model.
 * @record
 * @public
 */
export interface FlatSyncPoint {
    /**
     * Indicates index of the masterbar for which this sync point is valid.
     */
    barIndex: number;
    /**
     * Indicates relative position (0-1) of the sync point in within the masterbar.
     */
    barPosition: number;
    /**
     * Indicates for which repeat occurence this sync point is valid (e.g. 0 on the first time played, 1 on the second time played)
     */
    barOccurence: number;
    /**
     * The audio offset marking the position within the audio track in milliseconds.
     * This information is used to regularly sync (or on seeking) to match a given external audio time axis with the internal time axis.
     */
    millisecondOffset: number;
}

/**
 * Represents the data of a sync point for synchronizing the internal time axis with
 * an external audio file.
 * @cloneable
 * @json
 * @json_strict
 * @public
 */
export class SyncPointData {
    /**
     * Indicates for which repeat occurence this sync point is valid (e.g. 0 on the first time played, 1 on the second time played)
     */
    public barOccurence: number = 0;
    /**
     * The audio offset marking the position within the audio track in milliseconds.
     * This information is used to regularly sync (or on seeking) to match a given external audio time axis with the internal time axis.
     */
    public millisecondOffset: number = 0;
}

/**
 * Automations are used to change the behaviour of a song.
 * @cloneable
 * @json
 * @json_strict
 * @public
 */
export class Automation {
    /**
     * Gets or sets whether the value glides from this automation to the next one of the same type. Otherwise it stays
     * the same until then. Playback applies all changes as steps.
     */
    public isLinear: boolean = false;

    /**
     * Gets or sets the type of the automation.
     */
    public type: AutomationType = AutomationType.Tempo;

    /**
     * Gets or sets the target value of the automation.
     */
    public value: number = 0;

    /**
     * The sync point data in case of {@link AutomationType.SyncPoint}
     */
    public syncPointValue: SyncPointData | undefined;

    /**
     * Gets or sets the relative position of of the automation.
     * @remarks
     * The position is relative to the full duration of the bar's time signature (0 = bar start, 1 = bar end).
     * This also applies to pick-up bars (`MasterBar.isAnacrusis`) which are shorter than their time signature:
     * an automation on the 3rd eighth note of a 3/8 pick-up in 2/4 has the position 0.5 (as written by Guitar Pro).
     */
    public ratioPosition: number = 0;

    /**
     * Gets or sets the additional text of the automation.
     */
    public text: string = '';

    /**
     * Whether this automation should be visible. (not all automation types are shown, 
     * e.g. tempo changes shown in the score while volume changes are not).
     */
    public isVisible: boolean = true;

    public static buildTempoAutomation(
        isLinear: boolean,
        ratioPosition: number,
        value: number,
        reference: number,
        isVisible: boolean = true
    ): Automation {
        if (reference < 1 || reference > 5) {
            reference = 2;
        }
        const references: Float32Array = new Float32Array([1, 0.5, 1.0, 1.5, 2.0, 3.0]);
        const automation: Automation = new Automation();
        automation.type = AutomationType.Tempo;
        automation.isLinear = isLinear;
        automation.ratioPosition = ratioPosition;
        automation.value = value * references[reference];
        automation.isVisible = isVisible;
        return automation;
    }

    public static buildInstrumentAutomation(isLinear: boolean, ratioPosition: number, value: number): Automation {
        const automation: Automation = new Automation();
        automation.type = AutomationType.Instrument;
        automation.isLinear = isLinear;
        automation.ratioPosition = ratioPosition;
        automation.value = value;
        return automation;
    }
}

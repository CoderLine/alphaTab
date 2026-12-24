import type { AutomationType } from '@coderline/alphatab/model/Automation';

/**
 * This public class stores the midi specific information of a track needed
 * for playback.
 * @json
 * @json_strict
 * @public
 */
export class PlaybackInformation {
    /**
     * Gets or sets the volume (0-16)
     * @remarks
     * Files of Guitar Pro 6 and newer can have fractions.
     */
    public volume: number = 15;

    /**
     * Gets or sets the balance (0-16; 8=center)
     * @remarks
     * Files of Guitar Pro 6 and newer can have fractions.
     */
    public balance: number = 8;

    /**
     * Gets or sets the midi port to use.
     */
    public port: number = 1;

    /**
     * The MIDI program the track starts with.
     * @remarks
     * Instrument automations on the beats of any staff and voice of the track change the program from their
     * position on ({@link AutomationType.Instrument}). The starting program is sent at the start of playback and
     * again whenever playback passes the start of the first bar, e.g. on a repeat or a da capo jump back to it. After a
     * jump to any other bar, the program playing before the jump goes on until the next change.
     *
     * On percussion tracks the program selects the drum kit (General MIDI 2 / GS kit numbers, 0 = standard kit).
     */
    public program: number = 0;

    /**
     * The MIDI bank the track starts with.
     * @remarks
     * Bank automations ({@link AutomationType.Bank}) change it the same way as instrument automations change
     * {@link program}.
     */
    public bank: number = 0;

    /**
     * Gets or sets the primary channel for all normal midi events.
     */
    public primaryChannel: number = 0;

    /**
     * Gets or sets the secondary channel for special midi events.
     */
    public secondaryChannel: number = 0;

    /**
     * Gets or sets whether the track is muted in the mixer of the file.
     * @remarks
     * alphaTab reads and writes this state but does not apply it to the playback. Apply it with
     * {@link AlphaTabApiBase.changeTrackMute}.
     */
    public isMute: boolean = false;

    /**
     * Gets or sets whether the track is set to play alone in the mixer of the file.
     * @remarks
     * alphaTab reads and writes this state but does not apply it to the playback. Apply it with
     * {@link AlphaTabApiBase.changeTrackSolo}.
     */
    public isSolo: boolean = false;
}

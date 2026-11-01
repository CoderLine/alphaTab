/**
 * Numeric event-type codes of the `SynthPlayer.setMidiEventsFilter` mask,
 * which selects the played events the synthesis worker reports. Each code
 * corresponds one-to-one to a `type` tag on the `MidiEvent` discriminated union.
 *
 * The codes form a small, dense numeric space so filter masks can be stored
 * as a compact `Int32Array` (index = code, value = 0/1), cheap to send to the
 * worker and tested with a single indexed load per dispatched event.
 *
 * @public
 */
export enum MidiEventTypeCode {
    NoteOn = 0,
    NoteOff = 1,
    ControlChange = 2,
    ProgramChange = 3,
    PitchBend = 4,
    ChannelPressure = 5,
    TempoChange = 6,
    TimeSignatureChange = 7,
    MetronomeClick = 8,
    GmReset = 9,
    GsReset = 10,
    PercussionMode = 11,
    MasterVolume = 12,
    MasterTuning = 13,
    MasterKeyShift = 14,
    ReverbType = 15,
    ChorusType = 16,
    NoteBend = 17,
    UserEvent = 18
}

/**
 * Static helpers for constructing filter masks and mapping tags / alphaTab
 * legacy type values to {@link MidiEventTypeCode}. Separate class to keep
 * the enum free of members in transpiled output.
 *
 * @public
 */
export class MidiEventTypeCodes {
    /**
     * Number of distinct event-type codes. Use as the length when
     * allocating a filter mask.
     */
    public static readonly Count: number = 19;

    /**
     * Maps a `MidiEvent.type` string tag to its numeric code. Returns `-1`
     * for unknown tags.
     */
    public static fromTag(tag: string): number {
        switch (tag) {
            case 'noteOn':
                return MidiEventTypeCode.NoteOn;
            case 'noteOff':
                return MidiEventTypeCode.NoteOff;
            case 'controlChange':
                return MidiEventTypeCode.ControlChange;
            case 'programChange':
                return MidiEventTypeCode.ProgramChange;
            case 'pitchBend':
                return MidiEventTypeCode.PitchBend;
            case 'channelPressure':
                return MidiEventTypeCode.ChannelPressure;
            case 'tempoChange':
                return MidiEventTypeCode.TempoChange;
            case 'timeSignatureChange':
                return MidiEventTypeCode.TimeSignatureChange;
            case 'metronomeClick':
                return MidiEventTypeCode.MetronomeClick;
            case 'gmReset':
                return MidiEventTypeCode.GmReset;
            case 'gsReset':
                return MidiEventTypeCode.GsReset;
            case 'percussionMode':
                return MidiEventTypeCode.PercussionMode;
            case 'masterVolume':
                return MidiEventTypeCode.MasterVolume;
            case 'masterTuning':
                return MidiEventTypeCode.MasterTuning;
            case 'masterKeyShift':
                return MidiEventTypeCode.MasterKeyShift;
            case 'reverbType':
                return MidiEventTypeCode.ReverbType;
            case 'chorusType':
                return MidiEventTypeCode.ChorusType;
            case 'noteBend':
                return MidiEventTypeCode.NoteBend;
            case 'userEvent':
                return MidiEventTypeCode.UserEvent;
            default:
                return -1;
        }
    }

    /**
     * One-way mapping from alphaTab's legacy `MidiEventType` enum values
     * (see `alphatab/src/midi/MidiEvent.ts`) to alphasynth2's native codes.
     * Eases migration: consumers porting from alphaTab can pass their
     * existing event-type values through this helper without re-learning
     * alphasynth2's enum.
     *
     * `AlphaTabRest` maps to {@link MidiEventTypeCode.UserEvent}. Unknown /
     * exotic alphaTab-only types (e.g. `EndOfTrack`) return `-1` and are silently dropped
     * by {@link MidiEventTypeCodes.buildFilterFromAlphaTabTypes}.
     */
    public static fromAlphaTabType(alphaTabType: number): number {
        switch (alphaTabType) {
            case 0x80:
                return MidiEventTypeCode.NoteOn;
            case 0x90:
                return MidiEventTypeCode.NoteOff;
            case 0xb0:
                return MidiEventTypeCode.ControlChange;
            case 0xc0:
                return MidiEventTypeCode.ProgramChange;
            case 0xe0:
                return MidiEventTypeCode.PitchBend;
            case 0x51:
                return MidiEventTypeCode.TempoChange;
            case 0x58:
                return MidiEventTypeCode.TimeSignatureChange;
            case 0xf2:
                return MidiEventTypeCode.MetronomeClick;
            case 0x60:
                return MidiEventTypeCode.NoteBend;
            case 0xf1:
                // AlphaTabRest: carried as a user event by the adapter.
                return MidiEventTypeCode.UserEvent;
            default:
                return -1;
        }
    }

    /**
     * Builds a filter mask from a list of native {@link MidiEventTypeCode}
     * values. Out-of-range codes (negative or >= Count) are dropped.
     */
    public static buildFilter(codes: Int32Array): Int32Array {
        const mask: Int32Array = new Int32Array(MidiEventTypeCodes.Count);
        for (let i: number = 0; i < codes.length; i++) {
            const c: number = codes[i];
            if (c >= 0 && c < MidiEventTypeCodes.Count) {
                mask[c] = 1;
            }
        }
        return mask;
    }

    /**
     * Builds a filter mask from alphaTab legacy `MidiEventType` values.
     * Values that don't correspond to an alphasynth2 code are silently
     * dropped (see {@link MidiEventTypeCodes.fromAlphaTabType}).
     */
    public static buildFilterFromAlphaTabTypes(alphaTabCodes: Int32Array): Int32Array {
        const mask: Int32Array = new Int32Array(MidiEventTypeCodes.Count);
        for (let i: number = 0; i < alphaTabCodes.length; i++) {
            const c: number = MidiEventTypeCodes.fromAlphaTabType(alphaTabCodes[i]);
            if (c >= 0 && c < MidiEventTypeCodes.Count) {
                mask[c] = 1;
            }
        }
        return mask;
    }
}

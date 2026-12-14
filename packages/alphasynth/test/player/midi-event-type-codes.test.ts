import { MidiEventTypeCode, MidiEventTypeCodes } from '@coderline/alphasynth/player/MidiEventTypeCode';
import { describe, expect, it } from 'vitest';

describe('MidiEventTypeCodes — static helpers', () => {
    it('maps every MidiEvent tag to a distinct numeric code', () => {
        const tags: Array<string> = [
            'noteOn',
            'noteOff',
            'controlChange',
            'programChange',
            'pitchBend',
            'channelPressure',
            'tempoChange',
            'timeSignatureChange',
            'metronomeClick',
            'gmReset',
            'gsReset',
            'percussionMode',
            'masterVolume',
            'masterTuning',
            'masterKeyShift',
            'reverbType',
            'chorusType',
            'noteBend',
            'userEvent'
        ];
        const seen = new Set<number>();
        for (const t of tags) {
            const c = MidiEventTypeCodes.fromTag(t);
            expect(c).toBeGreaterThanOrEqual(0);
            expect(c).toBeLessThan(MidiEventTypeCodes.Count);
            seen.add(c);
        }
        expect(seen.size).toBe(tags.length);
        expect(MidiEventTypeCodes.fromTag('unknownTag')).toBe(-1);
    });

    it('fromAlphaTabType maps every supported alphaTab enum value', () => {
        // Independent reference of alphaTab's MidiEventType values
        // (from alphatab/src/midi/MidiEvent.ts). Re-typed here rather than
        // read from the code under test.
        expect(MidiEventTypeCodes.fromAlphaTabType(0x80)).toBe(MidiEventTypeCode.NoteOn);
        expect(MidiEventTypeCodes.fromAlphaTabType(0x90)).toBe(MidiEventTypeCode.NoteOff);
        expect(MidiEventTypeCodes.fromAlphaTabType(0xb0)).toBe(MidiEventTypeCode.ControlChange);
        expect(MidiEventTypeCodes.fromAlphaTabType(0xc0)).toBe(MidiEventTypeCode.ProgramChange);
        expect(MidiEventTypeCodes.fromAlphaTabType(0xe0)).toBe(MidiEventTypeCode.PitchBend);
        expect(MidiEventTypeCodes.fromAlphaTabType(0x51)).toBe(MidiEventTypeCode.TempoChange);
        expect(MidiEventTypeCodes.fromAlphaTabType(0x58)).toBe(MidiEventTypeCode.TimeSignatureChange);
        expect(MidiEventTypeCodes.fromAlphaTabType(0xf2)).toBe(MidiEventTypeCode.MetronomeClick);
    });

    it('fromAlphaTabType maps AlphaTabRest (0xf1) to UserEvent', () => {
        expect(MidiEventTypeCodes.fromAlphaTabType(0xf1)).toBe(MidiEventTypeCode.UserEvent);
    });

    it('fromAlphaTabType maps PerNotePitchBend (0x60) to NoteBend', () => {
        expect(MidiEventTypeCodes.fromAlphaTabType(0x60)).toBe(MidiEventTypeCode.NoteBend);
    });

    it('fromAlphaTabType returns -1 for alphaTab-only / unsupported values', () => {
        expect(MidiEventTypeCodes.fromAlphaTabType(0x2f)).toBe(-1); // EndOfTrack
        expect(MidiEventTypeCodes.fromAlphaTabType(0xff)).toBe(-1); // Meta (deprecated)
        expect(MidiEventTypeCodes.fromAlphaTabType(0x00)).toBe(-1);
    });

    it('buildFilter sets only the indicated codes', () => {
        const codes = new Int32Array([MidiEventTypeCode.NoteOn, MidiEventTypeCode.NoteOff]);
        const mask = MidiEventTypeCodes.buildFilter(codes);
        expect(mask.length).toBe(MidiEventTypeCodes.Count);
        expect(mask[MidiEventTypeCode.NoteOn]).toBe(1);
        expect(mask[MidiEventTypeCode.NoteOff]).toBe(1);
        expect(mask[MidiEventTypeCode.ControlChange]).toBe(0);
        expect(mask[MidiEventTypeCode.PitchBend]).toBe(0);
    });

    it('buildFilter drops out-of-range codes', () => {
        const codes = new Int32Array([-1, 999, MidiEventTypeCode.NoteOn]);
        const mask = MidiEventTypeCodes.buildFilter(codes);
        expect(mask[MidiEventTypeCode.NoteOn]).toBe(1);
        let others = 0;
        for (let i = 0; i < mask.length; i++) {
            if (i !== MidiEventTypeCode.NoteOn) {
                others += mask[i];
            }
        }
        expect(others).toBe(0);
    });

    it('buildFilterFromAlphaTabTypes drops unknowns but keeps mapped codes', () => {
        const atCodes = new Int32Array([0x80, 0x90, 0x61, 0x2f]); // NoteOn, NoteOff, unknown, unknown
        const mask = MidiEventTypeCodes.buildFilterFromAlphaTabTypes(atCodes);
        expect(mask[MidiEventTypeCode.NoteOn]).toBe(1);
        expect(mask[MidiEventTypeCode.NoteOff]).toBe(1);
        let others = 0;
        for (let i = 0; i < mask.length; i++) {
            if (i !== MidiEventTypeCode.NoteOn && i !== MidiEventTypeCode.NoteOff) {
                others += mask[i];
            }
        }
        expect(others).toBe(0);
    });
});

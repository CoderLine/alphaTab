import { describe, expect, it } from 'vitest';
import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { ModelUtils } from '@coderline/alphatab/model/ModelUtils';
import { NoteAccidentalMode } from '@coderline/alphatab/model/NoteAccidentalMode';
describe('ModelUtilsTests', () => {
    function trimTest(tex: string, expectedBars: number) {
        const score = ScoreLoader.loadAlphaTex(tex);
        expect(score.masterBars.length).toBe(expectedBars);
    }

    it('trimEmptyBarsAtEndFullyEmpty', () => {
        trimTest('. | | | | | ', 1);
    });

    it('trimEmptyBarsAtEndSomeSet', () => {
        trimTest('C4 | C4 | C4 | | | ', 3);
    });

    it('trimEmptyBarsAtEndMultiTrackMixed', () => {
        trimTest(
            `
            \\track "T1"
            C4 | C4 | C4 | C4 | | | |
            \\track "T2"
            C4 | C4 | C4 | C4 | C4 | | |
        `,
            5
        );
    });

    it('trimEmptyBarsAtEndNonContentChange', () => {
        trimTest(
            `
            C4 | C4 | \\tempo 80 | \\ts 3 4 | | | |
        `,
            4
        );
    });

    it('trimEmptyBarsAtEndWrittenEmptyBeats', () => {
        trimTest('C4 | () | () | | |', 3);
        trimTest('\\track C4 | | | \\track C4 | () | |', 2);
    });

    it('trimEmptyBarsAtEndUnlinksBeats', () => {
        for (const tex of ['3.3.4 3.3.4 3.3.4 3.3.4 | |', '7.3.2.', '\\voice 3.3.1 | | \\voice 3.3.1 | |']) {
            const score = ScoreLoader.loadAlphaTex(tex);
            expect(score.masterBars.length).toBe(1);
            for (const voice of score.tracks[0].staves[0].bars[0].voices) {
                expect(voice.beats[voice.beats.length - 1].nextBeat).toBe(null);
            }
        }
    });

    describe('parsePitch', () => {
        function test(s:string, toneValue:number, accidental:NoteAccidentalMode, octave:number) {
            const result = ModelUtils.parsePitch(s);
            expect(result).toBeTruthy();
            expect(result!.noteTone).toBe(toneValue);
            expect(result!.accidentalMode).toBe(accidental);
            expect(result!.noteOctave).toBe(octave);
        }

        function testSpelling(s: string, step: number, alter: number, octave: number, value: number) {
            const result = ModelUtils.parsePitch(s);
            expect(result).toBeTruthy();
            expect(result!.pitch.step).toBe(step);
            expect(result!.pitch.alter).toBe(alter);
            expect(result!.pitch.octave).toBe(octave);
            expect(result!.pitch.value).toBe(value);
        }

        it('octave-c', () => test('C4', 0, NoteAccidentalMode.Default, 5))
        it('octave-d', () => test('D4', 2, NoteAccidentalMode.Default, 5))
        it('octave-e', () => test('E4', 4, NoteAccidentalMode.Default, 5))
        it('octave-f', () => test('F4', 5, NoteAccidentalMode.Default, 5))
        it('octave-g', () => test('G4', 7, NoteAccidentalMode.Default, 5))
        it('octave-a', () => test('A4', 9, NoteAccidentalMode.Default, 5))
        it('octave-b', () => test('B4', 11, NoteAccidentalMode.Default, 5))

        it('c-forceNone-long', () => test('CforceNone4', 0, NoteAccidentalMode.ForceNone, 5))
        it('c-forceNatural-long', () => test('CforceNatural4', 0, NoteAccidentalMode.ForceNatural, 5))
        it('c-forceSharp-long', () => test('CforceSharp4', 1, NoteAccidentalMode.ForceSharp, 5))
        it('c-forceDoubleSharp-long', () => test('CforceDoubleSharp4', 2, NoteAccidentalMode.ForceDoubleSharp, 5))
        it('c-forceFlat-long', () => test('CforceFlat4', 11, NoteAccidentalMode.ForceFlat, 4))
        it('c-forceDoubleFlat-long', () => test('CforceDoubleFlat4', 10, NoteAccidentalMode.ForceDoubleFlat, 4))

        it('d-forceNone-long', () => test('DforceNone4', 2, NoteAccidentalMode.ForceNone, 5))
        it('d-forceNatural-long', () => test('DforceNatural4', 2, NoteAccidentalMode.ForceNatural, 5))
        it('d-forceSharp-long', () => test('DforceSharp4', 3, NoteAccidentalMode.ForceSharp, 5))
        it('d-forceDoubleSharp-long', () => test('DforceDoubleSharp4', 4, NoteAccidentalMode.ForceDoubleSharp, 5))
        it('d-forceFlat-long', () => test('DforceFlat4', 1, NoteAccidentalMode.ForceFlat, 5))
        it('d-forceDoubleFlat-long', () => test('DforceDoubleFlat4', 0, NoteAccidentalMode.ForceDoubleFlat, 5))


        it('c-forceNone-short', () => test('C-4', 0, NoteAccidentalMode.ForceNone, 5))
        it('c-forceNatural-short', () => test('Cn4', 0, NoteAccidentalMode.ForceNatural, 5))
        it('c-forceSharp-short', () => test('C#4', 1, NoteAccidentalMode.ForceSharp, 5))
        it('c-forceDoubleSharp-short1', () => test('C##4', 2, NoteAccidentalMode.ForceDoubleSharp, 5))
        it('c-forceDoubleSharp-short2', () => test('Cx4', 2, NoteAccidentalMode.ForceDoubleSharp, 5))
        it('c-forceFlat-short', () => test('Cb4', 11, NoteAccidentalMode.ForceFlat, 4))
        it('c-forceDoubleFlat-short', () => test('Cbb4', 10, NoteAccidentalMode.ForceDoubleFlat, 4))

        it('b-forceSharp-short', () => test('B#3', 12, NoteAccidentalMode.ForceSharp, 4))
        it('b-forceDoubleSharp-short', () => test('B##3', 13, NoteAccidentalMode.ForceDoubleSharp, 4))

        it('spelling-natural', () => testSpelling('E4', 2, 0, 4, 64))
        it('spelling-sharp', () => testSpelling('F#3', 3, 1, 3, 54))
        it('spelling-flat', () => testSpelling('Gb3', 4, -1, 3, 54))
        it('spelling-lowercase', () => testSpelling('gb3', 4, -1, 3, 54))
        it('spelling-flat-below-c', () => testSpelling('Cb4', 0, -1, 4, 59))
        it('spelling-sharp-above-b', () => testSpelling('B#3', 6, 1, 3, 60))
        it('spelling-double-flat', () => testSpelling('Bbb2', 6, -2, 2, 45))
        it('spelling-natural-sign', () => testSpelling('Cn4', 0, 0, 4, 60))
        it('spelling-octave-after-accidental-digit', () => testSpelling('C4#', 0, 1, 4, 61))

        it('invalid-accidental-only', () => expect(ModelUtils.parsePitch('#4')).toBeNull())
        it('invalid-no-octave', () => expect(ModelUtils.parsePitch('C')).toBeNull())
        it('invalid-octave-first', () => expect(ModelUtils.parsePitch('4C')).toBeNull())
        it('invalid-letter', () => expect(ModelUtils.parsePitch('H4')).toBeNull())
        it('invalid-accidental', () => expect(ModelUtils.parsePitch('Cq4')).toBeNull())
    });
});

import { AutomationType } from '@coderline/alphatab/model/Automation';
import { BrushType } from '@coderline/alphatab/model/BrushType';
import { DynamicValue } from '@coderline/alphatab/model/DynamicValue';
import { HarmonicType } from '@coderline/alphatab/model/HarmonicType';
import type { Score } from '@coderline/alphatab/model/Score';
import { SlideOutType } from '@coderline/alphatab/model/SlideOutType';
import { VibratoType } from '@coderline/alphatab/model/VibratoType';
import { GpImporterTestHelper } from 'test/importer/GpImporterTestHelper';
import { describe, expect, it } from 'vitest';
describe('Gp3ImporterTest', () => {
    it('score-info', async () => {
        const reader = await GpImporterTestHelper.prepareImporterWithFile('guitarpro3/score-info.gp3');
        const score: Score = reader.readScore();
        expect(score.title).toBe('Title');
        expect(score.subTitle).toBe('Subtitle');
        expect(score.artist).toBe('Artist');
        expect(score.album).toBe('Album');
        expect(score.words).toBe('Music'); // no words in gp4

        expect(score.music).toBe('Music');
        expect(score.copyright).toBe('Copyright');
        expect(score.tab).toBe('Tab');
        expect(score.instructions).toBe('Instructions');
        expect(score.notices).toBe('Notice1\r\nNotice2');
        expect(score.masterBars.length).toBe(5);
        expect(score.tracks.length).toBe(1);
        expect(score.tracks[0].name).toBe('Track 1');
    });

    it('notes', async () => {
        const reader = await GpImporterTestHelper.prepareImporterWithFile('guitarpro3/notes.gp3');
        const score: Score = reader.readScore();
        GpImporterTestHelper.checkNotes(score);
    });

    it('time-signatures', async () => {
        const reader = await GpImporterTestHelper.prepareImporterWithFile('guitarpro3/time-signatures.gp3');
        const score: Score = reader.readScore();
        GpImporterTestHelper.checkTimeSignatures(score);
    });

    it('dead', async () => {
        const reader = await GpImporterTestHelper.prepareImporterWithFile('guitarpro3/dead.gp3');
        const score: Score = reader.readScore();
        GpImporterTestHelper.checkDead(score);
    });

    it('accentuations', async () => {
        const reader = await GpImporterTestHelper.prepareImporterWithFile('guitarpro3/accentuations.gp3');
        const score: Score = reader.readScore();
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[0].notes[0].isGhost).toBe(true);
        // it seems accentuation is handled as Forte Fortissimo
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[1].notes[0].dynamics).toBe(DynamicValue.FFF);
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[3].notes[0].isLetRing).toBe(true);
    });

    it('harmonics', async () => {
        const reader = await GpImporterTestHelper.prepareImporterWithFile('guitarpro3/harmonics.gp3');
        const score: Score = reader.readScore();
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[0].notes[0].harmonicType).toBe(
            HarmonicType.Natural
        );
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[1].notes[0].harmonicType).toBe(
            HarmonicType.Artificial
        );
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[2].notes[0].harmonicType).toBe(
            HarmonicType.Artificial
        );
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[3].notes[0].harmonicType).toBe(
            HarmonicType.Artificial
        );
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[4].notes[0].harmonicType).toBe(
            HarmonicType.Artificial
        );
    });

    it('hammer', async () => {
        const reader = await GpImporterTestHelper.prepareImporterWithFile('guitarpro3/hammer.gp3');
        const score: Score = reader.readScore();
        GpImporterTestHelper.checkHammer(score);
    });

    it('bends', async () => {
        const reader = await GpImporterTestHelper.prepareImporterWithFile('guitarpro3/bends.gp3');
        const score: Score = reader.readScore();
        GpImporterTestHelper.checkBend(score);
    });

    it('slides', async () => {
        const reader = await GpImporterTestHelper.prepareImporterWithFile('guitarpro3/slides.gp3');
        const score: Score = reader.readScore();
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[0].getNoteOnString(5)!.slideOutType).toBe(
            SlideOutType.Shift
        );
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[2].getNoteOnString(2)!.slideOutType).toBe(
            SlideOutType.Shift
        );
    });

    it('vibrato', async () => {
        const reader = await GpImporterTestHelper.prepareImporterWithFile('guitarpro3/vibrato.gp3');
        const score: Score = reader.readScore();
        const beats = score.tracks[0].staves[0].bars[0].voices[0].beats;
        expect(beats.map(b => b.notes[0].vibrato)).toEqual([
            VibratoType.Slight,
            VibratoType.Slight,
            VibratoType.Slight,
            VibratoType.Slight
        ]);
        expect(beats.every(b => b.vibrato === VibratoType.None)).toBe(true);
    });

    it('other-effects', async () => {
        const reader = await GpImporterTestHelper.prepareImporterWithFile('guitarpro3/other-effects.gp3');
        const score: Score = reader.readScore();
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[2].tap).toBe(true);
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[3].slap).toBe(true);
        expect(score.tracks[0].staves[0].bars[1].voices[0].beats[0].pop).toBe(true);
        expect(score.tracks[0].staves[0].bars[1].voices[0].beats[1].fadeIn).toBe(true);
        expect(score.tracks[0].staves[0].bars[3].voices[0].beats[0].hasChord).toBe(true);
        expect(score.tracks[0].staves[0].bars[3].voices[0].beats[0].chord!.name).toBe('C');
        expect(score.tracks[0].staves[0].bars[3].voices[0].beats[1].text).toBe('Text');
        expect(score.tracks[0].staves[0].bars[4].masterBar.tempoAutomations.length).toBe(1);
        expect(
            score.tracks[0].staves[0].bars[4].masterBar.tempoAutomations[0]!.value
        ).toBe(120);
        expect(score.tracks[0].staves[0].bars[4].voices[0].beats[0].getAutomation(AutomationType.Instrument)).toBeTruthy();
        expect(
            score.tracks[0].staves[0].bars[4].voices[0].beats[0].getAutomation(AutomationType.Instrument)!.value
        ).toBe(25);
    });

    it('strokes', async () => {
        const reader = await GpImporterTestHelper.prepareImporterWithFile('guitarpro3/strokes.gp3');
        const score: Score = reader.readScore();
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[0].brushType).toBe(BrushType.BrushDown);
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[1].brushType).toBe(BrushType.BrushUp);
    });

    it('tuplets', async () => {
        const reader = await GpImporterTestHelper.prepareImporterWithFile('guitarpro3/tuplets.gp3');
        const score: Score = reader.readScore();
        GpImporterTestHelper.checkTuplets(score);
    });

    it('ranges', async () => {
        const reader = await GpImporterTestHelper.prepareImporterWithFile('guitarpro3/ranges.gp3');
        const score: Score = reader.readScore();
        expect(score.tracks[0].staves[0].bars[1].voices[0].beats[1].notes[0].isLetRing).toBe(true);
        expect(score.tracks[0].staves[0].bars[1].voices[0].beats[2].notes[0].isLetRing).toBe(true);
        expect(score.tracks[0].staves[0].bars[1].voices[0].beats[3].notes[0].isLetRing).toBe(true);
        expect(score.tracks[0].staves[0].bars[2].voices[0].beats[0].notes[0].isLetRing).toBe(true);
    });

    it('effects', async () => {
        const reader = await GpImporterTestHelper.prepareImporterWithFile('guitarpro3/effects.gp3');
        const score: Score = reader.readScore();
        GpImporterTestHelper.checkEffects(score);
        // finger vibrato on beat 1 and 2, tremolo bar vibrato on beat 3 and 4
        const beats = score.tracks[0].staves[0].bars[15].voices[0].beats;
        expect(beats.map(b => b.notes[0].vibrato)).toEqual([
            VibratoType.Slight,
            VibratoType.Slight,
            VibratoType.None,
            VibratoType.None
        ]);
        expect(beats.map(b => b.vibrato)).toEqual([
            VibratoType.None,
            VibratoType.None,
            VibratoType.Wide,
            VibratoType.Wide
        ]);
    });

    it('strings', async () => {
        const reader = await GpImporterTestHelper.prepareImporterWithFile('guitarpro3/strings.gp3');
        const score: Score = reader.readScore();
        GpImporterTestHelper.checkStrings(score);
    });

    it('beat-harmonics', async () => {
        const reader = await GpImporterTestHelper.prepareImporterWithFile('guitarpro3/beat-harmonics.gp3');
        const score = reader.readScore();
        const b0 = score.tracks[0].staves[0].bars[0].voices[0].beats[0];
        const b1 = score.tracks[0].staves[0].bars[0].voices[0].beats[1];
        expect(b0.notes[0].harmonicType).toBe(HarmonicType.Natural);
        expect(b0.notes[0].harmonicValue).toBe(12);
        expect(b0.notes[1].harmonicType).toBe(HarmonicType.Natural);
        expect(b0.notes[1].harmonicValue).toBe(12);
        expect(b1.notes[0].harmonicType).toBe(HarmonicType.Artificial);
        expect(b1.notes[0].harmonicValue).toBe(12);
        expect(b1.notes[1].harmonicType).toBe(HarmonicType.Artificial);
        expect(b1.notes[1].harmonicValue).toBe(12);
    });
});
     
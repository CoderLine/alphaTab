import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { PercussionMapper } from '@coderline/alphatab/model/PercussionMapper';
import type { Score } from '@coderline/alphatab/model/Score';
import { MusicXmlImporterTestHelper } from 'test/importer/MusicXmlImporterTestHelper';
import { describe, expect, it } from 'vitest';

function expectTrackOwnsArticulations(first: Score, second: Score) {
    const articulations = first.tracks[0].percussionArticulations;
    expect(articulations.length).toBeGreaterThan(0);
    for (let i = 0; i < articulations.length; i++) {
        const articulation = articulations[i];
        const defaultArticulation = PercussionMapper.getArticulationById(articulation.id)!;
        expect(defaultArticulation.uniqueId).toBe(articulation.uniqueId);
        expect(articulation).not.toBe(defaultArticulation);

        const defaultName = defaultArticulation.name;
        const defaultOutputMidiNumber = defaultArticulation.outputMidiNumber;
        expect(articulation.name).toBe(defaultName);

        articulation.name = 'Changed';
        articulation.outputMidiNumber = 127;

        expect(defaultArticulation.name).toBe(defaultName);
        expect(defaultArticulation.outputMidiNumber).toBe(defaultOutputMidiNumber);
        expect(PercussionMapper.instrumentArticulations.get(articulation.uniqueId)!.name).toBe(defaultName);
        expect(second.tracks[0].percussionArticulations[i].name).toBe(defaultName);
        expect(second.tracks[0].percussionArticulations[i].outputMidiNumber).toBe(defaultOutputMidiNumber);
    }
}

describe('PercussionMapperTests', () => {
    it('names-the-default-kit', () => {
        let count = 0;
        for (const [uniqueId, articulation] of PercussionMapper.instrumentArticulations) {
            expect(articulation.uniqueId).toBe(uniqueId);
            expect(articulation.name.length, uniqueId).toBeGreaterThan(0);
            count++;
        }
        expect(count).toBe(PercussionMapper.instrumentArticulations.size);
        expect(count).toBeGreaterThan(90);

        expect(PercussionMapper.getArticulationById(37)!.name).toBe('Snare (side stick)');
        // the names Guitar Pro shows: both kick drums are "Kick (hit)", without the numbering of alphaTex
        expect(PercussionMapper.getArticulationById(35)!.name).toBe('Kick (hit)');
        expect(PercussionMapper.getArticulationById(36)!.name).toBe('Kick (hit)');
        expect(PercussionMapper.instrumentArticulations.get('Charley.46')!.name).toBe('Hi-Hat (open)');
        expect(PercussionMapper.getArticulationById(-5)).toBeNull();
    });

    it('alphatex-tracks-own-articulations', () => {
        const tex = '\\instrument percussion . 38 49 42 36';
        expectTrackOwnsArticulations(ScoreLoader.loadAlphaTex(tex), ScoreLoader.loadAlphaTex(tex));
    });

    it('musicxml-tracks-own-articulations', async () => {
        const file = 'test-data/musicxml4/percussion-articulation.xml';
        expectTrackOwnsArticulations(
            await MusicXmlImporterTestHelper.loadFile(file),
            await MusicXmlImporterTestHelper.loadFile(file)
        );
    });

    it('note-resolves-its-percussion-articulation', () => {
        const score = ScoreLoader.loadAlphaTex('\\instrument percussion . 38 49');
        const track = score.tracks[0];
        const note = track.staves[0].bars[0].voices[0].beats[1].notes[0];
        expect(note.getPercussionArticulation()).toBe(track.percussionArticulations[note.percussionArticulation]);
        expect(note.getPercussionArticulation()!.name).toBe('Crash high (hit)');

        // indexes beyond the track's articulations are ids of the default kit
        note.percussionArticulation = 37;
        expect(track.percussionArticulations.length).toBeLessThan(37);
        expect(note.getPercussionArticulation()!.name).toBe('Snare (side stick)');

        note.percussionArticulation = -1;
        expect(note.getPercussionArticulation()).toBeNull();
    });

    it('gp6-element-variation-to-articulation', () => {
        // hihat: closed, half, open
        expect(PercussionMapper.articulationFromElementVariation(10, 0)).toBe(42);
        expect(PercussionMapper.articulationFromElementVariation(10, 1)).toBe(92);
        expect(PercussionMapper.articulationFromElementVariation(10, 2)).toBe(46);
    });

    it('gp6-unknown-variation-falls-back-to-first-variation', () => {
        expect(PercussionMapper.articulationFromElementVariation(10, 3)).toBe(42);
        expect(PercussionMapper.articulationFromElementVariation(15, 16)).toBe(51);
        expect(PercussionMapper.articulationFromElementVariation(1, 17)).toBe(38);
    });
});

import type { IAlphaTexAstNode } from '@coderline/alphatab/importer/alphaTex/AlphaTexAst';
import { AlphaTexImporter } from '@coderline/alphatab/importer/AlphaTexImporter';
import type { Score } from '@coderline/alphatab/model/Score';
import { Settings } from '@coderline/alphatab/Settings';
import { describe, expect, it } from 'vitest';

describe('AlphaTexSourceNodesTest', () => {
    function importWithSourceNodes(tex: string): AlphaTexImporter {
        const importer = new AlphaTexImporter();
        importer.recordSourceNodes = true;
        importer.initFromString(tex, new Settings());
        importer.readScore();
        return importer;
    }

    function sourceOf(tex: string, node: IAlphaTexAstNode | undefined): string {
        expect(node).toBeTruthy();
        return tex.substring(node!.start!.offset, node!.end!.offset);
    }

    function expectAllMapped(importer: AlphaTexImporter, score: Score) {
        const state = importer.state;
        for (const track of score.tracks) {
            for (const staff of track.staves) {
                for (const bar of staff.bars) {
                    for (const voice of bar.voices) {
                        expect(state.voiceNodes!.has(voice)).toBe(true);
                        for (const beat of voice.beats) {
                            expect(state.beatNodes!.has(beat)).toBe(true);
                            for (const note of beat.notes) {
                                expect(state.noteNodes!.has(note)).toBe(true);
                            }
                        }
                    }
                }
            }
        }
    }

    it('beats-and-notes', () => {
        const tex = 'C4 D4.8 (E4 G4).8 r.4 | C4.4 * 3 r | | F4.2 G4';
        const importer = importWithSourceNodes(tex);
        const score = importer.state.score;
        const beatNodes = importer.state.beatNodes!;
        const noteNodes = importer.state.noteNodes!;
        expectAllMapped(importer, score);

        const bars = score.tracks[0].staves[0].bars;
        expect(bars.length).toBe(4);

        const firstBeats = bars[0].voices[0].beats;
        expect(firstBeats.map(b => sourceOf(tex, beatNodes.get(b)))).toEqual(['C4', 'D4.8', '(E4 G4).8', 'r.4']);
        expect(firstBeats[2].notes.map(n => sourceOf(tex, noteNodes.get(n)))).toEqual(['E4', 'G4']);

        const lastBeats = bars[3].voices[0].beats;
        expect(lastBeats.map(b => sourceOf(tex, beatNodes.get(b)))).toEqual(['F4.2', 'G4']);
        expect(sourceOf(tex, noteNodes.get(lastBeats[1].notes[0]))).toBe('G4');
    });

    it('repeated-beats', () => {
        const tex = 'C4.4 * 3 r | (C4 E4).8 * 8';
        const importer = importWithSourceNodes(tex);
        const score = importer.state.score;
        const beatNodes = importer.state.beatNodes!;
        const noteNodes = importer.state.noteNodes!;
        expectAllMapped(importer, score);

        const firstBeats = score.tracks[0].staves[0].bars[0].voices[0].beats;
        expect(firstBeats.length).toBe(4);
        const repeatedNode = beatNodes.get(firstBeats[0]);
        expect(sourceOf(tex, repeatedNode)).toBe('C4.4 * 3');
        expect(beatNodes.get(firstBeats[1])).toBe(repeatedNode);
        expect(beatNodes.get(firstBeats[2])).toBe(repeatedNode);
        expect(sourceOf(tex, beatNodes.get(firstBeats[3]))).toBe('r');
        expect(noteNodes.get(firstBeats[2].notes[0])).toBe(noteNodes.get(firstBeats[0].notes[0]));

        const chordBeats = score.tracks[0].staves[0].bars[1].voices[0].beats;
        expect(chordBeats.length).toBe(8);
        for (const beat of chordBeats) {
            expect(sourceOf(tex, beatNodes.get(beat))).toBe('(C4 E4).8 * 8');
            expect(beat.notes.map(n => sourceOf(tex, noteNodes.get(n)))).toEqual(['C4', 'E4']);
        }
    });

    it('placeholder-beats', () => {
        const tex = 'C4.1 | | \\ts 3 4 | D4.2.';
        const importer = importWithSourceNodes(tex);
        const score = importer.state.score;
        const beatNodes = importer.state.beatNodes!;
        const scoreNode = importer.scoreNode!;
        expectAllMapped(importer, score);

        const bars = score.tracks[0].staves[0].bars;
        expect(bars.length).toBe(4);
        for (let i = 1; i < 3; i++) {
            const placeholder = bars[i].voices[0].beats[0];
            expect(placeholder.isEmpty).toBe(true);
            expect(beatNodes.get(placeholder)).toBe(scoreNode.bars[i]);
        }
    });

    it('voices', () => {
        const tex = '\\track "T" \\staff \\voice C4 D4 E4 F4 | G4.1 \\voice C3.1 | D3.1';
        const importer = importWithSourceNodes(tex);
        const score = importer.state.score;
        const voiceNodes = importer.state.voiceNodes!;
        const beatNodes = importer.state.beatNodes!;
        const scoreNode = importer.scoreNode!;
        expectAllMapped(importer, score);

        const bars = score.tracks[0].staves[0].bars;
        expect(bars.length).toBe(2);
        expect(voiceNodes.get(bars[0].voices[0])).toBe(scoreNode.bars[0]);
        expect(voiceNodes.get(bars[1].voices[0])).toBe(scoreNode.bars[1]);
        expect(voiceNodes.get(bars[0].voices[1])).toBe(scoreNode.bars[2]);
        expect(voiceNodes.get(bars[1].voices[1])).toBe(scoreNode.bars[3]);
        expect(sourceOf(tex, beatNodes.get(bars[0].voices[1].beats[0]))).toBe('C3.1');
        expect(sourceOf(tex, beatNodes.get(bars[1].voices[1].beats[0]))).toBe('D3.1');
    });

    it('not-recorded-by-default', () => {
        const importer = new AlphaTexImporter();
        importer.initFromString('C4 D4 E4 F4', new Settings());
        importer.readScore();
        expect(importer.state.beatNodes).toBeUndefined();
        expect(importer.state.noteNodes).toBeUndefined();
        expect(importer.state.voiceNodes).toBeUndefined();
    });
});

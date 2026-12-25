import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import type { Score } from '@coderline/alphatab/model/Score';
import { CrescendoType } from '@coderline/alphatab/model/CrescendoType';
import { TestPlatform } from 'test/TestPlatform';
import { describe, expect, it } from 'vitest';

/**
 * Bars of imported scores only have the voices which are used: the first voice always has a beat, the last of the
 * other voices has content.
 */
describe('UsedVoicesTests', () => {
    function findViolations(file: string, score: Score, violations: string[]) {
        for (const track of score.tracks) {
            for (const staff of track.staves) {
                for (const bar of staff.bars) {
                    const position = `${file} track ${track.index} staff ${staff.index} bar ${bar.index}`;
                    if (bar.voices.length === 0 || bar.voices[0].beats.length === 0) {
                        violations.push(`${position}: first voice without beat`);
                    }
                    for (let v = 1; v < bar.voices.length; v++) {
                        const beats = bar.voices[v].beats;
                        if (
                            beats.some(
                                b =>
                                    !b.isEmpty ||
                                    b.notes.length > 0 ||
                                    !!b.text ||
                                    b.hasChord ||
                                    b.crescendo !== CrescendoType.None ||
                                    b.showTimer
                            )
                        ) {
                            continue;
                        }
                        if (v === bar.voices.length - 1) {
                            violations.push(`${position}: unused last voice`);
                        } else if (beats.length > 0) {
                            violations.push(`${position}: unused voice ${v} with beats`);
                        }
                    }
                }
            }
        }
    }

    async function test(folders: string[], minimumScores: number) {
        const violations: string[] = [];
        let scores = 0;
        for (const folder of folders) {
            for (const file of await TestPlatform.listDirectory(`test-data/${folder}`)) {
                if (file.endsWith('.png')) {
                    continue;
                }
                const data = await TestPlatform.loadFile(`test-data/${folder}/${file}`);
                let score: Score;
                try {
                    score = ScoreLoader.loadScoreFromBytes(data);
                } catch {
                    // not a score, or a file for error tests
                    continue;
                }
                scores++;
                findViolations(`${folder}/${file}`, score, violations);
            }
        }
        expect(violations.join('\n')).toBe('');
        expect(scores).toBeGreaterThanOrEqual(minimumScores);
    }

    it('guitar-pro', async () =>
        await test(['guitarpro3', 'guitarpro4', 'guitarpro5', 'guitarpro6', 'guitarpro7', 'guitarpro8', 'audio'], 250));
    it('musicxml', async () =>
        await test(['musicxml3', 'musicxml4', 'musicxml-musescore4', 'musicxml-samples', 'musicxml-testsuite'], 200));
    it('tabledit', async () => await test(['tabledit', 'visual-tests/tabledit'], 45));
    it('capella', async () => await test(['capella'], 1));
    it('visual-tests', async () =>
        await test(
            [
                'visual-tests/bend-slurs',
                'visual-tests/effects-and-annotations',
                'visual-tests/general',
                'visual-tests/guitar-tabs',
                'visual-tests/issues',
                'visual-tests/layout',
                'visual-tests/music-notation',
                'visual-tests/notation-legend',
                'visual-tests/special-notes',
                'visual-tests/special-tracks',
                'visual-tests/systems-layout'
            ],
            130
        ));
});

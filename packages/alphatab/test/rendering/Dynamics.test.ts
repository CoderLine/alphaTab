import { AlphaTexExporter } from '@coderline/alphatab/exporter/AlphaTexExporter';
import { Gp7Exporter } from '@coderline/alphatab/exporter/Gp7Exporter';
import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { IOHelper } from '@coderline/alphatab/io/IOHelper';
import { Beat } from '@coderline/alphatab/model/Beat';
import { DynamicValue } from '@coderline/alphatab/model/DynamicValue';
import type { Score } from '@coderline/alphatab/model/Score';
import { ScoreRenderer } from '@coderline/alphatab/rendering/ScoreRenderer';
import { Settings } from '@coderline/alphatab/Settings';
import { TestPlatform } from 'test/TestPlatform';
import { VisualTestHelper } from 'test/visualTests/VisualTestHelper';
import { describe, expect, it } from 'vitest';

/**
 * Which dynamics are drawn, depending on what the source has written.
 */
describe('DynamicsTests', () => {
    /**
     * The drawn dynamics as "track.staff.voice bar.beat value", counted from 1.
     */
    async function drawn(score: Score): Promise<string[]> {
        await VisualTestHelper.prepareAlphaSkia();
        const settings = new Settings();
        VisualTestHelper.prepareSettingsForTest(settings);
        const renderer = new ScoreRenderer(settings);
        renderer.width = 1300;
        renderer.error.on(e => {
            throw e;
        });
        renderer.renderScore(
            score,
            score.tracks.map(t => t.index)
        );

        const result: string[] = [];
        for (const system of renderer.layout!.systems) {
            for (const staff of system.allStaves) {
                for (const bar of staff.barRenderers) {
                    for (const band of bar.bottomEffects.bands) {
                        if (band.info.effectId === 'EffectDynamics') {
                            for (const glyph of band.glyphs) {
                                const beat = glyph.beat!;
                                const s = beat.voice.bar.staff;
                                result.push(
                                    `${s.track.index + 1}.${s.index + 1}.${beat.voice.index + 1} ${beat.voice.bar.index + 1}.${beat.index + 1} ${DynamicValue[beat.dynamics]}`
                                );
                            }
                        }
                    }
                }
            }
        }
        result.sort();
        return result;
    }

    /**
     * The volume of all beats with notes.
     */
    function volumes(score: Score): string[] {
        const result: string[] = [];
        for (const track of score.tracks) {
            for (const staff of track.staves) {
                for (const bar of staff.bars) {
                    for (const voice of bar.voices) {
                        for (const beat of voice.beats) {
                            if (!beat.isRest) {
                                result.push(
                                    `${track.index}.${staff.index}.${voice.index} ${bar.index}.${beat.index} ${beat.dynamics as number}`
                                );
                            }
                        }
                    }
                }
            }
        }
        return result;
    }

    function exportAlphaTex(score: Score): Score {
        return ScoreLoader.loadAlphaTex(new AlphaTexExporter().exportToString(score));
    }

    function exportGp7(score: Score): Score {
        return ScoreLoader.loadScoreFromBytes(new Gp7Exporter().export(score));
    }

    async function loadFile(path: string): Promise<Score> {
        return ScoreLoader.loadScoreFromBytes(await TestPlatform.loadFile(`test-data/${path}`));
    }

    /**
     * Expects the drawn dynamics of an alphaTex song and the same ones and volumes after an export.
     */
    async function expectDrawn(tex: string, expected: string[]): Promise<void> {
        const score = ScoreLoader.loadAlphaTex(tex);
        expect(await drawn(score)).toEqual(expected);

        const exported = exportAlphaTex(score);
        expect(await drawn(exported)).toEqual(expected);
        expect(volumes(exported)).toEqual(volumes(score));
    }

    it('alphatex-none', async () => {
        await expectDrawn('C4 D4 E4 F4', []);
        await expectDrawn('r.1 | C4 D4 E4 F4', []);
        await expectDrawn('\\voice C5 D5 E5 F5 \\voice C4 D4 E4 F4', []);
    });

    it('alphatex-written-later', async () => {
        await expectDrawn('C4 D4 E4 F4 | C4{dy p} D4 E4 F4', ['1.1.1 2.1 P']);
        await expectDrawn('C4 D4 E4 F4 | C4{dy f} D4 E4 F4', ['1.1.1 2.1 F']);
        await expectDrawn('C4 D4 E4 F4 | C4.4{dy f} * 4', ['1.1.1 2.1 F']);
    });

    it('alphatex-other-track-or-staff', async () => {
        await expectDrawn('\\track C4 D4 E4 F4 \\track C4{dy p} D4 E4 F4', ['2.1.1 1.1 P']);
        await expectDrawn('\\track \\staff C4 D4 E4 F4 \\staff C4{dy p} D4 E4 F4', ['1.2.1 1.1 P']);
    });

    it('alphatex-written-on-rest', async () => {
        // the marking belongs to the next note
        await expectDrawn('C4 D4 E4 F4 | r.4{dy f} C4 D4 E4', ['1.1.1 2.2 F']);
        await expectDrawn('C4 D4 E4 F4 | r.4{dy p} C4 D4 E4', ['1.1.1 2.2 P']);
    });

    it('alphatex-repeated', async () => {
        await expectDrawn('C4 D4 E4 F4 | C4{dy f} D4{dy f} E4{dy f} F4{dy f}', ['1.1.1 2.1 F']);
        await expectDrawn('C4 D4 E4 F4 | (C4{dy f} E4{dy f}) D4', ['1.1.1 2.1 F']);
    });

    it('alphatex-second-voice', async () => {
        // nothing is written in the second voice, it only plays with the dynamics the first one ends with
        const inherited = ScoreLoader.loadAlphaTex('\\voice C5 D5 | C5{dy p} D5 \\voice C4 D4 | C4 D4');
        expect(await drawn(inherited)).toEqual(['1.1.1 2.1 P']);
        expect(volumes(exportAlphaTex(inherited))).toEqual(volumes(inherited));

        // the second voice starts with the dynamics the first one ends with
        await expectDrawn('\\voice C5{dy p} D5 | C5{dy f} D5 \\voice C4{dy f} D4 | C4 D4', [
            '1.1.1 1.1 P',
            '1.1.1 2.1 F',
            '1.1.2 1.1 F'
        ]);

        const legend = await loadFile('exporter/notation-legend-formatted.atex');
        const signs = await drawn(legend);
        expect(signs.filter(s => s.startsWith('1.1.2 23.'))).toEqual(['1.1.2 23.2 MF']);
        expect(signs.filter(s => s.startsWith('1.1.3 73.'))).toEqual(['1.1.3 73.3 MF']);
    });

    it('alphatex-same-in-two-voices', async () => {
        const score = ScoreLoader.loadAlphaTex('\\voice C5 D5 | C5{dy p} D5{dy f} \\voice C4 D4 | C4{dy p} D4{dy f}');
        expect(await drawn(score)).toEqual(['1.1.1 2.1 P', '1.1.1 2.2 F']);

        // alphaTex has no dynamics without a marking: the second voice needs one to start with its own volume
        const exported = exportAlphaTex(score);
        expect(await drawn(exported)).toEqual(['1.1.1 2.1 P', '1.1.1 2.2 F', '1.1.2 1.1 F']);
        expect(volumes(exported)).toEqual(volumes(score));
    });

    it('alphatex-bar-wise-second-voice', async () => {
        await expectDrawn('\\voiceMode barWise \\voice C5 D5{dy p} \\voice C4{dy p} D4', [
            '1.1.1 1.2 P',
            '1.1.2 1.1 P'
        ]);
    });

    it('alphatex-voices-bar-wise', () => {
        // the last written voice hands its dynamics on to the next one, the volumes must stay the same
        const score = ScoreLoader.loadAlphaTex(
            '\\voiceMode barWise \\voice C5 D5 E5 F5 \\voice C4 D4 E4 F4 | \\voice C5{dy p} D5 E5 F5 \\voice C4 D4 E4 F4'
        );
        expect(score.tracks[0].staves[0].bars[1].voices[1].beats[0].showDynamics).toBe(false);
        expect(volumes(exportAlphaTex(score))).toEqual(volumes(score));
    });

    it('alphatex-inserted-beat', async () => {
        const score = ScoreLoader.loadAlphaTex('C4 D4 E4');
        const voice = score.tracks[0].staves[0].bars[0].voices[0];
        const beat = new Beat();
        beat.isEmpty = false;
        voice.addBeat(beat);
        beat.addNote(ScoreLoader.loadAlphaTex('F4').tracks[0].staves[0].bars[0].voices[0].beats[0].notes[0]);
        score.finish(new Settings());
        expect(await drawn(score)).toEqual([]);
        expect(await drawn(exportAlphaTex(score))).toEqual([]);
    });

    it('capella', async () => {
        const note = (sign: string) =>
            `<chord><duration base="1/4"/><heads><head pitch="C5"/></heads>${sign.length > 0 ? `<drawObjects><drawObj><text><font face="capella3"/><content>${sign}</content></text></drawObj></drawObjects>` : ''}</chord>`;
        const load = (signs: string[]) => {
            const xml = `<?xml version="1.0" encoding="UTF-8"?><score xmlns="http://www.capella.de/CapXML/3.0"><info/><layout><staves><staffLayout description="Voice"><notation defaultClef="treble"/><sound instr="0" volume="100"/></staffLayout></staves></layout><systems><system><staves><staff layout="Voice" defaultTime="4/4"><voices><voice><noteObjects>${signs.map(note).join('')}</noteObjects></voice></voices></staff></staves></system></systems></score>`;
            return ScoreLoader.loadScoreFromBytes(IOHelper.stringToBytes(xml));
        };
        expect(await drawn(load(['', '', '', '']))).toEqual([]);
        // the characters of f and mf in the music font of Capella
        expect(await drawn(load(['', 'f', 'j', '']))).toEqual(['1.1.1 1.2 F', '1.1.1 1.3 MF']);
    });

    it('musicxml', async () => {
        const none = await loadFile('musicxml-testsuite/01a-Pitches-Pitches.xml');
        expect(none.stylesheet.hideDynamics).toBe(false);
        expect(await drawn(none)).toEqual([]);
        expect(await drawn(exportGp7(none))).toEqual([]);

        const twoVoices = await loadFile('musicxml-testsuite/42a-MultiVoice-TwoVoicesOnStaff-Lyrics.xml');
        expect(await drawn(twoVoices)).toEqual(['1.1.1 1.2 MF']);
        expect(volumes(exportAlphaTex(twoVoices))).toEqual(volumes(twoVoices));
    });

    it('guitar-pro-5', async () => {
        const score = await loadFile('audio/full-song.gp5');
        expect(score.stylesheet.hideDynamics).toBe(true);
        expect(score.tracks[0].staves[0].bars[5].voices[0].beats[1].showDynamics).toBeUndefined();
        expect(await drawn(score)).toEqual([]);

        const exported = exportGp7(score);
        expect(exported.stylesheet.hideDynamics).toBe(true);
        expect(volumes(exported)).toEqual(volumes(score));

        score.stylesheet.hideDynamics = false;
        expect((await drawn(score)).length).toBeGreaterThan(0);
    });

    it('guitar-pro-7-export', () => {
        expect(exportGp7(ScoreLoader.loadAlphaTex('C4 D4 E4 F4')).stylesheet.hideDynamics).toBe(true);
        expect(exportGp7(ScoreLoader.loadAlphaTex('C4 D4 E4{dy p} F4')).stylesheet.hideDynamics).toBe(false);
    });
});

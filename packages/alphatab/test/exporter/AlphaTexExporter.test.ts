import { AlphaTexExporter } from '@coderline/alphatab/exporter/AlphaTexExporter';
import { AlphaTexExporterSettings } from '@coderline/alphatab/exporter/AlphaTexExporterSettings';
import { AlphaTexErrorWithDiagnostics } from '@coderline/alphatab/importer/AlphaTexImporter';
import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { IOHelper } from '@coderline/alphatab/io/IOHelper';
import { AutomationType } from '@coderline/alphatab/model/Automation';
import { BeatSize } from '@coderline/alphatab/model/BeatSize';
import { Color } from '@coderline/alphatab/model/Color';
import { DynamicValue } from '@coderline/alphatab/model/DynamicValue';
import { StaffPlacement, SystemDisplay } from '@coderline/alphatab/model/ElementDisplay';
import { NumberedNoteMode } from '@coderline/alphatab/model/StaffConfigs';
import { GraceType } from '@coderline/alphatab/model/GraceType';
import type { Note } from '@coderline/alphatab/model/Note';
import { PercussionMapper } from '@coderline/alphatab/model/PercussionMapper';
import { BarNumberDisplay } from '@coderline/alphatab/model/RenderStylesheet';
import type { Score } from '@coderline/alphatab/model/Score';
import { SlideOutType } from '@coderline/alphatab/model/SlideOutType';
import { StaffRole } from '@coderline/alphatab/model/StaffRole';
import { NotationMode, TabRhythmMode } from '@coderline/alphatab/NotationSettings';
import { Settings } from '@coderline/alphatab/Settings';
import { ComparisonHelpers } from 'test/model/ComparisonHelpers';
import { TestPlatform } from 'test/TestPlatform';
import { describe, expect, it } from 'vitest';

describe('AlphaTexExporterTest', () => {
    async function loadScore(name: string): Promise<Score | null> {
        const data = await TestPlatform.loadFile(`test-data/${name}`);
        try {
            return ScoreLoader.loadScoreFromBytes(data);
        } catch {
            return null;
        }
    }

    function exportAlphaTex(score: Score, settings: Settings | null = null): string {
        return new AlphaTexExporter().exportToString(score, settings);
    }

    async function testRoundTripEqual(name: string, ignoreKeys: string[] | null = null): Promise<void> {
        const fileName = name.substring(name.lastIndexOf('/') + 1);

        let exported: string = '';
        try {
            const expected = await loadScore(name);
            if (!expected) {
                return;
            }

            ComparisonHelpers.alphaTexExportRoundtripPrepare(expected);

            exported = exportAlphaTex(expected);
            const actual = ScoreLoader.loadAlphaTex(exported);

            ComparisonHelpers.alphaTexExportRoundtripEqual(fileName, actual, expected, ignoreKeys);
        } catch (e) {
            const errorLines: string[] = [];

            const error = e as Error;
            const unwrapped = error.cause instanceof AlphaTexErrorWithDiagnostics ? error.cause! : error;
            if (unwrapped instanceof AlphaTexErrorWithDiagnostics) {
                const withDiag = unwrapped as AlphaTexErrorWithDiagnostics;
                const lines = exported.split('\n');
                for (const d of withDiag.iterateDiagnostics()) {
                    errorLines.push(`Error Line ${lines[d.start!.line - 1]}`);
                }
            }

            throw new Error(
                `<${fileName}>${unwrapped.toString()}\n${errorLines.join('\n')}${error.stack}\n Tex:\n${exported}`
            );
        }
    }

    /**
     * Compares the drum instruments of all percussion staves, which the general round trip comparison ignores.
     */
    async function testPercussionRoundTrip(name: string, expectedGraceNotes: number): Promise<void> {
        const expected = (await loadScore(name))!;
        ComparisonHelpers.alphaTexExportRoundtripPrepare(expected);
        const actual = ScoreLoader.loadAlphaTex(exportAlphaTex(expected));

        let graceNotes = 0;
        for (const expectedTrack of expected.tracks) {
            const expectedStaff = expectedTrack.staves[0];
            if (!expectedStaff.isPercussion) {
                continue;
            }
            const actualStaff = actual.tracks[expectedTrack.index].staves[0];
            expect(actualStaff.isPercussion).toBe(true);
            for (const expectedBar of expectedStaff.bars) {
                const actualBar = actualStaff.bars[expectedBar.index];
                for (const expectedVoice of expectedBar.voices) {
                    if (expectedVoice.isEmpty) {
                        continue;
                    }
                    const actualVoice = actualBar.voices[expectedVoice.index];
                    expect(actualVoice.beats.length).toBe(expectedVoice.beats.length);
                    for (const expectedBeat of expectedVoice.beats) {
                        const actualBeat = actualVoice.beats[expectedBeat.index];
                        expect(actualBeat.graceType).toBe(expectedBeat.graceType);
                        expect(actualBeat.graceSlash).toBe(expectedBeat.graceSlash);
                        expect(actualBeat.notes.length).toBe(expectedBeat.notes.length);
                        for (const expectedNote of expectedBeat.notes) {
                            const actualNote = actualBeat.notes[expectedNote.index];
                            expect(actualNote.isPercussion).toBe(true);
                            expect(PercussionMapper.getArticulation(actualNote)!.outputMidiNumber).toBe(
                                PercussionMapper.getArticulation(expectedNote)!.outputMidiNumber
                            );
                            if (expectedBeat.graceType !== GraceType.None) {
                                graceNotes++;
                            }
                        }
                    }
                }
            }
        }
        expect(graceNotes).toBe(expectedGraceNotes);
    }

    async function testRoundTripFolderEqual(name: string, ignoredFiles?: string[]): Promise<void> {
        const files: string[] = await TestPlatform.listDirectory(`test-data/${name}`);
        const ignoredFilesLookup = new Set<string>(ignoredFiles);
        for (const file of files.filter(f => !f.endsWith('.png'))) {
            if (!ignoredFilesLookup.has(file) && !file.endsWith('.png')) {
                await testRoundTripEqual(`${name}/${file}`, null);
            }
        }
    }

    function formattedSettings(): AlphaTexExporterSettings {
        const settings = new AlphaTexExporterSettings();
        settings.comments = true;
        settings.indent = 2;
        return settings;
    }

    async function loadFormattedScore(): Promise<Score> {
        const score = (await loadScore('visual-tests/notation-legend/notation-legend.gp'))!;

        // fill some more details to cover all features
        score.title = 'Notation Legend';
        score.subTitle = 'for test suite';
        score.artist = 'alphaTab';
        return score;
    }

    async function expectFormattedContents(actual: string): Promise<void> {
        let data = actual;
        let expected = await TestPlatform.loadFileAsString('test-data/exporter/notation-legend-formatted.atex');

        data = data.replaceAll('\r', '').trim();
        expected = expected.replaceAll('\r', '').trim();

        const expectedLines = expected.split('\n');
        const actualLines = data.split('\n');
        const lines = Math.min(expectedLines.length, actualLines.length);
        const errors: string[] = [];

        if (expectedLines.length !== actualLines.length) {
            errors.push(`Expected ${expectedLines.length} lines, but only got ${actualLines.length}`);
        }

        for (let i = 0; i < lines; i++) {
            if (actualLines[i].trimEnd() !== expectedLines[i].trimEnd()) {
                errors.push(`Error on line ${i + 1}: `);
                errors.push(`+ ${actualLines[i]}`);
                errors.push(`- ${expectedLines[i]}`);
            }
        }

        if (errors.length > 0) {
            await TestPlatform.saveFileAsString('test-data/exporter/notation-legend-formatted.atex.new', data);
            throw new Error(errors.join('\n'));
        } else {
            await TestPlatform.deleteFile('test-data/exporter/notation-legend-formatted.atex.new');
        }
    }

    describe('note-links', () => {
        function position(n: Note): string {
            return `${n.beat.voice.bar.index}/${n.beat.voice.index}/${n.beat.index}/${n.string}`;
        }

        function links(score: Score): string[] {
            const result: string[] = [];
            for (const track of score.tracks) {
                for (const staff of track.staves) {
                    for (const bar of staff.bars) {
                        for (const voice of bar.voices) {
                            for (const beat of voice.beats) {
                                for (const n of beat.notes) {
                                    if (n.isHammerPullOrigin) {
                                        result.push(
                                            `h ${position(n)} ${n.hammerPullDestination ? position(n.hammerPullDestination) : '-'}`
                                        );
                                    }
                                    if (n.slideOutType === SlideOutType.Legato || n.slideOutType === SlideOutType.Shift) {
                                        result.push(
                                            `s${n.slideOutType} ${position(n)} ${n.slideTarget ? position(n.slideTarget) : '-'}`
                                        );
                                    }
                                }
                            }
                        }
                    }
                }
            }
            return result;
        }

        function expectLinksRoundTrip(score: Score): string {
            const exported = exportAlphaTex(score);
            expect(links(ScoreLoader.loadAlphaTex(exported))).toEqual(links(score));
            return exported;
        }

        it('implicit-links-without-ids', () => {
            const exported = expectLinksRoundTrip(
                ScoreLoader.loadAlphaTex(':4 3.3{h} 5.3 7.3{sl} 9.3 | 5.3{h} r 7.3{ss} 0.2 | 12.2{lht} 5.3{h} 3.3 r')
            );
            expect(exported).not.toContain('h "');
            expect(exported).not.toContain('sl "');
            expect(exported).not.toContain('ss "');
        });

        it('explicit-links', () => {
            const score = ScoreLoader.loadAlphaTex(
                '\\voice :4 3.3{h "a"} 0.2 5.3{h "a" sl "b"} 0.2 | 7.3{sl "b" ss "c"} r 9.3{ss "c"} 3.3{h "d"} | 0.2 5.3{h "d"} r 8.4 ' +
                    '\\voice :2 r 5.4 | 7.4 9.4 | r r'
            );
            // set in code: over a beat of the voice, and into an earlier voice of a later bar
            const bars = score.tracks[0].staves[0].bars;
            const link = (origin: Note, destination: Note) => {
                origin.isHammerPullOrigin = true;
                origin.hammerPullDestination = destination;
            };
            link(bars[0].voices[1].beats[1].notes[0], bars[1].voices[1].beats[1].notes[0]);
            link(bars[1].voices[1].beats[0].notes[0], bars[2].voices[0].beats[3].notes[0]);
            score.finish(new Settings());
            const exported = expectLinksRoundTrip(score);
            expect(exported).toContain('h "h');
        });

        it('link-ids-counted-per-export', () => {
            const score = ScoreLoader.loadAlphaTex(
                ':4 1.3 1.3 3.3{h "a" slur a} 0.2 | 5.3{h "a" slur a sl "b" slur b} 0.2 7.3{sl "b" slur b} r'
            );
            const exported = expectLinksRoundTrip(score);
            expect(exported).toContain('3.3{h "h0" slur s0}.4');
            expect(exported).toContain('5.3{sl "sl1" h "h0" slur s1 slur s0}.4');
            expect(exported).toContain('7.3{sl "sl1" slur s1}.4');

            ScoreLoader.loadAlphaTex('3.3');
            expect(exportAlphaTex(score)).toBe(exported);
            const exporter = new AlphaTexExporter();
            expect(exporter.exportToString(score)).toBe(exported);
            expect(exporter.exportToString(score)).toBe(exported);
        });

        it('link-target-written-before-origin', () => {
            const score = ScoreLoader.loadAlphaTex('\\voice :4 r 5.3 r 7.4 \\voice :4 3.3 r 9.4 r');
            const voices = score.tracks[0].staves[0].bars[0].voices;
            const hammer = voices[1].beats[0].notes[0];
            hammer.isHammerPullOrigin = true;
            hammer.hammerPullDestination = voices[0].beats[1].notes[0];
            const slide = voices[1].beats[2].notes[0];
            slide.slideOutType = SlideOutType.Shift;
            slide.slideTarget = voices[0].beats[3].notes[0];
            score.finish(new Settings());

            const exported = expectLinksRoundTrip(score);
            expect(exported).toContain('5.3{h "h0"}.4');
            expect(exported).toContain('3.3{h "h0"}.4');
            expect(exported).toContain('7.4{ss "ss1"}.4');
            expect(exported).toContain('9.4{ss "ss1"}.4');
        });

        it('songbook-derived-links-without-ids', () => {
            // SongBook derives hammer-ons over beats on other strings, an export with its settings needs no IDs
            const settings = new Settings();
            settings.notation.notationMode = NotationMode.SongBook;
            const score = ScoreLoader.loadAlphaTex(':4 5.3{h} 0.2 7.3{h} r | 9.3', settings);
            const exported = new AlphaTexExporter().exportToString(score, settings);
            expect(exported).not.toContain('h "');
            expect(links(ScoreLoader.loadAlphaTex(exported, settings))).toEqual(links(score));
            // with the settings of another mode the links are written explicitly
            const standard = new AlphaTexExporter().exportToString(score, new Settings());
            expect(standard).toContain('h "h');
            expect(links(ScoreLoader.loadAlphaTex(standard))).toEqual(links(score));
        });

        it('tabledit-next-on-string', async () => {
            expectLinksRoundTrip((await loadScore('tabledit/hammer-next-on-string.tef'))!);
        });
    });

    it('notation-legend-roundtrip', async () => {
        const score = (await loadScore('visual-tests/notation-legend/notation-legend.gp'))!;
        // fill some more details to cover all features
        score.title = 'Notation Legend';
        score.subTitle = 'for test suite';
        score.artist = 'alphaTab';

        ComparisonHelpers.alphaTexExportRoundtripPrepare(score);
        const exported = new AlphaTexExporter(formattedSettings()).exportToString(score!);

        const reimportedScore = ScoreLoader.loadAlphaTex(exported);
        ComparisonHelpers.alphaTexExportRoundtripPrepare(reimportedScore);

        ComparisonHelpers.alphaTexExportRoundtripEqual('export-roundtrip', reimportedScore, score);
    });

    it('exact-contents-formatted', async () => {
        const score = await loadFormattedScore();
        await expectFormattedContents(new AlphaTexExporter(formattedSettings()).exportToString(score));
    });

    /*@target web*/
    it('exact-contents-formatted-json-settings', async () => {
        const score = await loadFormattedScore();
        await expectFormattedContents(new AlphaTexExporter({ comments: true, indent: 2 }).exportToString(score));
    });

    function exporterSettings(indent: number, comments: boolean): AlphaTexExporterSettings {
        const settings = new AlphaTexExporterSettings();
        settings.indent = indent;
        settings.comments = comments;
        return settings;
    }

    it('exporter-settings-instance-is-used', () => {
        const score = ScoreLoader.loadAlphaTex('\\title "Test" . C4.4 | D4.4');
        const withComments = new AlphaTexExporter(exporterSettings(2, true)).exportToString(score);
        const withoutComments = new AlphaTexExporter(exporterSettings(2, false)).exportToString(score);
        expect(withComments).not.toBe(withoutComments);

        const settings = new AlphaTexExporterSettings();
        const exporter = new AlphaTexExporter(settings);
        expect(exporter.exporterSettings).toBe(settings);
        expect(exporter.exportToString(score)).toBe(withoutComments);
        settings.comments = true;
        expect(exporter.exportToString(score)).toBe(withComments);
    });

    it('comments-without-formatting-keep-the-score', () => {
        const score = ScoreLoader.loadAlphaTex('\\title "Song" . 3.3.4 5.3.4 r.2 | 7.3.1');
        const tex = new AlphaTexExporter(exporterSettings(0, true)).exportToString(score);
        expect(tex.indexOf('/*') >= 0).toBe(true);
        const reloaded = ScoreLoader.loadAlphaTex(tex);
        expect(reloaded.title).toBe('Song');
        expect(reloaded.masterBars.length).toBe(2);
        expect(reloaded.tracks[0].staves[0].bars[1].voices[0].beats[0].notes[0].fret).toBe(7);
    });

    it('exact-contents-formatted-deprecated-settings', async () => {
        const score = await loadFormattedScore();
        const settings = new Settings();
        settings.exporter.comments = true;
        settings.exporter.indent = 2;
        await expectFormattedContents(new AlphaTexExporter().exportToString(score, settings));
    });

    it('exporter-settings-take-precedence-over-deprecated-settings', () => {
        const score = ScoreLoader.loadAlphaTex('\\title "Test" . C4.4 | D4.4');
        const settings = new Settings();
        settings.exporter.comments = true;
        settings.exporter.indent = 4;

        // indent differs from its default and wins, comments is at its default and the deprecated value applies
        const exporter = new AlphaTexExporter(exporterSettings(0, false));
        const expected = new AlphaTexExporter(exporterSettings(0, true)).exportToString(score);
        expect(new AlphaTexExporter(exporterSettings(4, true)).exportToString(score)).not.toBe(expected);
        expect(exporter.exportToString(score, settings)).toBe(expected);
        expect(exporter.exporterSettings.comments).toBe(false);

        // the deprecated values are resolved per export
        expect(exporter.exportToString(score, new Settings())).toBe(
            new AlphaTexExporter(exporterSettings(0, false)).exportToString(score)
        );
    });

    // Note: we just test all our importer and visual tests to cover all features

    it('importer', async () => {
        await testRoundTripFolderEqual('guitarpro7');
    });

    it('visual-effects-and-annotations', async () => {
        await testRoundTripFolderEqual('visual-tests/effects-and-annotations', [
            'hidden-dots.mxml',
            'string-numbers-pitched.mxml'
        ]);
    });

    it('musicxml-string-numbers-pitched', async () => {
        // MusicXML always specifies an explicit display duration which alphaTex does not need
        await testRoundTripEqual('visual-tests/effects-and-annotations/string-numbers-pitched.mxml', [
            'overridedisplayduration'
        ]);
    });

    it('visual-general', async () => {
        await testRoundTripFolderEqual('visual-tests/general');
    });

    it('visual-guitar-tabs', async () => {
        await testRoundTripFolderEqual('visual-tests/guitar-tabs');
    });

    it('visual-layout', async () => {
        await testRoundTripFolderEqual('visual-tests/layout');
    });

    it('visual-music-notation', async () => {
        await testRoundTripFolderEqual('visual-tests/music-notation');
    });

    it('visual-notation-legend', async () => {
        await testRoundTripFolderEqual('visual-tests/notation-legend');
    });

    it('visual-special-notes', async () => {
        await testRoundTripFolderEqual('visual-tests/special-notes');
    });

    it('visual-special-tracks', async () => {
        await testRoundTripFolderEqual('visual-tests/special-tracks');
    });

    it('visual-tabledit', async () => {
        const files: string[] = await TestPlatform.listDirectory('test-data/visual-tests/tabledit');
        for (const file of files.filter(f => !f.endsWith('.png'))) {
            // alphaTex cannot express dynamics without a shown marking; it ties a note to an earlier note of its
            // own voice, which loses a tie from another voice or takes the fret of another note
            await testRoundTripEqual(
                `visual-tests/tabledit/${file}`,
                file === 'voices-ties.tef' ? ['showdynamics', 'istiedestination', 'fret'] : ['showdynamics']
            );
        }
    });

    it('importer-tabledit', async () => {
        const files: string[] = await TestPlatform.listDirectory('test-data/tabledit');
        for (const file of files) {
            // alphaTex cannot express dynamics without a shown marking, nor forced line breaks; it puts
            // percussion notes on a line, the 8 lines of a TablEdit drum tab have none in alphaTab; it ties a note
            // to an earlier note of its own voice, which loses a tie from another voice or takes another fret
            const ignored = ['showdynamics', 'linebreaks'];
            if (file === 'drums.tef') {
                ignored.push('string');
            } else if (file === 'voices-ties.tef') {
                ignored.push('istiedestination', 'fret');
            }
            await testRoundTripEqual(`tabledit/${file}`, ignored);
        }
    });

    it('gp4-to-alphaTex', async () => {
        await testRoundTripEqual(`guitarpro4/fade-to-black.gp4`);
    });

    it('gp5-to-alphaTex', async () => {
        await testRoundTripEqual(`conversion/full-song.gp5`);
    });

    it('gp5-articulation', async () => {
        await testRoundTripEqual(`guitarpro5/percussion-all.gp5`);
    });

    it('gp4-percussion-grace-notes', async () => {
        await testPercussionRoundTrip('guitarpro4/fade-to-black.gp4', 4);
    });

    it('gp5-percussion-grace-notes', async () => {
        await testPercussionRoundTrip('guitarpro5/canon.gp5', 2);
    });

    it('gp5-empty-voices', async () => {
        await testRoundTripEqual('guitarpro5/nightwish.gp5');
        await testRoundTripEqual('guitarpro5/serenade.gp5');
    });

    it('dynamics-after-empty-bar', () => {
        const score = ScoreLoader.loadAlphaTex('C4{dy pp}.4 C4 C4 C4 | | C4{dy f}.4 C4 C4 C4');
        const exported = exportAlphaTex(score);
        const reimported = ScoreLoader.loadAlphaTex(exported);

        const bars = reimported.tracks[0].staves[0].bars;
        expect(bars[1].isEmpty).toBe(true);
        expect(bars[2].voices[0].beats[0].dynamics).toBe(DynamicValue.F);
        ComparisonHelpers.alphaTexExportRoundtripEqual('dynamics-after-empty-bar', reimported, score);
    });

    it('dynamics-after-bar-of-empty-beats', () => {
        const score = ScoreLoader.loadAlphaTex('C4{dy pp}.1 | ().2{dy f} ().2 | C4{dy f}.1 | C4{dy f}.1');
        const exported = exportAlphaTex(score);
        // on the empty beat where the dynamics change, and on the note which shows them
        expect(exported.split('dy ')).toHaveLength(4);
        const bars = ScoreLoader.loadAlphaTex(exported).tracks[0].staves[0].bars;
        expect(bars.map(b => b.voices[0].beats.length)).toEqual([1, 2, 1, 1]);
        expect(bars[2].voices[0].beats[0].dynamics).toBe(DynamicValue.F);
    });

    it('hidden-notes', () => {
        const score = ScoreLoader.loadAlphaTex('3.3{hide}.4 3.3.4 | 3.3{hide}.1 | 3.3.1');
        const bars = ScoreLoader.loadAlphaTex(exportAlphaTex(score)).tracks[0].staves[0].bars;
        expect(bars[0].voices[0].beats.map(b => b.notes.length)).toEqual([1, 1]);
        expect(bars[0].voices[0].beats.map(b => b.isEmpty)).toEqual([true, false]);
        expect(bars[1].voices[0].beats[0].notes[0].isVisible).toBe(false);
    });

    it('musicxml-time-of-beats', () => {
        const note = (rest: string, duration: number, type: string) =>
            `<note${rest ? ' print-object="no"' : ''}>${rest || '<pitch><step>E</step><octave>4</octave></pitch>'}<duration>${duration}</duration><type>${type}</type></note>`;
        const xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Music</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>4</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
      <forward><duration>8</duration></forward>
      ${note('', 2, 'quarter')}${note('<rest/>', 2, 'eighth')}${note('', 4, 'quarter')}
    </measure>
  </part>
</score-partwise>`;
        const score = ScoreLoader.loadScoreFromBytes(IOHelper.stringToBytes(xml));
        const exported = exportAlphaTex(score);
        const beats = (s: Score) =>
            s.tracks[0].staves[0].bars[0].voices[0].beats.map(b => `${b.isEmpty ? 'e' : 'n'}${b.playbackStart}`);
        expect(beats(score)).toEqual(['e0', 'n1920', 'e2400', 'n2880']);
        const reimported = ScoreLoader.loadAlphaTex(exported);
        expect(beats(reimported)).toEqual(beats(score));
        // the gap and the quarter which is played as an eighth
        expect(exported.split('displayDuration')).toHaveLength(3);
        expect(exportAlphaTex(reimported)).toBe(exported);
    });

    it('voices-ending-with-an-empty-bar', async () => {
        for (const name of ['BrahWiMeSample', 'DebuMandSample']) {
            const expected = (await loadScore(`musicxml-samples/${name}.xml`))!;
            const actual = ScoreLoader.loadAlphaTex(exportAlphaTex(expected));
            for (const track of expected.tracks) {
                for (const staff of track.staves) {
                    for (const bar of staff.bars) {
                        const actualVoices = actual.tracks[track.index].staves[staff.index].bars[bar.index].voices;
                        for (const voice of bar.voices) {
                            if (!voice.isEmpty) {
                                expect(actualVoices[voice.index].beats.length).toBe(voice.beats.length);
                            }
                        }
                    }
                }
            }
        }
    });

    it('gp6-to-alphaTex', async () => {
        await testRoundTripEqual(`conversion/full-song.gpx`);
    });

    it('gp7-to-alphaTex', async () => {
        await testRoundTripEqual(`conversion/full-song.gp`);
    });

    it('gp-fingering', async () => {
        await testRoundTripEqual('guitarpro4/fingering.gp4');
        await testRoundTripEqual('guitarpro5/fingering.gp5');
    });

    it('gp8-percussion-strings-out-of-range', async () => {
        await testRoundTripEqual('guitarpro8/faulty.gp');
        await testRoundTripEqual('guitarpro8/orphan-tempo-automation.gp');
    });

    it('accidental-mode-only-when-needed', () => {
        // in F major: F# needs a hint (default spelling is Gb), Gb, Bb and B natural are spelled like this by default
        const score = ScoreLoader.loadAlphaTex(
            '\\instrument piano \\tuning piano \\ks f . F#4.4 Gb4.4 Bb4.4 B4{acc n}.4'
        );
        const exported = exportAlphaTex(score);

        expect(exported).toContain('Gb4{acc #}.4');
        const firstAccidental = exported.indexOf('acc ');
        expect(exported.indexOf('acc ', firstAccidental + 1)).toBe(-1);

        const reimported = ScoreLoader.loadAlphaTex(exported);
        ComparisonHelpers.alphaTexExportRoundtripEqual('accidental-mode-only-when-needed', reimported, score);
    });

    it('curve-directions', () => {
        const score = ScoreLoader.loadAlphaTex(
            ':4 3.3{legatoOrigin down} 5.3 3.3{slur (s1 up)} 5.3{slur s1} | 3.3 -.3{t down} 3.3 -.3 | 3.3{legatoOrigin} 5.3{slur s2} 7.3{slur s2} 5.3'
        );
        const exported = exportAlphaTex(score);

        expect(exported).toContain('legatoorigin down');
        expect(new RegExp('slur \\(s\\d+ up\\)').test(exported)).toBe(true);
        expect(exported).toContain('t down');
        expect(exported.split('legatoorigin')).toHaveLength(3);
        expect(exported.split('legatoorigin down')).toHaveLength(2);
        expect(exported.split('slur s')).toHaveLength(4);
        expect(exported.split('t down')).toHaveLength(2);
        expect(exported.split('{t}')).toHaveLength(2);

        const reimported = ScoreLoader.loadAlphaTex(exported);
        ComparisonHelpers.alphaTexExportRoundtripEqual('curve-directions', reimported, score);
    });

    it('tuning-spellings', () => {
        const score = ScoreLoader.loadAlphaTex('\\tuning (D#4 Bb3 Gb3 C#3 Ab2 Eb2) . 0.6');
        const exported = exportAlphaTex(score);
        expect(exported).toContain('\\tuning (D#4 Bb3 Gb3 C#3 Ab2 Eb2)');

        const reimported = ScoreLoader.loadAlphaTex(exported);
        const tuning = reimported.tracks[0].staves[0].stringTuning;
        expect(tuning.pitches.map(p => p.toString())).toEqual(['D#4', 'Bb3', 'Gb3', 'C#3', 'Ab2', 'Eb2']);
        ComparisonHelpers.alphaTexExportRoundtripEqual('tuning-spellings', reimported, score);
    });

    it('tuning-values-use-flats', () => {
        const score = ScoreLoader.loadAlphaTex('\\tuning (E4 B3 G3 D3 A2 E2) . 0.6');
        score.tracks[0].staves[0].stringTuning.tunings = [63, 58, 54, 49, 44, 39];
        expect(exportAlphaTex(score)).toContain('\\tuning (Eb4 Bb3 Gb3 Db3 Ab2 Eb2)');
    });

    it('beat-size-staff-role-silent-notes', () => {
        const score = ScoreLoader.loadAlphaTex(`
            \\track
                \\staff {score} 3.3.4 5.3 7.3 8.3
                \\staff {tabs} 3.3.4 5.3 7.3 8.3
        `);
        const staff = score.tracks[0].staves[1];
        staff.role = StaffRole.Alternate;
        const beats = staff.bars[0].voices[0].beats;
        beats[1].size = BeatSize.Cue;
        beats[2].size = BeatSize.Full;
        beats[3].notes[0].playbackVelocity = 0;

        const exported = exportAlphaTex(score)
            .split('\n')
            .map(l => l.trim())
            .join(' ');

        expect(exported).toContain('\\staffRole alternate');
        expect(exported.indexOf('\\staffRole')).toBe(exported.lastIndexOf('\\staffRole'));
        expect(exported.indexOf('size ')).toBe(exported.indexOf('size cue'));
        expect(exported.lastIndexOf('size ')).toBe(exported.indexOf('size full'));
        expect(exported).toContain('playbackVelocity 0');

        const reimported = ScoreLoader.loadAlphaTex(exportAlphaTex(score));
        ComparisonHelpers.alphaTexExportRoundtripEqual('beat-size-staff-role-silent-notes', reimported, score);
    });

    it('staff-display', () => {
        const score = ScoreLoader.loadAlphaTex(
            '\\track \\staff {score tabs} \\tuning (E4 B3 G3 D3 A2 E2) 3.3.4 3.3 3.3 3.3 | 3.3 3.3 3.3 3.3 | 3.3 3.3 3.3 3.3'
        );
        const stylesheet = score.stylesheet;
        stylesheet.scoreConfig.clef!.systemDisplay = SystemDisplay.FirstSystemOnly;
        stylesheet.tabConfig.clef!.systemDisplay = SystemDisplay.FirstSystemOnly;
        stylesheet.tabConfig.timeSignature!.staffPlacement = StaffPlacement.AllStaves;
        stylesheet.tabConfig.rhythm = TabRhythmMode.ShowWithBars;

        const staff = score.tracks[0].staves[0];
        staff.scoreConfig = { barNumber: BarNumberDisplay.AllBars };
        staff.slashConfig = { keySignature: { isVisible: true } };

        staff.bars[1].scoreDisplay = { timeSignature: { isVisible: false } };
        staff.bars[1].tabDisplay = { timeSignature: { isVisible: false }, barNumber: BarNumberDisplay.Hide };
        staff.bars[2].barNumberDisplay = BarNumberDisplay.Hide;

        const exported = exportAlphaTex(score)
            .split('\n')
            .map(l => l.trim())
            .join(' ');

        expect(exported).toContain('\\defaultStaffDisplay score { clefSystems FirstSystemOnly }');
        expect(exported).toContain(
            '\\defaultStaffDisplay tabs { clefSystems FirstSystemOnly tsPlacement AllStaves rhythm ShowWithBars }'
        );
        expect(exported).toContain('\\staffDisplay slash { ksVisibility true }');
        expect(exported).toContain('\\barDisplay tabs { tsVisibility false barNumber Hide }');
        // a bar number display shared by all staff types uses the shorthand
        expect(exported).toContain('\\barNumberDisplay Hide');

        const reimported = ScoreLoader.loadAlphaTex(exportAlphaTex(score));
        ComparisonHelpers.alphaTexExportRoundtripEqual('staff-display', reimported, score);
    });

    it('staff-display-numbered-notes', () => {
        const score = ScoreLoader.loadAlphaTex('\\track \\staff {numbered} C4 | \\track \\staff {numbered} C4');
        score.stylesheet.numberedConfig.notes = NumberedNoteMode.SingleNote;
        score.tracks[1].staves[0].numberedConfig = { notes: NumberedNoteMode.AllNotes };

        const exported = exportAlphaTex(score)
            .split('\n')
            .map(l => l.trim())
            .join(' ');

        expect(exported).toContain('\\defaultStaffDisplay numbered { notes SingleNote }');
        expect(exported).toContain('\\staffDisplay numbered { notes AllNotes }');

        const reimported = ScoreLoader.loadAlphaTex(exportAlphaTex(score));
        ComparisonHelpers.alphaTexExportRoundtripEqual('staff-display-numbered-notes', reimported, score);
    });

    it('sound-changes', () => {
        const score = ScoreLoader.loadAlphaTex(`
            \\track { instrument acousticguitarsteel }
            :4 c4 {instrument acousticguitarsteel} c4 {bank 256} c4 {instrument distortionguitar bank 2} c4 |
            c4 {instrument acousticguitarsteel} c4 c4 c4
        `);
        const changes = (s: Score) =>
            s.tracks[0].staves[0].bars.map(b =>
                b.voices[0].beats.map(beat => beat.automations.map(a => [a.type as number, a.value] as number[]))
            );
        const expected: number[][][][] = [
            [
                [],
                [[AutomationType.Bank, 256]],
                [
                    [AutomationType.Instrument, 30],
                    [AutomationType.Bank, 2]
                ],
                []
            ],
            [[[AutomationType.Instrument, 25]], [], [], []]
        ];
        // a change on the first beat is the sound the track starts with
        expect(score.tracks[0].playbackInfo.program).toBe(25);
        expect(changes(score)).toEqual(expected);

        const exported = exportAlphaTex(score);
        expect(exported).toContain('bank 256');
        // the track metadata and the change in the second bar, none on the first beat
        const instrument = 'instrument acousticguitarsteel';
        let instruments = 0;
        for (let i = exported.indexOf(instrument); i >= 0; i = exported.indexOf(instrument, i + 1)) {
            instruments++;
        }
        expect(instruments).toBe(2);

        const reimported = ScoreLoader.loadAlphaTex(exported);
        expect(reimported.tracks[0].playbackInfo.program).toBe(25);
        expect(changes(reimported)).toEqual(expected);
    });

    it('guitar-pro-sound-changes-constant-bank', async () => {
        // every Guitar Pro sound change names program and bank, the bank is a change only where it differs
        const score = (await loadScore('guitarpro8/sound-change-positions.gp'))!;
        const exported = exportAlphaTex(score);
        expect(exported).toContain('instrument acousticgrandpiano');
        expect(exported).not.toContain('bank');
    });

    it('guitar-pro-bank-change', async () => {
        const score = (await loadScore('guitarpro8/sound-bank-change-in-bar.gp'))!;
        const exported = exportAlphaTex(score);
        expect(exported).toContain('bank 256');
        const beat = ScoreLoader.loadAlphaTex(exported).tracks[0].staves[0].bars[0].voices[0].beats[1];
        expect(beat.getAutomation(AutomationType.Bank)?.value).toBe(256);
        expect(beat.getAutomation(AutomationType.Instrument)?.value).toBe(25);
    });

    it('track-color', () => {
        const score = ScoreLoader.loadAlphaTex('\\track { color "rgba(1,2,3,0.5)" } . 3.3.4 \\track . 3.3.4');
        score.tracks[1].color = Color.fromJson('var(--track)')!;
        const exported = exportAlphaTex(score);
        expect(exported).not.toContain('--track');
        const tracks = ScoreLoader.loadAlphaTex(exported).tracks;
        expect(tracks[0].color.rgba).toBe(score.tracks[0].color.rgba);
        expect(tracks[1].color.rgba).toBe('#C80000');
    });

    it('tempo-before-percussion-note', () => {
        const score = ScoreLoader.loadAlphaTex(`
            \\track { instrument percussion }
            \\articulation defaults
            "Snare (hit)".4 r.4 r.2 | \\tempo (100) "Snare (hit)"@5.4 r.4 r.2
        `);
        const bar = ScoreLoader.loadAlphaTex(exportAlphaTex(score)).tracks[0].staves[0].bars[1];
        const tempo = bar.masterBar.tempoAutomations[0];
        expect(tempo.value).toBe(100);
        expect(tempo.text).toBe('');
        const notes = bar.voices[0].beats[0].notes;
        expect(notes.length).toBe(1);
        expect(PercussionMapper.getArticulation(notes[0])!.outputMidiNumber).toBe(38);
    });

    it('musicxml-drums', () => {
        // the MIDI keys of the drums, alphaTex has no name for the last one
        const keys: number[] = [42, 46, 51, 36, 38, 27];
        const instruments = keys
            .map(k => `<score-instrument id="I${k}"><instrument-name>Drum</instrument-name></score-instrument>`)
            .join('');
        const sounds = keys
            .map(k => `<midi-instrument id="I${k}"><midi-unpitched>${k + 1}</midi-unpitched></midi-instrument>`)
            .join('');
        const notes = keys
            .map(k => `<note><unpitched/><duration>1</duration><instrument id="I${k}"/><type>quarter</type></note>`)
            .join('');
        const xml = `<?xml version="1.0"?>
<score-partwise version="4.0">
    <part-list><score-part id="P1"><part-name>Drums</part-name>${instruments}${sounds}</score-part></part-list>
    <part id="P1"><measure number="1">
        <attributes><divisions>1</divisions><time><beats>6</beats><beat-type>4</beat-type></time><clef><sign>percussion</sign></clef></attributes>
        ${notes}
    </measure></part>
</score-partwise>`;
        const score = ScoreLoader.loadScoreFromBytes(IOHelper.stringToBytes(xml));
        const drums = (s: Score) =>
            s.tracks[0].staves[0].bars[0].voices[0].beats.map(b => b.notes[0].getPercussionArticulation()!);
        expect(drums(score).map(a => a.outputMidiNumber)).toEqual(keys);

        const reimported = drums(ScoreLoader.loadAlphaTex(exportAlphaTex(score)));
        expect(reimported.map(a => a.outputMidiNumber)).toEqual([42, 46, 51, 36, 38, 38]);
        expect(reimported.map(a => a.name)).toEqual([
            'Hi-Hat (closed)',
            'Hi-Hat (open)',
            'Ride (middle)',
            'Kick (hit)',
            'Snare (hit)',
            'Snare (hit)'
        ]);
    });

    it('transposed-note-names', () => {
        const check = (metadata: string, expected: number[][]) => {
            let score = ScoreLoader.loadAlphaTex(`${metadata} C4 F#4 Bb3`);
            for (let i = 0; i < 4; i++) {
                const beats = score.tracks[0].staves[0].bars[0].voices[0].beats;
                expect(beats.map(b => [b.notes[0].realValue, b.notes[0].displayValue] as number[])).toEqual(expected);
                score = ScoreLoader.loadAlphaTex(exportAlphaTex(score));
            }
        };
        check('\\transpose 2', [
            [62, 62],
            [68, 68],
            [60, 60]
        ]);
        check('\\transpose 2 \\displaytranspose 12', [
            [62, 74],
            [68, 80],
            [60, 72]
        ]);
    });
});

import { AutomationType } from '@coderline/alphatab/model/Automation';
import { Settings } from '@coderline/alphatab/Settings';
import { AlphaTexExporter } from '@coderline/alphatab/exporter/AlphaTexExporter';
import { Gp7Exporter } from '@coderline/alphatab/exporter/Gp7Exporter';
import { GpBinaryHelpers } from '@coderline/alphatab/importer/Gp3To5Importer';
import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { ByteBuffer } from '@coderline/alphatab/io/ByteBuffer';
import { EndOfReaderError, OverflowError } from '@coderline/alphatab/io/IReadable';
import { IOHelper } from '@coderline/alphatab/io/IOHelper';
import { MidiFileGenerator } from '@coderline/alphatab/midi/MidiFileGenerator';
import { MidiUtils } from '@coderline/alphatab/midi/MidiUtils';
import type { Bar } from '@coderline/alphatab/model/Bar';
import { type Beat, BeatBeamingMode } from '@coderline/alphatab/model/Beat';
import { Clef } from '@coderline/alphatab/model/Clef';
import { Direction } from '@coderline/alphatab/model/Direction';
import { Duration } from '@coderline/alphatab/model/Duration';
import { GraceType } from '@coderline/alphatab/model/GraceType';
import { HarmonicType } from '@coderline/alphatab/model/HarmonicType';
import { LyricsConnector } from '@coderline/alphatab/model/LyricsConnector';
import { MusicFontSymbol } from '@coderline/alphatab/model/MusicFontSymbol';
import { Ottavia } from '@coderline/alphatab/model/Ottavia';
import { PercussionMapper } from '@coderline/alphatab/model/PercussionMapper';
import { SlideOutType } from '@coderline/alphatab/model/SlideOutType';
import { type Score, ScoreSubElement } from '@coderline/alphatab/model/Score';
import { WahPedal } from '@coderline/alphatab/model/WahPedal';
import { VibratoType } from '@coderline/alphatab/model/VibratoType';
import { TextAlign } from '@coderline/alphatab/platform/ICanvas';
import { BeamDirection } from '@coderline/alphatab/rendering/utils/BeamDirection';
import { TestPlatform } from 'test/TestPlatform';
import { FlatMidiEventGenerator, FlatNoteEvent } from 'test/audio/FlatMidiEventGenerator';
import { GpImporterTestHelper } from 'test/importer/GpImporterTestHelper';
import { describe, expect, it } from 'vitest';

describe('Gp5ImporterTest', () => {
    it('first-beat-instrument', async () => {
        // wah-wah.gp5 with the instrument of the first-beat mix table set to 30, the channel has 25
        const score = (await GpImporterTestHelper.prepareImporterWithFile('guitarpro5/first-beat-instrument.gp5')).readScore();
        expect(score.tracks[0].playbackInfo.program).toBe(30);
        const beat = score.tracks[0].staves[0].bars[0].voices[0].beats[0];
        expect(beat.getAutomation(AutomationType.Instrument)).toBe(null);
        expect(beat.getAutomation(AutomationType.Volume)).not.toBe(null);
    });

    it('mix-table-changes-are-steps', async () => {
        const score = (await GpImporterTestHelper.prepareImporterWithFile('audio/full-song.gp5')).readScore();
        const types = new Set<AutomationType>();
        for (const track of score.tracks) {
            for (const bar of track.staves[0].bars) {
                for (const beat of bar.voices[0].beats) {
                    for (const automation of beat.automations) {
                        expect(automation.isLinear).toBe(false);
                        types.add(automation.type);
                    }
                }
            }
        }
        expect(types.has(AutomationType.Volume)).toBe(true);
        expect(types.has(AutomationType.Instrument)).toBe(true);

        const tempos = score.masterBars.filter(m => m.tempoAutomations.length > 0);
        expect(tempos.length).toBeGreaterThan(1);
        expect(tempos.every(m => m.tempoAutomations.every(a => !a.isLinear))).toBe(true);
    });

    it('score-info', async () => {
        const reader = await GpImporterTestHelper.prepareImporterWithFile('guitarpro5/score-info.gp5');
        const score: Score = reader.readScore();
        expect(score.title).toBe('Title');
        expect(score.subTitle).toBe('Subtitle');
        expect(score.artist).toBe('Artist');
        expect(score.album).toBe('Album');
        expect(score.words).toBe('Words');
        expect(score.music).toBe('Music');
        expect(score.copyright).toBe('Copyright');
        expect(score.tab).toBe('Tab');
        expect(score.instructions).toBe('Instructions');
        expect(score.notices).toBe('Notice1\r\nNotice2');
        expect(score.masterBars.length).toBe(5);
        expect(score.tracks.length).toBe(2);
        expect(score.tracks[0].name).toBe('Track 1');
        expect(score.tracks[1].name).toBe('Track 2');
    });

    it('notes', async () => {
        const reader = await GpImporterTestHelper.prepareImporterWithFile('guitarpro5/notes.gp5');
        const score: Score = reader.readScore();
        GpImporterTestHelper.checkNotes(score);
    });

    it('time-signatures', async () => {
        const reader = await GpImporterTestHelper.prepareImporterWithFile('guitarpro5/time-signatures.gp5');
        const score: Score = reader.readScore();
        GpImporterTestHelper.checkTimeSignatures(score);
    });

    it('dead', async () => {
        const reader = await GpImporterTestHelper.prepareImporterWithFile('guitarpro5/dead.gp5');
        const score: Score = reader.readScore();
        GpImporterTestHelper.checkDead(score);
    });

    it('grace', async () => {
        const reader = await GpImporterTestHelper.prepareImporterWithFile('guitarpro5/grace.gp5');
        const score: Score = reader.readScore();
        GpImporterTestHelper.checkGrace(score);
    });

    it('grace-chord', async () => {
        // entered in Guitar Pro 8 as one grace beat with two notes, saved as Guitar Pro 5 (grace per note)
        const reader = await GpImporterTestHelper.prepareImporterWithFile('guitarpro5/grace-chord.gp5');
        const score: Score = reader.readScore();
        const bars = score.tracks[0].staves[0].bars;

        const slideGrace = bars[0].voices[0].beats[0];
        const slideMain = bars[0].voices[0].beats[1];
        expect(slideGrace.graceType).toBe(GraceType.BeforeBeat);
        expect(slideGrace.graceSlash).toBe(true);
        expect(slideGrace.notes.map(n => n.string)).toEqual([4, 3]);
        expect(slideMain.graceType).toBe(GraceType.None);
        for (const graceNote of slideGrace.notes) {
            expect(graceNote.slideOutType).toBe(SlideOutType.Legato);
            expect(graceNote.slideTarget).toBe(slideMain.getNoteOnString(graceNote.string));
        }

        const hammerGrace = bars[1].voices[0].beats[0];
        const hammerMain = bars[1].voices[0].beats[1];
        expect(hammerGrace.graceType).toBe(GraceType.BeforeBeat);
        expect(hammerGrace.notes.length).toBe(2);
        expect(bars[1].voices[0].beats.length).toBe(2);
        for (const graceNote of hammerGrace.notes) {
            expect(graceNote.isHammerPullOrigin).toBe(true);
            expect(graceNote.hammerPullDestination).toBe(hammerMain.getNoteOnString(graceNote.string));
        }
    });

    it('grace-chord-missing-fret', async () => {
        const file = await TestPlatform.loadFile('test-data/guitarpro5/grace-chord.gp5');
        // the second note of the slide chord and of the hammer-on chord: flags, note type, dynamic, fret
        const slideNote = 1462;
        const hammerNote = 1518;
        const data = ByteBuffer.empty();
        data.write(file, 0, slideNote);
        // stored without note type and fret: flags, dynamic
        data.write(new Uint8Array([0x18, 5]), 0, 2);
        data.write(file, slideNote + 4, hammerNote - slideNote - 4);
        data.write(new Uint8Array([0x18, 5]), 0, 2);
        data.write(file, hammerNote + 4, file.length - hammerNote - 4);

        const score = GpImporterTestHelper.prepareImporterWithBytes(data.toArray()).readScore();
        const check = (s: Score) => {
            const bars = s.tracks[0].staves[0].bars;
            const slideGrace = bars[0].voices[0].beats[0].notes;
            const slideMain = bars[0].voices[0].beats[1].notes;
            expect(slideMain.length).toBe(1);
            expect(slideGrace.map(n => n.slideOutType)).toEqual([SlideOutType.Legato, SlideOutType.Legato]);
            expect(slideGrace[0].slideTarget).toBe(slideMain[0]);
            expect(slideGrace[1].slideTarget === null).toBe(true);

            const hammerGrace = bars[1].voices[0].beats[0].notes;
            const hammerMain = bars[1].voices[0].beats[1].notes;
            expect(hammerMain.length).toBe(1);
            expect(hammerGrace.map(n => n.isHammerPullOrigin)).toEqual([true, true]);
            expect(hammerGrace[0].hammerPullDestination).toBe(hammerMain[0]);
            expect(hammerGrace[1].hammerPullDestination === null).toBe(true);
            expect(hammerGrace[1].effectSlurDestination === null).toBe(true);
        };
        check(score);
        check(ScoreLoader.loadAlphaTex(new AlphaTexExporter().exportToString(score)));
    });

    it('accentuations', async () => {
        const reader = await GpImporterTestHelper.prepareImporterWithFile('guitarpro5/accentuations.gp5');
        const score: Score = reader.readScore();
        GpImporterTestHelper.checkAccentuations(score, true);
    });

    it('harmonics', async () => {
        const reader = await GpImporterTestHelper.prepareImporterWithFile('guitarpro5/harmonics.gp5');
        const score: Score = reader.readScore();
        GpImporterTestHelper.checkHarmonics(score);
    });

    it('hammer', async () => {
        const reader = await GpImporterTestHelper.prepareImporterWithFile('guitarpro5/hammer.gp5');
        const score: Score = reader.readScore();
        GpImporterTestHelper.checkHammer(score);
    });

    it('bend', async () => {
        const reader = await GpImporterTestHelper.prepareImporterWithFile('guitarpro5/bends.gp5');
        const score: Score = reader.readScore();
        GpImporterTestHelper.checkBend(score);
    });

    it('tremolo', async () => {
        const reader = await GpImporterTestHelper.prepareImporterWithFile('guitarpro5/tremolo.gp5');
        const score: Score = reader.readScore();
        GpImporterTestHelper.checkTremolo(score);
    });

    it('slides', async () => {
        const reader = await GpImporterTestHelper.prepareImporterWithFile('guitarpro5/slides.gp5');
        const score: Score = reader.readScore();
        GpImporterTestHelper.checkSlides(score);
    });

    it('vibrato', async () => {
        const reader = await GpImporterTestHelper.prepareImporterWithFile('guitarpro5/vibrato.gp5');
        const score: Score = reader.readScore();
        GpImporterTestHelper.checkVibrato(score, VibratoType.Wide);
    });

    it('trills', async () => {
        const reader = await GpImporterTestHelper.prepareImporterWithFile('guitarpro5/trills.gp5');
        const score: Score = reader.readScore();
        GpImporterTestHelper.checkTrills(score);
    });

    it('other-effects', async () => {
        const reader = await GpImporterTestHelper.prepareImporterWithFile('guitarpro5/other-effects.gp5');
        const score: Score = reader.readScore();
        GpImporterTestHelper.checkOtherEffects(score, false);
    });

    it('fingering', async () => {
        const reader = await GpImporterTestHelper.prepareImporterWithFile('guitarpro5/fingering.gp5');
        const score: Score = reader.readScore();
        GpImporterTestHelper.checkFingering(score);
    });

    it('stroke', async () => {
        const reader = await GpImporterTestHelper.prepareImporterWithFile('guitarpro5/strokes.gp5');
        const score: Score = reader.readScore();
        GpImporterTestHelper.checkStroke(score);
    });

    it('tuplets', async () => {
        const reader = await GpImporterTestHelper.prepareImporterWithFile('guitarpro5/tuplets.gp5');
        const score: Score = reader.readScore();
        GpImporterTestHelper.checkTuplets(score);
    });

    it('ranges', async () => {
        const reader = await GpImporterTestHelper.prepareImporterWithFile('guitarpro5/ranges.gp5');
        const score: Score = reader.readScore();
        GpImporterTestHelper.checkRanges(score);
    });

    it('effects', async () => {
        const reader = await GpImporterTestHelper.prepareImporterWithFile('guitarpro5/effects.gp5');
        const score: Score = reader.readScore();
        GpImporterTestHelper.checkEffects(score);
    });

    it('serenade', async () => {
        const reader = await GpImporterTestHelper.prepareImporterWithFile('guitarpro5/serenade.gp5');
        reader.readScore();
        // only Check reading
    });

    it('empty-voice-placeholder', async () => {
        // the file stores a dotted quarter on the empty beat of the empty bar
        const serenade = (await GpImporterTestHelper.prepareImporterWithFile('guitarpro5/serenade.gp5')).readScore();
        const emptyBar = serenade.tracks[3].staves[0].bars[69].voices[0];
        expect(emptyBar.isEmpty).toBe(true);
        expect(emptyBar.beats.length).toBe(1);
        expect(emptyBar.beats[0].duration).toBe(Duration.Quarter);
        expect(emptyBar.beats[0].dots).toBe(0);

        // the second voice is used in other bars
        const nightwish = (await GpImporterTestHelper.prepareImporterWithFile('guitarpro5/nightwish.gp5')).readScore();
        const staff = nightwish.tracks[10].staves[0];
        expect(staff.filledVoices.has(1)).toBe(true);
        expect(staff.bars[53].voices.length).toBe(1);
    });

    it('empty-voice-tuplet', async () => {
        // the website's Rhythm.gp5 with a triplet on the empty beat of the empty second voice in bar 1,
        // Guitar Pro 5 copies the rhythm of the previous beat to new empty beats
        const score = (
            await GpImporterTestHelper.prepareImporterWithFile('guitarpro5/empty-voice-tuplet.gp5')
        ).readScore();
        expect(score.masterBars.length).toBe(4);
        const bars = score.tracks[0].staves[0].bars;
        for (const bar of bars) {
            expect(bar.voices.length).toBe(1);
        }
        expect(bars[0].voices[0].beats.length).toBe(9);
        expect(bars[1].voices[0].beats[0].notes[0].fret).toBe(1);
    });

    it('empty-voice-mixtable', async () => {
        // 4 bars in 1/4 with a tempo change in bar 2, voice 2 filled like TuxGuitar does:
        // one empty beat which carries the mix table of the tempo change, voice 1 carries it too
        const score = (
            await GpImporterTestHelper.prepareImporterWithFile('guitarpro5/empty-voice-mixtable.gp5')
        ).readScore();
        expect(score.masterBars.length).toBe(4);
        expect(score.masterBars[1].tempoAutomations.length).toBe(1);
        expect(score.masterBars[1].tempoAutomations[0].value).toBe(90);
        const bars = score.tracks[0].staves[0].bars;
        for (let i = 0; i < bars.length; i++) {
            expect(bars[i].voices.length).toBe(1);
            expect(bars[i].voices[0].beats[0].notes[0].fret).toBe(i + 1);
        }
    });

    it('empty-voice-content', async () => {
        // the empty beat of voice 2 in bar 1 carries a chord, text, a whammy bar, a mix table with tempo 60
        // and instrument 30, and a note with a grace note. Guitar Pro never writes content on empty beats.
        const score = (
            await GpImporterTestHelper.prepareImporterWithFile('guitarpro5/empty-voice-content.gp5')
        ).readScore();
        expect(score.masterBars.length).toBe(2);
        expect(score.masterBars[0].tempoAutomations.some(a => a.value === 60)).toBe(false);
        const track = score.tracks[0];
        expect(track.playbackInfo.program).toBe(25);
        const staff = track.staves[0];
        expect(staff.chords).toBe(null);
        for (let i = 0; i < staff.bars.length; i++) {
            expect(staff.bars[i].voices.length).toBe(1);
            const frets = staff.bars[i].voices[0].beats.map(b => b.notes[0].fret);
            expect(frets).toEqual([i * 4 + 1, i * 4 + 2, i * 4 + 3, i * 4 + 4]);
        }
    });

    it('empty-voice-multiple-beats', async () => {
        // 2 bars in 4/4, voice 2 filled like TuxGuitar does: one empty quarter per time signature numerator
        const score = (
            await GpImporterTestHelper.prepareImporterWithFile('guitarpro5/empty-voice-multiple-beats.gp5')
        ).readScore();
        const bars = score.tracks[0].staves[0].bars;
        expect(bars.length).toBe(2);
        for (let i = 0; i < bars.length; i++) {
            expect(bars[i].voices.length).toBe(1);
            const frets = bars[i].voices[0].beats.map(b => b.notes[0].fret);
            expect(frets).toEqual([i * 4 + 1, i * 4 + 2, i * 4 + 3, i * 4 + 4]);
        }
    });

    it('zero-length-voices', async () => {
        // 2 bars in 4/4, the bars at the end of the file are replaced
        const file = await TestPlatform.loadFile('test-data/guitarpro5/empty-voice-multiple-beats.gp5');
        const barsStart = 1416;
        const readBars = (beatCounts: number[][]) => {
            const data = ByteBuffer.empty();
            data.write(file, 0, barsStart);
            for (const bar of beatCounts) {
                data.writeByte(0);
                for (const beatCount of bar) {
                    IOHelper.writeInt32LE(data, beatCount);
                    for (let i = 0; i < beatCount; i++) {
                        // a quarter note on the first string in fret 5
                        const beat = new Uint8Array([0, 0, 0x40, 0x20, 1, 5, 0, 0, 0]);
                        data.write(beat, 0, beat.length);
                    }
                }
            }
            const score = ScoreLoader.loadScoreFromBytes(data.toArray());
            return score.tracks[0].staves[0].bars;
        };
        const noteCounts = (bars: Bar[]) => bars.map(b => b.voices.map(v => (v.isEmpty ? 0 : v.beats.length)));

        const secondEmpty = readBars([
            [4, 4],
            [4, 0]
        ]);
        expect(noteCounts(secondEmpty)).toEqual([[4, 4], [4]]);

        const firstEmpty = readBars([
            [0, 2],
            [4, 2]
        ]);
        expect(noteCounts(firstEmpty)).toEqual([
            [0, 2],
            [4, 2]
        ]);
        expect(firstEmpty[0].voices[0].beats.length).toBe(1);

        const bothEmpty = readBars([
            [0, 0],
            [4, 2]
        ]);
        expect(noteCounts(bothEmpty)).toEqual([[0], [4, 2]]);
        expect(bothEmpty[0].voices[0].beats.length).toBe(1);
    });

    it('strings', async () => {
        const reader = await GpImporterTestHelper.prepareImporterWithFile('guitarpro5/strings.gp5');
        const score: Score = reader.readScore();
        GpImporterTestHelper.checkStrings(score);
    });

    it('key-signatures', async () => {
        const reader = await GpImporterTestHelper.prepareImporterWithFile('guitarpro5/key-signatures.gp5');
        const score: Score = reader.readScore();
        GpImporterTestHelper.checkKeySignatures(score);
    });

    it('chords', async () => {
        const reader = await GpImporterTestHelper.prepareImporterWithFile('guitarpro5/chords.gp5');
        const score: Score = reader.readScore();
        GpImporterTestHelper.checkChords(score);
    });

    it('colors', async () => {
        const reader = await GpImporterTestHelper.prepareImporterWithFile('guitarpro5/colors.gp5');
        const score: Score = reader.readScore();
        GpImporterTestHelper.checkColors(score);
    });

    it('alternate-endings-section-error', async () => {
        const reader = await GpImporterTestHelper.prepareImporterWithFile(
            'guitarpro5/alternate-endings-section-error.gp5'
        );
        const score: Score = reader.readScore();
        expect(score.masterBars.length).toBe(2);
        expect(score.masterBars[1].alternateEndings).toBe(4);
        expect(score.masterBars[1].section).toBeTruthy();
        expect(score.masterBars[1].section?.text).toBe('Outro');
    });

    it('canon', async () => {
        const reader = await GpImporterTestHelper.prepareImporterWithFile('guitarpro5/canon.gp5');
        const score: Score = reader.readScore();
        expect(score.title).toBe('Canon Rock');
        expect(score.subTitle).toBe('');
        expect(score.artist).toBe('JerryC');
        expect(score.album).toBe('');
        expect(score.words).toBe('');
        expect(score.music).toBe('JerryC');
        expect(score.copyright).toBe('');
        expect(score.tab).toBe('');
        expect(score.instructions).toBe('');
        expect(score.notices).toBe('');
        expect(score.masterBars.length).toBe(224);
        expect(score.tracks.length).toBe(9);
        expect(score.tracks[0].name).toBe('Guitar Player');
        expect(score.tracks[1].name).toBe('Low Bassy Sound');
        expect(score.tracks[2].name).toBe('High Soundy Thing');
        expect(score.tracks[3].name).toBe('Second Guitar');
        expect(score.tracks[4].name).toBe('Drums');
        expect(score.tracks[5].name).toBe('Harmonizer');
        expect(score.tracks[6].name).toBe('The clean guitar');
        expect(score.tracks[7].name).toBe('Track 8');
        expect(score.tracks[8].name).toBe('Percussion');
    });

    it('note-duration-percent', async () => {
        const otherEffects = (
            await GpImporterTestHelper.prepareImporterWithFile('guitarpro5/other-effects.gp5')
        ).readScore();
        const beats = otherEffects.tracks[0].staves[0].bars[0].voices[0].beats;
        expect(beats[0].notes[0].durationPercent).toBe(0.75);
        expect(beats[1].notes[0].durationPercent).toBe(0.5);

        const canon = (await GpImporterTestHelper.prepareImporterWithFile('guitarpro5/canon.gp5')).readScore();
        expect(canon.tracks[0].staves[0].bars[24].voices[0].beats[1].notes[0].durationPercent).toBe(0.75);
        expect(canon.tracks[2].staves[0].bars[12].voices[0].beats[1].notes[0].durationPercent).toBe(2);
        expect(canon.tracks[3].staves[0].bars[144].voices[0].beats[0].notes[0].durationPercent).toBeCloseTo(2 / 3, 12);
        expect(canon.tracks[0].staves[0].bars[24].voices[0].beats[0].notes[0].durationPercent).toBe(1);
    });

    it('percussion-grace-notes', async () => {
        const reader = await GpImporterTestHelper.prepareImporterWithFile('guitarpro5/canon.gp5');
        const score: Score = reader.readScore();
        const beats = score.tracks[4].staves[0].bars[18].voices[0].beats;

        // flam: the grace note stores the drum key as fret like the main note
        expect(beats[2].graceType).toBe(GraceType.BeforeBeat);
        expect(beats[2].notes.length).toBe(1);
        expect(beats[2].notes[0].isPercussion).toBe(true);
        expect(beats[2].notes[0].isStringed).toBe(false);
        expect(PercussionMapper.getArticulation(beats[2].notes[0])!.outputMidiNumber).toBe(38);
        expect(PercussionMapper.getArticulation(beats[3].notes[0])!.outputMidiNumber).toBe(38);
    });

    it('beat-text-lyrics', async () => {
        const settings = new Settings();
        settings.importer.beatTextAsLyrics = true;
        const reader = await GpImporterTestHelper.prepareImporterWithFile('guitarpro5/beat-text-lyrics.gp5', settings);
        const score: Score = reader.readScore();

        const expectedChunks: string[] = [
            '',
            'So',
            'close,',
            'no',
            'mat',
            'ter',
            'how_',
            '',
            'far._',
            '',
            '',
            'Could-',
            "n't",
            'be',
            'much',
            'more_',
            'from',
            'the',
            '',
            'heart._',
            '',
            '',
            '',
            '',
            'For-',
            'ev-',
            'er',
            'trust-',
            'ing',
            'who',
            'we',
            'are._',
            '',
            '',
            '',
            '',
            '',
            '',
            'And',
            'noth-',
            'ing',
            'else_',
            '',
            'mat-',
            'ters._',
            '',
            ''
        ];

        const staff = score.tracks[0].staves[0];
        expect(staff.lyrics!.length).toBe(1);
        const verse = staff.lyrics![0];
        let beat: Beat | null = staff.bars[0].voices[0].beats[0];
        const actualChunks: string[] = [];
        while (beat != null) {
            // the connector of the syllable, written here as in the beat text
            let suffix = '';
            switch (verse.getConnectorAt(beat)) {
                case LyricsConnector.Hyphen:
                    suffix = '-';
                    break;
                case LyricsConnector.Extender:
                    suffix = '_';
                    break;
            }
            actualChunks.push(verse.getSyllableAt(beat) + suffix);
            beat = beat.nextBeat;
        }

        expect(actualChunks.join(';')).toBe(expectedChunks.join(';'));
        expect(verse.text).toContain("Could-n't be");
    });

    it('layout-configuration', async () => {
        const track1 = (
            await GpImporterTestHelper.prepareImporterWithFile('guitarpro5/layout-configuration-multi-track-1.gp5')
        ).readScore();
        const track2 = (
            await GpImporterTestHelper.prepareImporterWithFile('guitarpro5/layout-configuration-multi-track-2.gp5')
        ).readScore();
        const trackAll = (
            await GpImporterTestHelper.prepareImporterWithFile('guitarpro5/layout-configuration-multi-track-all.gp5')
        ).readScore();
        const track1And3 = (
            await GpImporterTestHelper.prepareImporterWithFile('guitarpro5/layout-configuration-multi-track-1-3.gp5')
        ).readScore();

        GpImporterTestHelper.checkMultiTrackLayoutConfiguration(track1, track2, trackAll, track1And3);
    });

    it('hide-tuning', async () => {
        const score = (await GpImporterTestHelper.prepareImporterWithFile('guitarpro5/hide-tuning.gp5')).readScore();

        expect(score.stylesheet.perTrackDisplayTuning).toBeTruthy();
        expect(score.stylesheet.perTrackDisplayTuning!.has(0)).toBe(true);
        expect(score.stylesheet.perTrackDisplayTuning!.get(0)).toBe(false);

        expect(score.stylesheet.perTrackDisplayTuning!.has(1)).toBe(true);
        expect(score.stylesheet.perTrackDisplayTuning!.get(1)).toBe(true);
    });

    it('staves', async () => {
        const score = (await GpImporterTestHelper.prepareImporterWithFile('guitarpro5/staves.gp5')).readScore();

        expect(score.tracks[0].staves[0].showNumbered).toBe(false);
        expect(score.tracks[0].staves[0].showSlash).toBe(false);
        expect(score.tracks[0].staves[0].showTablature).toBe(true);
        expect(score.tracks[0].staves[0].showStandardNotation).toBe(true);

        expect(score.tracks[1].staves[0].showNumbered).toBe(false);
        expect(score.tracks[1].staves[0].showSlash).toBe(false);
        expect(score.tracks[1].staves[0].showTablature).toBe(false);
        expect(score.tracks[1].staves[0].showStandardNotation).toBe(true);

        expect(score.tracks[2].staves[0].showNumbered).toBe(false);
        expect(score.tracks[2].staves[0].showSlash).toBe(false);
        expect(score.tracks[2].staves[0].showTablature).toBe(true);
        expect(score.tracks[2].staves[0].showStandardNotation).toBe(false);
    });

    it('hide-diagram', async () => {
        const score = (await GpImporterTestHelper.prepareImporterWithFile('guitarpro5/hide-diagrams.gp5')).readScore();

        expect(score.stylesheet.perTrackChordDiagramsOnTop).toBeTruthy();
        expect(score.stylesheet.perTrackChordDiagramsOnTop!.has(0)).toBe(true);
        expect(score.stylesheet.perTrackChordDiagramsOnTop!.get(0)).toBe(false);

        expect(score.stylesheet.perTrackChordDiagramsOnTop!.has(1)).toBe(true);
        expect(score.stylesheet.perTrackChordDiagramsOnTop!.get(1)).toBe(true);
    });

    it('directions', async () => {
        const score = (await GpImporterTestHelper.prepareImporterWithFile('guitarpro5/directions.gp5')).readScore();

        // order just top down as in GP5, every direction on one bar.
        const expectedDirections = [
            Direction.TargetCoda,
            Direction.TargetDoubleCoda,
            Direction.TargetSegno,
            Direction.TargetSegnoSegno,
            Direction.TargetFine,

            Direction.JumpDaCapo,
            Direction.JumpDaCapoAlCoda,
            Direction.JumpDaCapoAlDoubleCoda,
            Direction.JumpDaCapoAlFine,

            Direction.JumpDalSegno,
            Direction.JumpDalSegnoSegno,

            Direction.JumpDalSegnoAlCoda,
            Direction.JumpDalSegnoAlDoubleCoda,

            Direction.JumpDalSegnoSegnoAlCoda,
            Direction.JumpDalSegnoSegnoAlDoubleCoda,

            Direction.JumpDalSegnoAlFine,
            Direction.JumpDalSegnoSegnoAlFine,

            Direction.JumpDaCoda,
            Direction.JumpDaDoubleCoda
        ];

        for (let i = 0; i < expectedDirections.length; i++) {
            expect(score.masterBars[i].directions).toBeTruthy();
            expect(score.masterBars[i].directions!.has(expectedDirections[i])).toBe(true);
        }
    });

    it('beaming-mode', async () => {
        const score = (await GpImporterTestHelper.prepareImporterWithFile('guitarpro5/beaming-mode.gp5')).readScore();

        // auto
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[0].beamingMode).toBe(BeatBeamingMode.Auto);
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[0].invertBeamDirection).toBe(false);
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[0].preferredBeamDirection).not.toBeTruthy();

        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[1].beamingMode).toBe(BeatBeamingMode.Auto);
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[1].invertBeamDirection).toBe(false);
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[1].preferredBeamDirection).not.toBeTruthy();

        // force
        expect(score.tracks[0].staves[0].bars[1].voices[0].beats[0].beamingMode).toBe(
            BeatBeamingMode.Auto // already has beam, no need to force
        );
        expect(score.tracks[0].staves[0].bars[1].voices[0].beats[0].invertBeamDirection).toBe(false);
        expect(score.tracks[0].staves[0].bars[1].voices[0].beats[0].preferredBeamDirection).not.toBeTruthy();

        expect(score.tracks[0].staves[0].bars[1].voices[0].beats[1].beamingMode).toBe(
            BeatBeamingMode.ForceMergeWithNext
        );
        expect(score.tracks[0].staves[0].bars[1].voices[0].beats[1].invertBeamDirection).toBe(false);
        expect(score.tracks[0].staves[0].bars[1].voices[0].beats[1].preferredBeamDirection).not.toBeTruthy();

        expect(score.tracks[0].staves[0].bars[1].voices[0].beats[2].beamingMode).toBe(
            BeatBeamingMode.Auto // already has beam, no need to force
        );
        expect(score.tracks[0].staves[0].bars[1].voices[0].beats[2].invertBeamDirection).toBe(false);
        expect(score.tracks[0].staves[0].bars[1].voices[0].beats[2].preferredBeamDirection).not.toBeTruthy();

        expect(score.tracks[0].staves[0].bars[1].voices[0].beats[3].beamingMode).toBe(BeatBeamingMode.Auto);
        expect(score.tracks[0].staves[0].bars[1].voices[0].beats[3].invertBeamDirection).toBe(false);
        expect(score.tracks[0].staves[0].bars[1].voices[0].beats[3].preferredBeamDirection).not.toBeTruthy();

        // break
        expect(score.tracks[0].staves[0].bars[2].voices[0].beats[0].beamingMode).toBe(BeatBeamingMode.ForceSplitToNext);
        expect(score.tracks[0].staves[0].bars[2].voices[0].beats[0].invertBeamDirection).toBe(false);
        expect(score.tracks[0].staves[0].bars[2].voices[0].beats[0].preferredBeamDirection).not.toBeTruthy();

        expect(score.tracks[0].staves[0].bars[2].voices[0].beats[1].beamingMode).toBe(
            BeatBeamingMode.Auto // already has no beam, no need to break
        );
        expect(score.tracks[0].staves[0].bars[2].voices[0].beats[1].invertBeamDirection).toBe(false);
        expect(score.tracks[0].staves[0].bars[2].voices[0].beats[1].preferredBeamDirection).not.toBeTruthy();

        expect(score.tracks[0].staves[0].bars[2].voices[0].beats[2].beamingMode).toBe(BeatBeamingMode.ForceSplitToNext);
        expect(score.tracks[0].staves[0].bars[2].voices[0].beats[2].invertBeamDirection).toBe(false);
        expect(score.tracks[0].staves[0].bars[2].voices[0].beats[2].preferredBeamDirection).not.toBeTruthy();

        expect(score.tracks[0].staves[0].bars[2].voices[0].beats[3].beamingMode).toBe(BeatBeamingMode.Auto);
        expect(score.tracks[0].staves[0].bars[2].voices[0].beats[3].invertBeamDirection).toBe(false);
        expect(score.tracks[0].staves[0].bars[2].voices[0].beats[3].preferredBeamDirection).not.toBeTruthy();

        // break secondary
        expect(score.tracks[0].staves[0].bars[3].voices[0].beats[0].beamingMode).toBe(
            BeatBeamingMode.ForceSplitOnSecondaryToNext
        );
        expect(score.tracks[0].staves[0].bars[3].voices[0].beats[0].invertBeamDirection).toBe(false);
        expect(score.tracks[0].staves[0].bars[3].voices[0].beats[0].preferredBeamDirection).not.toBeTruthy();

        expect(score.tracks[0].staves[0].bars[3].voices[0].beats[1].beamingMode).toBe(BeatBeamingMode.Auto);
        expect(score.tracks[0].staves[0].bars[3].voices[0].beats[1].invertBeamDirection).toBe(false);
        expect(score.tracks[0].staves[0].bars[3].voices[0].beats[1].preferredBeamDirection).not.toBeTruthy();

        expect(score.tracks[0].staves[0].bars[3].voices[0].beats[2].beamingMode).toBe(BeatBeamingMode.Auto);
        expect(score.tracks[0].staves[0].bars[3].voices[0].beats[2].invertBeamDirection).toBe(false);
        expect(score.tracks[0].staves[0].bars[3].voices[0].beats[2].preferredBeamDirection).not.toBeTruthy();

        // invert to down
        expect(score.tracks[0].staves[0].bars[4].voices[0].beats[0].beamingMode).toBe(BeatBeamingMode.Auto);
        expect(score.tracks[0].staves[0].bars[4].voices[0].beats[0].invertBeamDirection).toBe(false);
        expect(score.tracks[0].staves[0].bars[4].voices[0].beats[0].preferredBeamDirection).toBe(BeamDirection.Down);

        // invert to up
        expect(score.tracks[0].staves[0].bars[5].voices[0].beats[0].beamingMode).toBe(BeatBeamingMode.Auto);
        expect(score.tracks[0].staves[0].bars[5].voices[0].beats[0].invertBeamDirection).toBe(false);
        expect(score.tracks[0].staves[0].bars[5].voices[0].beats[0].preferredBeamDirection).toBe(BeamDirection.Up);
    });

    it('ottavia', async () => {
        const score = (await GpImporterTestHelper.prepareImporterWithFile('guitarpro5/ottavia.gp5')).readScore();

        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[0].ottava).toBe(Ottavia._8va);
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[1].ottava).toBe(Ottavia._8vb);
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[2].ottava).toBe(Ottavia._15ma);
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[3].ottava).toBe(Ottavia._15mb);
        expect(score.tracks[0].staves[0].bars[1].voices[0].beats[0].ottava).toBe(Ottavia.Regular);
    });

    it('wah-wah', async () => {
        const score = (await GpImporterTestHelper.prepareImporterWithFile('guitarpro5/wah-wah.gp5')).readScore();

        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[0].wahPedal).toBe(WahPedal.None);
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[1].wahPedal).toBe(WahPedal.Open);
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[2].wahPedal).toBe(WahPedal.Closed);
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[3].wahPedal).toBe(WahPedal.Open);
        expect(score.tracks[0].staves[0].bars[1].voices[0].beats[0].wahPedal).toBe(WahPedal.Closed);
        expect(score.tracks[0].staves[0].bars[1].voices[0].beats[1].wahPedal).toBe(WahPedal.None);
    });

    it('wah-wah-positions', async () => {
        const data = await TestPlatform.loadFile('test-data/guitarpro5/wah-wah.gp5');
        // the pedal positions of the second and third beat, Guitar Pro 5 shows 50 as open and 51 as closed
        expect(data[1542]).toBe(0);
        expect(data[1595]).toBe(100);
        data[1542] = 50;
        data[1595] = 51;
        const score = GpImporterTestHelper.prepareImporterWithBytes(data).readScore();
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[1].wahPedal).toBe(WahPedal.Open);
        expect(score.tracks[0].staves[0].bars[0].voices[0].beats[2].wahPedal).toBe(WahPedal.Closed);
    });

    it('header-footer', async () => {
        const score = (await GpImporterTestHelper.prepareImporterWithFile('guitarpro5/header-footer.gp5')).readScore();

        expect(score.style).toBeTruthy();

        expect(score.style!.headerAndFooter.has(ScoreSubElement.Title)).toBe(true);
        expect(score.style!.headerAndFooter.get(ScoreSubElement.Title)!.template).toBe('Title: %TITLE%');
        expect(score.style!.headerAndFooter.get(ScoreSubElement.Title)!.isVisible).toBe(false);
        expect(score.style!.headerAndFooter.get(ScoreSubElement.Title)!.textAlign).toBe(TextAlign.Center);

        expect(score.style!.headerAndFooter.has(ScoreSubElement.SubTitle)).toBe(true);
        expect(score.style!.headerAndFooter.get(ScoreSubElement.SubTitle)!.template).toBe('Subtitle: %SUBTITLE%');
        expect(score.style!.headerAndFooter.get(ScoreSubElement.SubTitle)!.isVisible).toBe(true);
        expect(score.style!.headerAndFooter.get(ScoreSubElement.SubTitle)!.textAlign).toBe(TextAlign.Center);

        expect(score.style!.headerAndFooter.has(ScoreSubElement.Artist)).toBe(true);
        expect(score.style!.headerAndFooter.get(ScoreSubElement.Artist)!.template).toBe('Artist: %ARTIST%');
        expect(score.style!.headerAndFooter.get(ScoreSubElement.Artist)!.isVisible).toBe(false);
        expect(score.style!.headerAndFooter.get(ScoreSubElement.Artist)!.textAlign).toBe(TextAlign.Center);

        expect(score.style!.headerAndFooter.has(ScoreSubElement.Album)).toBe(true);
        expect(score.style!.headerAndFooter.get(ScoreSubElement.Album)!.template).toBe('Album: %ALBUM%');
        expect(score.style!.headerAndFooter.get(ScoreSubElement.Album)!.isVisible).toBe(true);
        expect(score.style!.headerAndFooter.get(ScoreSubElement.Album)!.textAlign).toBe(TextAlign.Center);

        expect(score.style!.headerAndFooter.has(ScoreSubElement.Words)).toBe(true);
        expect(score.style!.headerAndFooter.get(ScoreSubElement.Words)!.template).toBe('Words: %WORDS%');
        expect(score.style!.headerAndFooter.get(ScoreSubElement.Words)!.isVisible).toBe(false);
        expect(score.style!.headerAndFooter.get(ScoreSubElement.Words)!.textAlign).toBe(TextAlign.Left);

        expect(score.style!.headerAndFooter.has(ScoreSubElement.Music)).toBe(true);
        expect(score.style!.headerAndFooter.get(ScoreSubElement.Music)!.template).toBe('Music: %MUSIC%');
        expect(score.style!.headerAndFooter.get(ScoreSubElement.Music)!.isVisible).toBe(true);
        expect(score.style!.headerAndFooter.get(ScoreSubElement.Music)!.textAlign).toBe(TextAlign.Right);

        expect(score.style!.headerAndFooter.has(ScoreSubElement.WordsAndMusic)).toBe(true);
        expect(score.style!.headerAndFooter.get(ScoreSubElement.WordsAndMusic)!.template).toBe(
            'Words & Music: %WORDSMUSIC%'
        );
        expect(score.style!.headerAndFooter.get(ScoreSubElement.WordsAndMusic)!.isVisible).toBe(false);
        expect(score.style!.headerAndFooter.get(ScoreSubElement.WordsAndMusic)!.textAlign).toBe(TextAlign.Right);

        expect(score.style!.headerAndFooter.has(ScoreSubElement.Transcriber)).toBe(false);

        expect(score.style!.headerAndFooter.has(ScoreSubElement.Copyright)).toBe(true);
        expect(score.style!.headerAndFooter.get(ScoreSubElement.Copyright)!.template).toBe('Copyright: %COPYRIGHT%');
        expect(score.style!.headerAndFooter.get(ScoreSubElement.Copyright)!.isVisible).toBe(true);
        expect(score.style!.headerAndFooter.get(ScoreSubElement.Copyright)!.textAlign).toBe(TextAlign.Center);

        expect(score.style!.headerAndFooter.has(ScoreSubElement.CopyrightSecondLine)).toBe(true);
        expect(score.style!.headerAndFooter.get(ScoreSubElement.CopyrightSecondLine)!.template).toBe('Copyright2');
        expect(score.style!.headerAndFooter.get(ScoreSubElement.CopyrightSecondLine)!.isVisible).toBe(true);
        expect(score.style!.headerAndFooter.get(ScoreSubElement.CopyrightSecondLine)!.textAlign).toBe(TextAlign.Center);
    });

    it('bank', async () => {
        const score = (await GpImporterTestHelper.prepareImporterWithFile('guitarpro5/bank.gp5')).readScore();

        expect(score.tracks[0].playbackInfo.program).toBe(25);
        expect(score.tracks[0].playbackInfo.bank).toBe(0);

        expect(score.tracks[1].playbackInfo.program).toBe(25);
        expect(score.tracks[1].playbackInfo.bank).toBe(77);
    });

    it('out-of-range-midi-port-and-channel', async () => {
        const original = await TestPlatform.loadFile('test-data/guitarpro5/score-info.gp5');

        // int32 port and channel of the first track header
        const portOffset = 1452;

        const variants: [number, number][] = [
            [0, 1],
            [5, 1],
            [1, 0],
            [1, 17]
        ];
        for (const [port, channel] of variants) {
            const data = new Uint8Array(original.length);
            data.set(original, 0);
            // little-endian int32 values below 256
            for (let i = 0; i < 8; i++) {
                data[portOffset + i] = 0;
            }
            data[portOffset] = port;
            data[portOffset + 4] = channel;

            const score = GpImporterTestHelper.prepareImporterWithBytes(data).readScore();
            expect(score.tracks.length).toBe(2);
            expect(score.tracks[0].playbackInfo.volume).toBe(15);
            expect(score.tracks[0].playbackInfo.balance).toBe(8);
            expect(score.tracks[0].playbackInfo.program).toBe(0);
            expect(score.tracks[1].playbackInfo.program).toBe(25);
        }
    });

    it('drum-tablature-follows-staff-flags', async () => {
        // Guitar Pro shows the drum tablature of this file, its staff flags enable it
        const score = (await GpImporterTestHelper.prepareImporterWithFile('guitarpro5/percussion-all.gp5')).readScore();
        expect(score.tracks[0].staves[0].isPercussion).toBe(true);
        expect(score.tracks[0].staves[0].showTablature).toBe(true);
    });

    it('tuning-bass-clef', async () => {
        const score = (await GpImporterTestHelper.prepareImporterWithFile('guitarpro5/bass-tuning.gp5')).readScore();
        expect(score.tracks[0].staves[0].bars[0].clef).toBe(Clef.G2);
        expect(score.tracks[1].staves[0].bars[0].clef).toBe(Clef.F4);
        expect(score.tracks[2].staves[0].bars[0].clef).toBe(Clef.F4);
        expect(score.tracks[3].staves[0].bars[0].clef).toBe(Clef.F4);
    });

    it('percusson', async () => {
        const score = (await GpImporterTestHelper.prepareImporterWithFile('guitarpro5/percussion-all.gp5')).readScore();

        let beat: Beat | null = score.tracks[0].staves[0].bars[0].voices[0].beats[0];

        while (beat) {
            if (beat.notes.length === 1) {
                const articulationName = PercussionMapper.getArticulationName(beat.notes[0]);
                const hasArticulation = PercussionMapper.instrumentArticulationNames.has(articulationName);
                expect(hasArticulation).toBe(true);
                beat = beat.nextBeat;
            }
        }
    });

    it('percussion-unknown-keys', async () => {
        const file = await TestPlatform.loadFile('test-data/guitarpro5/percussion-all.gp5');
        // the notes of the first bar take 9 bytes each: flags, note type, key, flags, then the next beat
        const firstNote = 1506;
        const data = ByteBuffer.empty();
        data.write(file, 0, firstNote);
        // key 0, then key 20 with a grace note of key 0
        data.write(new Uint8Array([0x20, 1, 0, 0, 0, 0, 0, 0, 0x40]), 0, 9);
        data.write(new Uint8Array([0x28, 1, 20, 0, 0x10, 0, 0, 6, 0, 1, 0, 0, 0, 0, 0, 0x40]), 0, 16);
        // two notes tied to key 20 with the keys 0 and 30 stored
        data.write(new Uint8Array([0x20, 2, 0, 0, 0, 0, 0, 0, 0x40]), 0, 9);
        data.write(new Uint8Array([0x20, 2, 30, 0]), 0, 4);
        data.write(file, firstNote + 31, file.length - firstNote - 31);

        const score = GpImporterTestHelper.prepareImporterWithBytes(data.toArray()).readScore();
        const readNotes = (s: Score) => s.tracks[0].staves[0].bars[0].voices[0].beats.map(b => b.notes[0]);
        const check = (s: Score) => {
            const notes = readNotes(s);
            expect(notes.map(n => n.getPercussionArticulation()!.outputMidiNumber)).toEqual([0, 0, 20, 20, 20]);
            expect(notes.map(n => n.getPercussionArticulation()!.id)).toEqual([0, 0, 20, 20, 20]);
            // Guitar Pro 5 draws them with a normal note head
            expect(notes.map(n => n.getPercussionArticulation()!.noteHeadDefault)).toEqual([
                MusicFontSymbol.NoteheadBlack,
                MusicFontSymbol.NoteheadBlack,
                MusicFontSymbol.NoteheadBlack,
                MusicFontSymbol.NoteheadBlack,
                MusicFontSymbol.NoteheadBlack
            ]);
            expect(notes.map(n => n.isTieDestination)).toEqual([false, false, false, true, true]);
            // on the middle line
            expect(notes.map(n => n.getPercussionArticulation()!.staffLine)).toEqual([4, 4, 4, 4, 4]);
        };
        check(score);
        expect(readNotes(score)[1].beat.graceType).toBe(GraceType.BeforeBeat);

        const handler = new FlatMidiEventGenerator();
        new MidiFileGenerator(score, null, handler).generate();
        const keys: number[] = [];
        for (const event of handler.midiEvents) {
            if (event instanceof FlatNoteEvent && event.tick < 3 * MidiUtils.QuarterTime) {
                keys.push(event.key);
            }
        }
        expect(keys).toEqual([0, 0, 20]);

        check(ScoreLoader.loadScoreFromBytes(new Gp7Exporter().export(score)));

        const tex = new AlphaTexExporter().exportToString(score);
        const texScore = ScoreLoader.loadAlphaTex(tex);
        expect(readNotes(texScore).length).toBe(5);
    });

    it('percussion-ties', async () => {
        const file = await TestPlatform.loadFile('test-data/guitarpro5/percussion-all.gp5');
        // the notes of the first bar take 9 bytes each: flags, note type, key, flags, then the next beat
        const firstNote = 1506;
        const data = ByteBuffer.empty();
        data.write(file, 0, firstNote);
        // a snare, two notes tied to it with the keys 0 and 42 stored, and a hi-hat
        data.write(new Uint8Array([0x20, 1, 38, 0, 0, 0, 0, 0, 0x40]), 0, 9);
        data.write(new Uint8Array([0x20, 2, 0, 0, 0, 0, 0, 0, 0x40]), 0, 9);
        data.write(new Uint8Array([0x20, 2, 42, 0, 0, 0, 0, 0, 0x40]), 0, 9);
        data.write(new Uint8Array([0x20, 1, 42, 0]), 0, 4);
        data.write(file, firstNote + 31, file.length - firstNote - 31);

        const score = GpImporterTestHelper.prepareImporterWithBytes(data.toArray()).readScore();
        const check = (s: Score) => {
            const notes = s.tracks[0].staves[0].bars[0].voices[0].beats.map(b => b.notes[0]);
            expect(notes.map(n => n.getPercussionArticulation()!.id)).toEqual([38, 38, 38, 42]);
            expect(notes.map(n => n.isTieDestination)).toEqual([false, true, true, false]);
            expect(notes[1].tieOrigin).toBe(notes[0]);
            expect(notes[2].tieOrigin).toBe(notes[1]);
        };
        check(score);
        check(ScoreLoader.loadScoreFromBytes(new Gp7Exporter().export(score)));
        check(ScoreLoader.loadAlphaTex(new AlphaTexExporter().exportToString(score)));

        // the snare is held, the tied notes are no new hits
        const handler = new FlatMidiEventGenerator();
        new MidiFileGenerator(score, null, handler).generate();
        const hits: string[] = [];
        for (const event of handler.midiEvents) {
            if (event instanceof FlatNoteEvent && event.tick < 4 * MidiUtils.QuarterTime) {
                hits.push(`${event.key}@${event.tick}+${event.length}`);
            }
        }
        expect(hits).toEqual(['38@0+2880', '42@2880+960']);
    });

    it('percussion-ties-without-origin', async () => {
        const file = await TestPlatform.loadFile('test-data/guitarpro5/percussion-all.gp5');
        // the notes of the first bar take 9 bytes each: flags, note type, key, flags, then the next beat
        const firstNote = 1506;
        const data = ByteBuffer.empty();
        data.write(file, 0, firstNote);
        // two tied notes without a drum before them, a snare and a hi-hat
        data.write(new Uint8Array([0x20, 2, 0, 0, 0, 0, 0, 0, 0x40]), 0, 9);
        data.write(new Uint8Array([0x20, 2, 0, 0, 0, 0, 0, 0, 0x40]), 0, 9);
        data.write(new Uint8Array([0x20, 1, 38, 0, 0, 0, 0, 0, 0x40]), 0, 9);
        data.write(new Uint8Array([0x20, 1, 42, 0]), 0, 4);
        data.write(file, firstNote + 31, file.length - firstNote - 31);

        const score = GpImporterTestHelper.prepareImporterWithBytes(data.toArray()).readScore();
        // Guitar Pro plays nothing and draws no note heads for them
        const notes = score.tracks[0].staves[0].bars[0].voices[0].beats.map(b => b.notes[0]);
        expect(notes.map(n => n.isTieDestination)).toEqual([false, false, false, false]);
        expect(notes.map(n => n.isVisible)).toEqual([false, false, true, true]);

        const handler = new FlatMidiEventGenerator();
        new MidiFileGenerator(score, null, handler).generate();
        const hits: string[] = [];
        for (const event of handler.midiEvents) {
            if (event instanceof FlatNoteEvent && event.tick < 4 * MidiUtils.QuarterTime) {
                hits.push(`${event.key}@${event.tick}+${event.length}`);
            }
        }
        expect(hits).toEqual(['38@1920+960', '42@2880+960']);
    });

    it('chord-name-overflow', async () => {
        // GP5 file with a chord name length byte that exceeds the 21-byte field
        // (length=32). Pre-fix, gpReadStringByteLength consumed the full 32 bytes,
        // mis-aligning the stream and triggering an unbounded readBend loop.
        const score = (
            await GpImporterTestHelper.prepareImporterWithFile('guitarpro5/chord-name-overflow.gp5')
        ).readScore();
        expect(score.tracks.length).toBe(1);
        expect(score.masterBars.length).toBe(193);
    });

    it('gpReadStringByteLength caps consumption at field width', () => {
        const sentinelByte = 0xca;
        const fieldSize = 21;
        const overlongHint = 32;

        const raw = new Uint8Array(fieldSize + 2);
        raw[0] = overlongHint;
        for (let i = 0; i < fieldSize; i++) {
            raw[i + 1] = 0x41;
        }
        raw[fieldSize + 1] = sentinelByte;

        const buffer = ByteBuffer.fromBuffer(raw);

        const result = GpBinaryHelpers.gpReadStringByteLength(buffer, fieldSize, 'utf-8');
        expect(result).toBe('A'.repeat(fieldSize));
        expect(buffer.position).toBe(1 + fieldSize);
        expect(buffer.readByte()).toBe(sentinelByte);
    });

    describe('corrupt', () => {
        async function corruptTest(intToWrite: number, offset: number, expectedOverflowLabel: string) {
            const buffer = await TestPlatform.loadFile(`test-data/corrupt/healthy.gp5`);

            buffer[offset + 0] = (intToWrite >> 0) & 0xff;
            buffer[offset + 1] = (intToWrite >> 8) & 0xff;
            buffer[offset + 2] = (intToWrite >> 16) & 0xff;
            buffer[offset + 3] = (intToWrite >> 24) & 0xff;

            const importer = GpImporterTestHelper.prepareImporterWithBytes(buffer, new Settings());

            try {
                importer.readScore();
                throw new Error('Expected readScore to fail with an OverflowError');
            } catch (e) {
                if (e instanceof OverflowError) {
                    expect((e as OverflowError).message).toContain(expectedOverflowLabel);
                    return;
                }
                throw e;
            }
        }

        it('max-bar-count', async () => await corruptTest(5000, 1235, 'bar count'));

        it('max-track-count', async () => await corruptTest(300, 1239, 'track count'));

        it('notice-lines-count', async () => await corruptTest(5000, 82, 'notice line count'));

        it('beat-count', async () => await corruptTest(200, 1460, 'beat count'));

        it('tremolo-count', async () => await corruptTest(500, 1584, 'tremolo bar point count'));

        it('bend-count', async () => await corruptTest(500, 1479, 'note bend point count'));
        it('eof', async () => {
            let buffer = await TestPlatform.loadFile(`test-data/corrupt/healthy.gp5`);

            buffer = buffer.slice(0, buffer.length / 2);

            const importer = GpImporterTestHelper.prepareImporterWithBytes(buffer, new Settings());

            expect(() => importer.readScore()).toThrow(EndOfReaderError);
        });
    });

    it('harmonic-types', async () => {
        const reader = await GpImporterTestHelper.prepareImporterWithFile('guitarpro5/harmonic-types.gp5');
        const score = reader.readScore();
        const b0 = score.tracks[0].staves[0].bars[0].voices[0].beats[0];
        expect(b0.notes[0].harmonicType).toBe(HarmonicType.Natural);
        expect(b0.notes[0].harmonicValue).toBe(12);

        const b1 = score.tracks[0].staves[0].bars[0].voices[0].beats[1];
        expect(b1.notes[0].harmonicType).toBe(HarmonicType.Artificial);
        expect(b1.notes[0].harmonicValue).toBe(17);

        const b2 = score.tracks[0].staves[0].bars[0].voices[0].beats[2];
        expect(b2.notes[0].harmonicType).toBe(HarmonicType.Tap);
        expect(b2.notes[0].harmonicValue).toBe(12);

        const b3 = score.tracks[0].staves[0].bars[0].voices[0].beats[3];
        expect(b3.notes[0].harmonicType).toBe(HarmonicType.Pinch);
        expect(b3.notes[0].harmonicValue).toBe(12);

        const b4 = score.tracks[0].staves[0].bars[1].voices[0].beats[0];
        expect(b4.notes[0].harmonicType).toBe(HarmonicType.Semi);
        expect(b4.notes[0].harmonicValue).toBe(12);
    });
});

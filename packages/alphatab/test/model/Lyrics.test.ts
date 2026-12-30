import { describe, expect, it } from 'vitest';
import { GpxImporter } from '@coderline/alphatab/importer/GpxImporter';
import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { ByteBuffer } from '@coderline/alphatab/io/ByteBuffer';
import type { Beat } from '@coderline/alphatab/model/Beat';
import { JsonConverter } from '@coderline/alphatab/model/JsonConverter';
import { Lyrics } from '@coderline/alphatab/model/Lyrics';
import { LyricsConnector } from '@coderline/alphatab/model/LyricsConnector';
import type { Score } from '@coderline/alphatab/model/Score';
import { NotationMode } from '@coderline/alphatab/NotationSettings';
import { Settings } from '@coderline/alphatab/Settings';
import { TestPlatform } from 'test/TestPlatform';

describe('LyricsTests', () => {
    it('counts only syllables with text after each edit', () => {
        const verse = new Lyrics();
        expect(verse.textSyllableCount).toBe(0);
        verse.text = 'One_ _ two  three';
        expect(verse.syllableCount).toBe(5);
        expect(verse.textSyllableCount).toBe(3);
        verse.setSyllable(2, 'other');
        expect(verse.textSyllableCount).toBe(3);
        verse.setSyllable(0, '');
        expect(verse.textSyllableCount).toBe(2);
        verse.setSyllable(7, 'last');
        expect(verse.textSyllableCount).toBe(3);
        verse.insertSyllables(2, 3);
        expect(verse.textSyllableCount).toBe(3);
        verse.removeSyllables(3, 5);
        expect(verse.textSyllableCount).toBe(1);
        verse.finish(true);
        expect(verse.textSyllableCount).toBe(1);
        verse.text = '';
        expect(verse.textSyllableCount).toBe(0);
        const staff = ScoreLoader.loadAlphaTex(':4 C4 D4 E4 F4').tracks[0].staves[0];
        const beats = staff.bars[0].voices[0].beats;
        verse.setSyllableAt(beats[0], 'first');
        expect(verse.textSyllableCount).toBe(1);
        verse.setChunkAt(beats[1], 'next-');
        expect(verse.textSyllableCount).toBe(2);
        verse.setChunkAt(beats[0], '_');
        expect(verse.textSyllableCount).toBe(1);
    });

    async function loadLyricsTemplateFile(): Promise<Score> {
        const path: string = 'test-data/lyrics/template.gpx';
        const data = await TestPlatform.loadFile(path);
        const buffer: ByteBuffer = ByteBuffer.fromBuffer(data);
        const importer: GpxImporter = new GpxImporter();
        importer.init(buffer, new Settings());
        return importer.readScore();
    }

    function verse(text: string): Lyrics {
        const lyrics = new Lyrics();
        lyrics.text = text;
        return lyrics;
    }

    /**
     * The syllables as `text/connector`.
     */
    function syllables(lyrics: Lyrics): string[] {
        const result: string[] = [];
        for (let i = 0; i < lyrics.syllableCount; i++) {
            result.push(`${lyrics.getSyllable(i)}/${lyrics.getConnector(i) as number}`);
        }
        return result;
    }

    function testLyrics(text: string, chunks: string[]): void {
        const lyrics: Lyrics = new Lyrics();
        lyrics.text = text;
        lyrics.finish();
        expect(lyrics.chunks.join(',')).toBe(chunks.join(','));
    }

    /**
     * The lyrics of one verse on every beat of the first voice of the first staff, '' for beats without.
     */
    function beatLyrics(score: Score, verseIndex: number): string[] {
        const result: string[] = [];
        let beat: Beat | null = score.tracks[0].staves[0].bars[0].voices[0].beats[0];
        while (beat) {
            const lyrics = beat.lyrics;
            result.push(lyrics !== null && verseIndex < lyrics.length ? lyrics[verseIndex] : '');
            beat = beat.nextBeat;
        }
        return result;
    }

    function canonical(texts: string[], connectors: LyricsConnector[]): string {
        const lyrics = new Lyrics();
        for (let i = 0; i < texts.length; i++) {
            lyrics.setSyllable(i, texts[i], connectors[i]);
        }
        return lyrics.text;
    }

    /**
     * A deterministic pseudo random number in `[0, max)`, advancing the seed in `state[0]`.
     */
    function nextRandom(state: number[], max: number): number {
        state[0] = (state[0] * 16807) % 2147483647;
        return Math.floor((state[0] / 2147483647) * max);
    }

    function child(map: unknown, key: string, index: number): Map<string, unknown> {
        return ((map as Map<string, unknown>).get(key) as unknown[])[index] as Map<string, unknown>;
    }

    describe('shims', () => {
        it('apply-single-line-first-bar', async () => {
            const score = await loadLyricsTemplateFile();
            const lyrics = new Lyrics();
            lyrics.text = 'AAA BBB CCC DDD EEE';
            lyrics.startBar = 0;
            score.tracks[0].applyLyrics([lyrics]);

            const beats = score.tracks[0].staves[0].bars[0].voices[0].beats;
            expect(score.tracks[0].staves[0].lyrics![0]).toBe(lyrics);
            expect(beats[0].lyrics).toEqual(['AAA']);
            expect(beats[1].lyrics).toEqual(['BBB']);
            expect(beats[2].lyrics).not.toBeTruthy();
            expect(beats[3].lyrics).toEqual(['CCC']);
            expect(beatLyrics(score, 0).filter(l => l.length > 0)).toEqual(['AAA', 'BBB', 'CCC', 'DDD', 'EEE']);
        });

        it('apply-single-line-bar-offset', async () => {
            const score = await loadLyricsTemplateFile();
            const lyrics = new Lyrics();
            lyrics.text = 'AAA BBB CCC DDD EEE';
            lyrics.startBar = 2;
            score.tracks[0].applyLyrics([lyrics]);

            const beats = score.tracks[0].staves[0].bars[2].voices[0].beats;
            expect(score.tracks[0].staves[0].bars[1].voices[0].beats[0].lyrics).toBe(null);
            expect(beats[0].lyrics).toEqual(['AAA']);
            expect(beats[1].lyrics).toEqual(['BBB']);
            expect(beats[2].lyrics).not.toBeTruthy();
            expect(beats[3].lyrics).toEqual(['CCC']);
            expect(lyrics.getBeat(0)).toBe(beats[0]);
            expect(lyrics.getBeat(2)).toBe(beats[3]);
        });

        it('apply-multi-line-first-bar', async () => {
            const score = await loadLyricsTemplateFile();
            const lyrics1 = new Lyrics();
            lyrics1.text = 'AAA BBB CCC DDD EEE';
            lyrics1.startBar = 0;

            const lyrics2 = new Lyrics();
            lyrics2.text = '111 222 333 444 555';
            lyrics2.startBar = 0;

            score.tracks[0].applyLyrics([lyrics1, lyrics2]);
            const beats = score.tracks[0].staves[0].bars[0].voices[0].beats;
            expect(beats[0].lyrics).toEqual(['AAA', '111']);
            expect(beats[1].lyrics).toEqual(['BBB', '222']);
            expect(beats[2].lyrics).not.toBeTruthy();
            expect(beats[3].lyrics).toEqual(['CCC', '333']);
            expect(beatLyrics(score, 1).filter(l => l.length > 0)).toEqual(['111', '222', '333', '444', '555']);
        });

        it('apply-multi-line-bar-offset', async () => {
            const score = await loadLyricsTemplateFile();
            const lyrics1 = new Lyrics();
            lyrics1.text = 'AAA BBB CCC DDD EEE';
            lyrics1.startBar = 2;

            const lyrics2 = new Lyrics();
            lyrics2.text = '111 222 333 444 555';
            lyrics2.startBar = 1;

            score.tracks[0].applyLyrics([lyrics1, lyrics2]);
            const bar1 = score.tracks[0].staves[0].bars[1].voices[0].beats;
            const bar2 = score.tracks[0].staves[0].bars[2].voices[0].beats;
            expect(bar1[0].lyrics).toEqual(['', '111']);
            expect(bar1[1].lyrics).toEqual(['', '222']);
            expect(bar1[2].lyrics).not.toBeTruthy();
            expect(bar1[3].lyrics).toEqual(['', '333']);
            expect(bar2[0].lyrics).toEqual(['AAA', '444']);
            expect(bar2[1].lyrics).toEqual(['BBB', '555']);
            expect(bar2[2].lyrics).not.toBeTruthy();
            expect(bar2[3].lyrics).toEqual(['CCC']);
        });

        it('apply-empty-keeps-verses', () => {
            const score = ScoreLoader.loadAlphaTex(':4 C4 {lyrics "a"} D4');
            score.tracks[0].applyLyrics([]);
            expect(score.tracks[0].staves[0].lyrics!.length).toBe(1);
        });

        it('beat-lyrics-getter-and-setter', () => {
            const score = ScoreLoader.loadAlphaTex(`
                \\lyrics "re-ceive a  b_"
                :4 C4 D4 E4 r | F4 G4 C4 D4
            `);
            const staff = score.tracks[0].staves[0];
            const beats = staff.bars[0].voices[0].beats;
            const beats2 = staff.bars[1].voices[0].beats;
            expect(beats[0].lyrics).toEqual(['re-']);
            expect(beats[1].lyrics).toEqual(['ceive']);
            expect(beats[2].lyrics).toEqual(['a']);
            expect(beats[3].lyrics).toBe(null); // rest
            expect(beats2[0].lyrics).toBe(null); // empty syllable
            expect(beats2[1].lyrics).toEqual(['b']); // an extender is drawn as text only

            // the setter writes into the verses and creates the second one
            beats[1].lyrics = ['co-', 'x'];
            expect(staff.lyrics!.length).toBe(2);
            expect(staff.lyrics![0].getSyllableAt(beats[1])).toBe('co');
            expect(staff.lyrics![0].getConnectorAt(beats[1])).toBe(LyricsConnector.Hyphen);
            expect(staff.lyrics![1].getSyllableAt(beats[1])).toBe('x');
            expect(staff.lyrics![1].startBar).toBe(0);
            expect(beats[1].lyrics).toEqual(['co-', 'x']);

            beats[1].lyrics = ['', 'y'];
            expect(staff.lyrics![0].getSyllableAt(beats[1])).toBe('');
            expect(beats[1].lyrics).toEqual(['', 'y']);
            beats[1].lyrics = null;
            expect(beats[1].lyrics).toBe(null);

            // rests have no syllables
            beats[3].lyrics = ['z'];
            expect(beats[3].lyrics).toBe(null);
        });

        it('beat-lyrics-before-finish', () => {
            // alphaTex beat lyrics are assigned before the score is finished
            const score = ScoreLoader.loadAlphaTex(`
                :4 C4 C4 {lyrics "A"} C4 {lyrics 1 "B"} C4 | C4 {lyrics 0 "C-" lyrics 1 "D"}
            `);
            const staff = score.tracks[0].staves[0];
            expect(staff.lyrics!.length).toBe(2);
            expect(syllables(staff.lyrics![0])).toEqual(['/0', 'A/0', '/0', '/0', 'C/1']);
            expect(syllables(staff.lyrics![1])).toEqual(['/0', '/0', 'B/0', '/0', 'D/0']);
            expect(staff.lyrics![0].text).toBe(' A   C-');
        });

        it('legacy-json-beat-lyrics', () => {
            const score = ScoreLoader.loadAlphaTex(':4 C4 D4 r E4');
            const raw = JsonConverter.scoreToJsObject(score)!;
            const staff = child(child(raw, 'tracks', 0), 'staves', 0);
            const voice = child(child(staff, 'bars', 0), 'voices', 0);
            const firstLyrics: string[] = ['re-', 'one'];
            const secondLyrics: string[] = ['ceive'];
            const lastLyrics: string[] = ['', 'two'];
            child(voice, 'beats', 0).set('lyrics', firstLyrics);
            child(voice, 'beats', 1).set('lyrics', secondLyrics);
            child(voice, 'beats', 3).set('lyrics', lastLyrics);
            expect(staff.has('lyrics')).toBe(false);

            const loaded = JsonConverter.jsObjectToScore(raw);
            const verses = loaded.tracks[0].staves[0].lyrics!;
            expect(verses.length).toBe(2);
            expect(syllables(verses[0])).toEqual(['re/1', 'ceive/0']);
            expect(syllables(verses[1])).toEqual(['one/0', '/0', 'two/0']);

            // the verses are written, the beat lyrics are not
            const written = JsonConverter.scoreToJsObject(loaded)!;
            const writtenStaff = child(child(written, 'tracks', 0), 'staves', 0);
            expect(child(writtenStaff, 'lyrics', 0).get('text')).toBe('re-ceive');
            expect(child(writtenStaff, 'lyrics', 1).get('text')).toBe('one  two');
            const writtenBeat = child(child(child(writtenStaff, 'bars', 0), 'voices', 0), 'beats', 0);
            expect(writtenBeat.has('lyrics')).toBe(false);
        });

        it('json-round-trip', () => {
            const score = ScoreLoader.loadAlphaTex(`
                \\lyrics "[Intro] Joy to the  world"
                \\lyrics (1 "He- rules")
                :4 C4 D4 E4 F4 | C4 D4 E4 F4
            `);
            const loaded = JsonConverter.jsObjectToScore(JsonConverter.scoreToJsObject(score));
            const staff = loaded.tracks[0].staves[0];
            const verses = staff.lyrics!;
            expect(verses.length).toBe(2);
            expect(verses[0].text).toBe('[Intro] Joy to the  world');
            expect(verses[1].startBar).toBe(1);
            expect(verses[1].getBeat(0)).toBe(staff.bars[1].voices[0].beats[0]);
            expect(verses[1].getSyllableAt(staff.bars[1].voices[0].beats[0])).toBe('He');
            expect(verses[1].getConnectorAt(staff.bars[1].voices[0].beats[0])).toBe(LyricsConnector.Hyphen);
        });

        it('chunks-and-finish', () => {
            const lyrics = verse('a- -  b_ c');
            expect(lyrics.chunks).toEqual(['a-', '-', 'b', 'c']);
            lyrics.finish(true);
            expect(lyrics.chunks).toEqual(['a-', 'b', 'c']);
        });
    });

    describe('syntax', () => {
        it('spaces', () => {
            testLyrics('AAA BBB CCC DDD EEE', ['AAA', 'BBB', 'CCC', 'DDD', 'EEE']);
            testLyrics('AAA  BBB   CCC', ['AAA', '', 'BBB', '', '', 'CCC']);
        });

        it('new-lines', () => {
            testLyrics('AAA\r\nBBB\rCCC\nDDD\r\nEEE', ['AAA', 'BBB', 'CCC', 'DDD', 'EEE']);
        });

        it('dash', () => {
            testLyrics('AAA-BBB CCC- DDD EEE--FFF', ['AAA-', 'BBB', 'CCC-', 'DDD', 'EEE--', 'FFF']);
            expect(syllables(verse('EEE--FFF'))).toEqual(['EEE-/1', 'FFF/0']);
        });

        it('plus', () => {
            testLyrics('AAA+BBB CCC++DDD EEE+ FFF', ['AAA BBB', 'CCC  DDD', 'EEE ', 'FFF']);
        });

        it('comments', () => {
            testLyrics('[ABCD]AAA BBB', ['AAA', 'BBB']);
            testLyrics('[ABCD] AAA BBB', ['', 'AAA', 'BBB']);
            testLyrics('[AAA BBB\r\nCCC DDD]AAA BBB', ['AAA', 'BBB']);
            testLyrics('[AAA BBB\r\nCCC DDD] AAA BBB', ['', 'AAA', 'BBB']);
            testLyrics('[AAA] AAA [BBB] BBB [CCC] CCC [DDD] DDD', ['', 'AAA', '', 'BBB', '', 'CCC', '', 'DDD']);
        });

        it('words', () => {
            expect(syllables(verse('Joy to the world'))).toEqual(['Joy/0', 'to/0', 'the/0', 'world/0']);
        });

        it('hyphen', () => {
            expect(syllables(verse('re-ceive'))).toEqual(['re/1', 'ceive/0']);
            // spaces after a dash are skipped
            expect(syllables(verse('re-   ceive'))).toEqual(['re/1', 'ceive/0']);
        });

        it('extender', () => {
            expect(syllables(verse('love_'))).toEqual(['love/2']);
            expect(syllables(verse('You____ me'))).toEqual(['You/2', 'me/0']);
            expect(syllables(verse('a_b'))).toEqual(['a_b/0']);
            // underscores before a hyphen are text
            expect(syllables(verse('love_-ly'))).toEqual(['love_/1', 'ly/0']);
        });

        it('empty-syllable', () => {
            expect(syllables(verse('Do  Mi'))).toEqual(['Do/0', '/0', 'Mi/0']);
            expect(syllables(verse(' Do'))).toEqual(['/0', 'Do/0']);
        });

        it('lone-dash', () => {
            expect(syllables(verse('glo- - - ri-a'))).toEqual(['glo/1', '/1', '/1', 'ri/1', 'a/0']);
        });

        it('lone-underscore', () => {
            expect(syllables(verse('love_ _ _'))).toEqual(['love/2', '/2', '/2']);
        });

        it('space-in-syllable', () => {
            expect(syllables(verse('world,+and'))).toEqual(['world, and/0']);
        });

        it('comment', () => {
            expect(syllables(verse('[Chorus]Let earth'))).toEqual(['Let/0', 'earth/0']);
            // an empty comment after a dash gives an empty syllable
            expect(syllables(verse('Me- [] lis'))).toEqual(['Me/1', '/0', 'lis/0']);
        });

        it('elision', () => {
            expect(syllables(verse('di~a ok'))).toEqual(['di\u203Fa/0', 'ok/0']);
        });

        it('escapes', () => {
            expect(syllables(verse('a\\-b'))).toEqual(['a-b/0']);
            expect(syllables(verse('a\\_'))).toEqual(['a_/0']);
            expect(syllables(verse('C\\+\\+'))).toEqual(['C++/0']);
            expect(syllables(verse('\\~'))).toEqual(['~/0']);
            expect(syllables(verse('\\[x] y'))).toEqual(['[x]/0', 'y/0']);
            expect(syllables(verse('a\\\\b'))).toEqual(['a\\b/0']);
            expect(syllables(verse('a\\ b'))).toEqual(['a b/0']);
            expect(syllables(verse('end\\'))).toEqual(['end\\/0']);
        });

        it('leading-hyphen', () => {
            expect(syllables(verse('re -ceive'))).toEqual(['re/0', '/1', 'ceive/0']);
            expect(syllables(verse('-ceive'))).toEqual(['/1', 'ceive/0']);
            expect(syllables(verse('\\-ceive'))).toEqual(['-ceive/0']);
        });

        it('trailing-dash', () => {
            expect(syllables(verse('AAA-'))).toEqual(['AAA/1']);
            expect(syllables(verse('a b-'))).toEqual(['a/0', 'b/1']);
            expect(syllables(verse('a -'))).toEqual(['a/0', '/1']);
        });

        it('text-as-provided', () => {
            const lyrics = verse('[Verse 1] Joy to  the world');
            expect(lyrics.text).toBe('[Verse 1] Joy to  the world');
            lyrics.setSyllable(1, 'Love');
            expect(lyrics.text).toBe(' Love to  the world');
            lyrics.text = 'a  b';
            expect(lyrics.text).toBe('a  b');
            expect(lyrics.syllableCount).toBe(3);
        });

        it('canonical-text', () => {
            const n = LyricsConnector.None;
            const h = LyricsConnector.Hyphen;
            const e = LyricsConnector.Extender;
            expect(canonical(['re', 'ceive'], [h, n])).toBe('re-ceive');
            expect(canonical(['Do', '', 'Mi'], [n, n, n])).toBe('Do  Mi');
            expect(canonical(['a', '', 'b'], [h, n, n])).toBe('a-[] b');
            expect(canonical(['glo', '', 'ri', 'a'], [h, h, h, n])).toBe('glo- -ri-a');
            expect(canonical(['love', '', ''], [e, e, n])).toBe('love_ _  ');
            expect(canonical(['world, and', 'C++', '-x', 'a_'], [n, n, n, n])).toBe('world,+and C\\+\\+ \\-x a\\_');
            expect(canonical(['di\u203Fa', '~'], [n, n])).toBe('di~a \\~');
        });

        it('canonical-round-trip', () => {
            // deterministic pseudo random verses including all special characters
            const alphabet: string[] = [
                'a',
                'b',
                'ä',
                '🤘',
                ' ',
                '-',
                '_',
                '+',
                '~',
                '[',
                ']',
                '\\',
                '\r',
                '\n',
                '\t',
                '\u203F'
            ];
            const random = [12345];
            for (let run = 0; run < 500; run++) {
                const original = new Lyrics();
                const count = nextRandom(random, 8);
                for (let i = 0; i < count; i++) {
                    let text = '';
                    const length = nextRandom(random, 3) === 0 ? 0 : nextRandom(random, 5);
                    for (let c = 0; c < length; c++) {
                        text += alphabet[nextRandom(random, alphabet.length)];
                    }
                    original.setSyllable(i, text, nextRandom(random, 3) as LyricsConnector);
                }

                const parsed = verse(original.text);
                expect(syllables(parsed)).toEqual(syllables(original));
            }
        });
    });

    describe('api', () => {
        it('set-insert-remove', () => {
            const lyrics = new Lyrics();
            expect(lyrics.getSyllable(0)).toBe('');
            expect(lyrics.getConnector(5)).toBe(LyricsConnector.None);

            lyrics.setSyllable(2, 'c', LyricsConnector.Extender);
            expect(syllables(lyrics)).toEqual(['/0', '/0', 'c/2']);

            lyrics.setSyllable(0, 'a', LyricsConnector.Hyphen);
            lyrics.insertSyllables(1, 2);
            expect(syllables(lyrics)).toEqual(['a/1', '/0', '/0', '/0', 'c/2']);

            lyrics.insertSyllables(100, 1);
            expect(syllables(lyrics)).toEqual(['a/1', '/0', '/0', '/0', 'c/2', '/0']);

            lyrics.removeSyllables(1, 3);
            expect(syllables(lyrics)).toEqual(['a/1', 'c/2', '/0']);

            lyrics.removeSyllables(1, 100);
            expect(syllables(lyrics)).toEqual(['a/1']);

            lyrics.setSyllable(-1, 'x');
            expect(lyrics.syllableCount).toBe(1);
        });

        it('runs', () => {
            // glo/H, ''/H, ri/H, a, love/E, ''/E, x, re, ''/H, ceive
            const lyrics = verse('glo- - ri-a love_ _ x re -ceive');
            expect(lyrics.getRunStart(0)).toBe(0);
            expect(lyrics.getRunStart(1)).toBe(0);
            expect(lyrics.getRunEnd(0)).toBe(1);
            expect(lyrics.getRunStart(2)).toBe(2);
            expect(lyrics.getRunEnd(2)).toBe(2);
            expect(lyrics.getRunStart(3)).toBe(-1);
            expect(lyrics.getRunStart(5)).toBe(4);
            expect(lyrics.getRunEnd(4)).toBe(5);
            expect(lyrics.getRunStart(6)).toBe(-1);
            expect(lyrics.getRunStart(8)).toBe(8);

            expect(verse('a  b').getRunStart(1)).toBe(-1);
        });

        it('beat-mapping-rests-ties-graces', () => {
            const score = ScoreLoader.loadAlphaTex(`
                \\lyrics "a b c d e f"
                :4 3.3 r 3.3 3.3{t} | 3.3{gr} 3.3 r 3.3 3.3
            `);
            const staff = score.tracks[0].staves[0];
            const lyrics = staff.lyrics![0];
            const bar0 = staff.bars[0].voices[0].beats;
            const bar1 = staff.bars[1].voices[0].beats;
            expect(lyrics.getSyllableIndex(bar0[0])).toBe(0);
            expect(lyrics.getSyllableIndex(bar0[1])).toBe(-1); // rest
            expect(lyrics.getSyllableIndex(bar0[2])).toBe(1);
            expect(lyrics.getSyllableIndex(bar0[3])).toBe(2); // tied
            expect(lyrics.getSyllableIndex(bar1[0])).toBe(3); // grace
            expect(lyrics.getSyllableIndex(bar1[1])).toBe(4);
            expect(lyrics.getSyllableIndex(bar1[2])).toBe(-1);
            expect(lyrics.getSyllableIndex(bar1[3])).toBe(5);
            expect(lyrics.getSyllableIndex(bar1[4])).toBe(6); // beyond the end of the verse
            expect(lyrics.getSyllableAt(bar1[3])).toBe('f');
            expect(lyrics.getSyllableAt(bar1[4])).toBe('');

            expect(lyrics.getBeat(0)).toBe(bar0[0]);
            expect(lyrics.getBeat(2)).toBe(bar0[3]);
            expect(lyrics.getBeat(3)).toBe(bar1[0]);
            expect(lyrics.getBeat(5)).toBe(bar1[3]);
            expect(lyrics.getBeat(6)).toBe(bar1[4]);
            expect(lyrics.getBeat(7)).toBe(null);
        });

        it('beat-mapping-start-bar-and-voices', () => {
            const score = ScoreLoader.loadAlphaTex(`
                \\lyrics (1 "b1 b2")
                :4 C4 D4 E4 F4 | C4 D4 E4 F4
                \\voice
                :2 C3 G3 | C3 G3
            `);
            const staff = score.tracks[0].staves[0];
            const lyrics = staff.lyrics![0];
            expect(lyrics.getSyllableIndex(staff.bars[0].voices[0].beats[3])).toBe(-1);
            expect(lyrics.getSyllableIndex(staff.bars[1].voices[0].beats[1])).toBe(1);
            expect(lyrics.getSyllableIndex(staff.bars[1].voices[1].beats[0])).toBe(-1);

            const second = new Lyrics();
            second.voice = 1;
            second.text = 'x y z';
            staff.lyrics!.push(second);
            expect(second.getSyllableAt(staff.bars[0].voices[1].beats[1])).toBe('y');
            expect(second.getSyllableAt(staff.bars[1].voices[1].beats[0])).toBe('z');
            expect(second.getSyllableIndex(staff.bars[0].voices[0].beats[0])).toBe(-1);
            expect(staff.bars[0].voices[1].beats[1].lyrics).toEqual(['y']);
            expect(staff.bars[0].voices[0].beats[1].lyrics).toBe(null);

            const other = ScoreLoader.loadAlphaTex(':4 C4 D4');
            expect(lyrics.getSyllableIndex(other.tracks[0].staves[0].bars[0].voices[0].beats[0])).toBe(-1);
        });

        it('beat-mapping-songbook-bend', () => {
            // SongBook turns a bend into a grace beat followed by a tied copy, the copy has no syllable
            const settings = new Settings();
            settings.notation.notationMode = NotationMode.SongBook;
            const score = ScoreLoader.loadAlphaTex(
                `
                \\lyrics "a b c"
                :4 3.3{b (0 4)} 5.3 7.3
            `,
                settings
            );
            const staff = score.tracks[0].staves[0];
            const lyrics = staff.lyrics![0];
            const beats = staff.bars[0].voices[0].beats;
            expect(beats.length).toBe(4);
            expect(lyrics.getSyllableAt(beats[0])).toBe('a');
            expect(lyrics.getSyllableIndex(beats[1])).toBe(-1);
            expect(lyrics.getSyllableAt(beats[2])).toBe('b');
            expect(lyrics.getSyllableAt(beats[3])).toBe('c');
            expect(beats[1].lyrics).toBe(null);
        });

        it('set-syllable-at', () => {
            const score = ScoreLoader.loadAlphaTex(`
                \\lyrics (1 "c d")
                :4 C4 r D4 E4 | C4 D4 E4 F4
            `);
            const staff = score.tracks[0].staves[0];
            const lyrics = staff.lyrics![0];
            const bar0 = staff.bars[0].voices[0].beats;
            const bar1 = staff.bars[1].voices[0].beats;

            lyrics.setSyllableAt(bar1[3], 'f', LyricsConnector.Extender);
            expect(syllables(lyrics)).toEqual(['c/0', 'd/0', '/0', 'f/2']);

            // before the start bar: the start moves, the syllables stay on their beats
            lyrics.setSyllableAt(bar0[2], 'a', LyricsConnector.Hyphen);
            expect(lyrics.startBar).toBe(0);
            expect(syllables(lyrics)).toEqual(['/0', 'a/1', '/0', 'c/0', 'd/0', '/0', 'f/2']);
            expect(lyrics.getSyllableAt(bar1[0])).toBe('c');
            expect(lyrics.getConnectorAt(bar0[2])).toBe(LyricsConnector.Hyphen);
            expect(lyrics.text).toBe(' a-[] c d  f_');

            // rests are ignored
            lyrics.setSyllableAt(bar0[1], 'r');
            expect(lyrics.syllableCount).toBe(7);
        });

        it('music-changes-need-finish', () => {
            const score = ScoreLoader.loadAlphaTex(`
                \\lyrics "a b c"
                :4 C4 D4 E4 F4
            `);
            const staff = score.tracks[0].staves[0];
            const beats = staff.bars[0].voices[0].beats;
            beats[0].removeNote(beats[0].notes[0]);
            score.finish(new Settings());
            expect(staff.lyrics![0].getSyllableAt(beats[1])).toBe('a');
            expect(staff.lyrics![0].getSyllableAt(beats[3])).toBe('c');
        });
    });
});

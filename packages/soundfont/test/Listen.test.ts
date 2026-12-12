import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { MidiParser } from '@coderline/alphasynth/player/MidiParser';
import { buildOutput } from 'src/build/BuildBank';
import {
    indexHtml,
    type ListeningRender,
    OriginalLabel,
    type OriginalRecording,
    type PageSong,
    pageSongs
} from 'src/listen/IndexPage';
import { parseBankArgument, renderListening } from 'src/listen/Listen';
import { applyGain, normalization } from 'src/listen/Normalize';
import { leadPhrase, padPhrase, phraseSong, voicePhrase } from 'src/listen/Phrases';
import { loadSong } from 'src/listen/Song';
import { DemoManifest } from 'src/manifests/Demo';
import { wavFloat32, writeSmf } from 'src/measure/Phrase';
import { options, PackageRoot, removeDir, tempDir, writeRegister } from 'test/Fixtures';
import { describe, expect, it } from 'vitest';

interface ParsedEvent {
    type: string;
    ticks: number;
    cc?: number;
}

function parse(midi: Uint8Array): Array<ParsedEvent> {
    return MidiParser.parse(midi.slice().buffer as ArrayBuffer).events as unknown as Array<ParsedEvent>;
}

describe('normalization', () => {
    it('reaches the loudness target when the true peak allows it', () => {
        expect(normalization(-30, -16)).toEqual({ gainDb: 14, boundBy: 'loudness' });
    });

    it('stops the gain at the true-peak ceiling', () => {
        expect(normalization(-20, -3)).toEqual({ gainDb: 2, boundBy: 'truePeak' });
    });

    it('leaves silent renders alone', () => {
        expect(normalization(-70, Number.NEGATIVE_INFINITY)).toEqual({ gainDb: 0, boundBy: 'silent' });
        expect(normalization(Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY).boundBy).toBe('silent');
    });

    it('scales samples by the gain', () => {
        expect([...applyGain(new Float32Array([0.5, -0.25]), 20 * Math.log10(2))]).toEqual([1, -0.5]);
    });
});

describe('listening phrases', () => {
    it('write events in tick order with their own status bytes', () => {
        const midi = writeSmf([
            { tick: 480, bytes: [0x80, 60, 0] },
            { tick: 0, bytes: [0x90, 60, 100] },
            { tick: 0, bytes: [0x90, 64, 100] }
        ]);
        const notes = parse(midi).filter(e => e.type === 'noteOn' || e.type === 'noteOff');
        expect(notes.map(e => [e.ticks, e.type])).toEqual([
            [0, 'noteOn'],
            [0, 'noteOn'],
            [480, 'noteOff']
        ]);
    });

    it('lead phrase uses the mod wheel and pitch bend, pad phrase plays chords', () => {
        const lead = parse(leadPhrase(81));
        expect(lead.some(e => e.type === 'controlChange' && e.cc === 1)).toBe(true);
        expect(lead.some(e => e.type === 'pitchBend')).toBe(true);
        const pad = parse(padPhrase(89)).filter(e => e.type === 'noteOn');
        expect(pad.filter(e => e.ticks === 0).length).toBe(4);
        expect(phraseSong(89).name).toBe('89');
        const voice = parse(voicePhrase(52)).filter(e => e.type === 'noteOn');
        expect(voice.length).toBe(20 + 4 * 4);
        expect(phraseSong(52).midi).toEqual(voicePhrase(52));
    });
});

describe('songs', () => {
    it('keeps MIDI files as they are and converts scores through alphaTab', () => {
        const dir = tempDir('songs');
        try {
            const mid = join(dir, 'phrase.mid');
            writeFileSync(mid, leadPhrase(81));
            expect(loadSong(mid)).toEqual({ name: 'phrase', midi: new Uint8Array(readFileSync(mid)) });
            const gp = loadSong(resolve(PackageRoot, '../alphatab/test-data/guitarpro7/anacrusis.gp'));
            expect(gp.name).toBe('anacrusis');
            expect(parse(gp.midi).some(e => e.type === 'noteOn')).toBe(true);
        } finally {
            removeDir(dir);
        }
    });
});

describe('index page', () => {
    const render = (bank: string, boundBy: 'loudness' | 'truePeak' | 'silent'): ListeningRender => ({
        song: 'a<b',
        bank,
        file: `a_b/${bank}.ogg`,
        seconds: 1,
        rawLufs: -30,
        rawTruePeak: -10,
        normalization: { gainDb: 1, boundBy },
        lufs: -16,
        truePeak: -1,
        nanSamples: 0
    });

    const page = (songs: Array<string>, renders: Array<ListeningRender>, originals: Array<OriginalRecording> = []) =>
        indexHtml(
            'T',
            songs,
            [{ label: 'x' }, { label: 'y', layers: ['pilot', 'GeneralUser'] }, { label: 'z' }, { label: 'w' }],
            renders,
            originals
        );
    const pageData = (html: string): { songs: Array<PageSong> } =>
        JSON.parse(/<script type="application\/json" id="ab-data">(.*?)<\/script>/s.exec(html)![1]);

    it('offers one transport, one bank button per source and one native player per playable source', () => {
        const html = page(
            ['a<b', 'second'],
            [render('x', 'loudness'), render('y', 'truePeak'), render('z', 'silent')],
            [{ song: 'a<b', file: 'a_b/original.ogg', lufs: -14, truePeak: -0.5 }]
        );
        expect(html.match(/id="play"/g)!.length).toBe(1);
        expect(html.match(/id="seek"/g)!.length).toBe(1);
        expect(html.match(/id="volume"/g)!.length).toBe(1);
        expect(html).toContain('<label for="song">Song</label>');
        expect(html.match(/<section class="fallback"/g)!.length).toBe(2);
        expect(html.match(/<audio controls preload="none" /g)!.length).toBe(3);
        expect(html).toContain('src="a_b/original.ogg"');

        const data = pageData(html);
        expect(data.songs.map(s => s.name)).toEqual(['a<b', 'second']);
        const [first, second] = data.songs;
        expect(first.seconds).toBe(1);
        expect(first.sources.map(s => s.label)).toEqual(['x', 'y', 'z', 'w', OriginalLabel]);
        expect(first.sources.map(s => s.file)).toEqual(['a_b/x.ogg', 'a_b/y.ogg', null, null, 'a_b/original.ogg']);
        expect(first.sources[1].meta).toContain('true-peak bounded');
        expect(first.sources[1].short).toBe('-16.0 LUFS · true-peak bounded');
        expect(first.sources[0].short).toBe('-16.0 LUFS');
        expect(first.sources[1].meta).toContain('stack pilot over GeneralUser');
        expect(first.sources[0].meta).toContain('-16.0 LUFS · -1.0 dBTP · gain +1.0 dB (raw -30.0 LUFS)');
        expect(first.sources[2].note).toContain('silent: no preset');
        expect(first.sources[3].note).toBe('not rendered');
        expect(first.sources[4]).toMatchObject({ original: true });
        expect(first.sources[4].meta).toContain('own timeline');
        expect(second.sources.length).toBe(4);
        expect(second.sources.every(s => s.file === null)).toBe(true);
    });

    it('names numbered phrase pages by program and lists sources like pageSongs', () => {
        const renders = [{ ...render('x', 'loudness'), song: '52' }];
        const html = page(['52'], renders);
        expect(html).toContain('<label for="song">Program</label>');
        expect(pageData(html).songs).toEqual(
            pageSongs(
                ['52'],
                [{ label: 'x' }, { label: 'y', layers: ['pilot', 'GeneralUser'] }, { label: 'z' }, { label: 'w' }],
                renders
            )
        );
    });

    it('escapes names in markup and keeps them intact in the page data', () => {
        const name = `</script><img src=x onerror="alert(1)">&'`;
        const html = page([name], [{ ...render('x', 'loudness'), song: name, file: 'a&b/x".ogg' }]);
        expect(html).not.toContain('<img');
        expect(html.match(/<\/script>/g)!.length).toBe(2);
        expect(html).toContain('<h3>&#60;/script&#62;&#60;img src=x onerror=&#34;alert(1)&#34;&#62;&#38;&#39;</h3>');
        expect(html).toContain('src="a&#38;b/x&#34;.ogg"');
        const data = pageData(html);
        expect(data.songs[0].name).toBe(name);
        expect(data.songs[0].sources[0].file).toBe('a&b/x".ogg');
    });

    it('ships a script that parses and loads nothing from the network', () => {
        const html = page(['s'], [{ ...render('x', 'loudness'), song: 's' }]);
        const script = /<script>\n([\s\S]*?)\n<\/script>/.exec(html)![1];
        expect(() => new Function(script)).not.toThrow();
        expect(html).not.toMatch(/(src|href)="(https?:)?\/\//);
        expect(html).toContain('prefers-color-scheme: dark');
    });

    it('parses bank arguments with and without label', () => {
        expect(parseBankArgument('ref=/x/GeneralUser.sf3')).toEqual({ label: 'ref', paths: ['/x/GeneralUser.sf3'] });
        expect(parseBankArgument('/x/MS_Basic.sf3')).toEqual({ label: 'MS_Basic', paths: ['/x/MS_Basic.sf3'] });
        expect(parseBankArgument('p=/x/GU.sf3+/x/pilot.sf3')).toEqual({
            label: 'p',
            paths: ['/x/GU.sf3', '/x/pilot.sf3']
        });
    });
});

describe('renderListening', () => {
    it('writes a normalized Ogg per song and bank, the original unchanged, and the index', async () => {
        const dir = tempDir('listen');
        try {
            const bank = buildOutput({
                ...options(DemoManifest, 'small', dir, writeRegister(dir, [])),
                fluidSynth: false
            }).sf3Path;
            const original = join(dir, 'rec.wav');
            const tone = new Float32Array(44100 * 2).map(
                (_, i) => 0.1 * Math.sin((2 * Math.PI * 440 * (i >> 1)) / 44100)
            );
            writeFileSync(original, wavFloat32(tone, 44100));
            const out = join(dir, 'ab');
            const result = await renderListening({
                banks: [{ label: 'demo', paths: [bank] }],
                songs: [phraseSong(81)],
                originals: new Map([['81', original]]),
                outDir: out,
                flat: true
            });
            expect(result.renders.length).toBe(1);
            const r = result.renders[0];
            expect(r.file).toBe('81-demo.ogg');
            expect(r.normalization.boundBy).not.toBe('silent');
            expect(Math.abs(r.lufs + 16) < 1 || r.truePeak <= -0.5).toBe(true);
            expect(existsSync(join(out, '81-demo.ogg'))).toBe(true);
            expect(readFileSync(join(out, 'index.html'), 'utf8')).toContain('src="81-demo.ogg"');
            expect(result.originals[0].file).toBe('81-original.wav');
            expect(readFileSync(join(out, '81-original.wav'))).toEqual(readFileSync(original));
            expect(result.originals[0].lufs).toBeLessThan(-16);

            await renderListening({
                banks: [{ label: 'stack', paths: [bank, bank] }],
                songs: [{ ...phraseSong(81), name: 'again' }],
                outDir: out,
                flat: true
            });
            const index = JSON.parse(readFileSync(join(out, 'renders.json'), 'utf8'));
            expect(index.songs).toEqual(['81', 'again']);
            expect(index.banks.map((b: { label: string }) => b.label)).toEqual(['demo', 'stack']);
            expect(index.renders.map((r: ListeningRender) => r.file)).toEqual(['81-demo.ogg', 'again-stack.ogg']);
            expect(index.originals.length).toBe(1);
            const html = readFileSync(join(out, 'index.html'), 'utf8');
            expect(html).toContain('src="81-demo.ogg"');
            expect(html).toContain('src="again-stack.ogg"');
        } finally {
            removeDir(dir);
        }
    });
});

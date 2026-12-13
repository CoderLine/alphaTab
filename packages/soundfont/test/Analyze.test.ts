import { MidiParser } from '@coderline/alphasynth/player/MidiParser';
import { type AnalyzedSong, densestWindow, soloFile } from 'src/analyze/SongParts';
import { BandCenters, bandFrames, masking, stereo, summarizeSpectrum } from 'src/analyze/Spectrum';
import { writeSmf } from 'src/measure/Phrase';
import { describe, expect, it } from 'vitest';

const Rate = 44100;

function sine(hz: number, seconds: number, gain: number, right: number = gain): Float32Array {
    const n = Math.round(seconds * Rate);
    const out = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
        const v = Math.sin((2 * Math.PI * hz * i) / Rate);
        out[i * 2] = v * gain;
        out[i * 2 + 1] = v * right;
    }
    return out;
}

function nearestBand(hz: number): number {
    let best = 0;
    for (let b = 1; b < BandCenters.length; b++) {
        if (Math.abs(Math.log(BandCenters[b] / hz)) < Math.abs(Math.log(BandCenters[best] / hz))) {
            best = b;
        }
    }
    return best;
}

describe('spectrum', () => {
    it('puts a sine into its third-octave band and its centroid near its frequency', () => {
        const s = summarizeSpectrum(bandFrames(sine(1000, 1, 0.5), Rate));
        expect(s.bandsDb[nearestBand(1000)]).toBe(0);
        expect(s.centroidHz).toBeGreaterThan(900);
        expect(s.centroidHz).toBeLessThan(1100);
        expect(s.mudDb).toBeLessThan(-40);
    });

    it('counts a band masked when the rest lies 6 dB or more above the track', () => {
        const track = bandFrames(sine(250, 1, 0.1), Rate);
        const loud = bandFrames(sine(250, 1, 0.4), Rate);
        const quiet = bandFrames(sine(250, 1, 0.05), Rate);
        expect(masking(track, loud).maskedByBand[nearestBand(250)]).toBe(1);
        expect(masking(track, loud).glimpsed).toBe(0);
        expect(masking(track, quiet).masked).toBe(0);
        expect(masking(track, quiet).glimpsed).toBe(1);
    });

    it('measures a mono signal as fully correlated without side signal', () => {
        const mono = stereo(sine(440, 0.2, 0.5));
        expect(mono.correlation).toBeCloseTo(1, 6);
        expect(mono.sideToMidDb).toBeLessThan(-100);
        expect(stereo(sine(440, 0.2, 0.5, -0.5)).correlation).toBeCloseTo(-1, 6);
    });
});

describe('song parts', () => {
    const quarter = 480;
    // 120 BPM: channel 0 plays the first 8 beats, channel 1 joins for beats 4 to 8.
    const midi = writeSmf([
        { tick: 0, bytes: [0x90, 60, 100] },
        { tick: 8 * quarter, bytes: [0x80, 60, 0] },
        { tick: 4 * quarter, bytes: [0x91, 64, 100] },
        { tick: 8 * quarter, bytes: [0x81, 64, 0] },
        { tick: 4 * quarter, bytes: [0xb1, 7, 90] }
    ]);
    const file = MidiParser.parse(midi.slice().buffer as ArrayBuffer);
    const part = (channel: number) => ({
        name: `${channel}`,
        channels: [channel],
        program: 0,
        percussion: false,
        keys: [],
        notes: 1
    });
    const song: AnalyzedSong = { name: 't', file, parts: [part(0), part(1)], durationSeconds: 4 };

    it('starts the densest window where most parts sound together', () => {
        const w = densestWindow(song, 2);
        expect(w.start).toBeCloseTo(2, 5);
        expect(w.meanParts).toBeCloseTo(2, 5);
    });

    it('keeps the other channels’ control events and drops only their notes', () => {
        const solo = soloFile(file, [0]);
        expect(solo.events.filter(e => e.type === 'noteOn').map(e => e.channel)).toEqual([0]);
        expect(solo.events.some(e => e.type === 'controlChange' && e.channel === 1)).toBe(true);
    });
});

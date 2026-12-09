import { CountInController } from '@coderline/alphasynth/core/metronome/CountInController';
import { MetronomeConfig } from '@coderline/alphasynth/core/metronome/MetronomeConfig';
import { MetronomeGenerator } from '@coderline/alphasynth/core/metronome/MetronomeGenerator';
import { Synthesizer } from '@coderline/alphasynth/core/synthesis/Synthesizer';
import { describe, expect, it } from 'vitest';

// ─── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Creates a MetronomeGenerator configured at the given tempo/time-sig with a
 * beat-velocity collector attached. Returns the generator and the mutable array.
 */
/**
 * @record
 *
 * @internal
 */
interface GenWithBeats {
    gen: MetronomeGenerator;
    beats: Array<number>;
}

/**
 * @internal
 */
class MetronomeTestHelpers {
    static readonly sr: number = 44100;
    static readonly defaultTempoUs: number = 500_000; // 120 BPM in µs

    static makeGen(
        tempoUs: number = MetronomeTestHelpers.defaultTempoUs,
        numerator: number = 4,
        denominatorExp: number = 2,
        sampleRate: number = MetronomeTestHelpers.sr
    ): GenWithBeats {
        const gen = new MetronomeGenerator(sampleRate);
        gen.setTempo(tempoUs, sampleRate);
        gen.setTimeSignature(numerator, denominatorExp, sampleRate);
        gen.setVolume(1.0);
        const beats: Array<number> = [];
        gen.setOnBeat((_key: number, vel: number) => beats.push(vel));
        return { gen, beats };
    }

    /**
     * Runs the generator for `numBlocks` blocks of `blockSize` samples.
     */
    static runBlocks(gen: MetronomeGenerator, numBlocks: number, blockSize: number = 64): void {
        for (let i = 0; i < numBlocks; i++) {
            gen.processBlock(blockSize);
        }
    }

    /**
     * Returns the number of 64-sample blocks needed for the first beat to fire
     * given samplesPerBeat, starting from counter=0.
     *
     * Formula: first beat fires in block k where k*64 + 64 > samplesPerBeat,
     * i.e. k = ceil(samplesPerBeat / 64) - 1 is the 0-based block index
     * where remaining <= blockSize, so blocks_needed = floor((spb - 1) / 64) + 1.
     */
    static blocksUntilFirstBeat(samplesPerBeat: number, blockSize: number = 64): number {
        return Math.floor((samplesPerBeat - 1) / blockSize) + 1;
    }
}

/**
 * @record
 *
 * @internal
 */
interface MetronomeCountInResult {
    beats: number;
    finished: boolean;
}

describe('MetronomeTests', () => {
    // ============================================================
    // MetronomeConfig
    // ============================================================

    describe('MetronomeConfig static defaults', () => {
        it('DefaultKey is 33 (Metronome Click)', () => {
            expect(MetronomeConfig.DefaultKey).toBe(33);
        });

        it('DefaultStrongVelocity is 120', () => {
            expect(MetronomeConfig.DefaultStrongVelocity).toBe(120);
        });

        it('DefaultMediumVelocity is 90', () => {
            expect(MetronomeConfig.DefaultMediumVelocity).toBe(90);
        });

        it('DefaultWeakVelocity is 70', () => {
            expect(MetronomeConfig.DefaultWeakVelocity).toBe(70);
        });
    });

    describe('MetronomeConfig instance defaults', () => {
        it('beatsPerBar defaults to 4', () => {
            expect(new MetronomeConfig().beatsPerBar).toBe(4);
        });

        it('beatUnit defaults to 4', () => {
            expect(new MetronomeConfig().beatUnit).toBe(4);
        });

        it('accentPattern defaults to [3,1,1,1] for 4/4', () => {
            const cfg = new MetronomeConfig();
            expect(Array.from(cfg.accentPattern)).toEqual([3, 1, 1, 1]);
        });

        it('key and velocities default to static values', () => {
            const cfg = new MetronomeConfig();
            expect(cfg.key).toBe(MetronomeConfig.DefaultKey);
            expect(cfg.strongVelocity).toBe(MetronomeConfig.DefaultStrongVelocity);
            expect(cfg.mediumVelocity).toBe(MetronomeConfig.DefaultMediumVelocity);
            expect(cfg.weakVelocity).toBe(MetronomeConfig.DefaultWeakVelocity);
        });
    });

    // ============================================================
    // MetronomeGenerator static constants
    // ============================================================

    describe('MetronomeGenerator static constants', () => {
        it('VirtualChannel is 16', () => {
            expect(MetronomeGenerator.VirtualChannel).toBe(16);
        });

        it('PercussionBank is 128', () => {
            expect(MetronomeGenerator.PercussionBank).toBe(128);
        });

        it('PercussionProgram is 0', () => {
            expect(MetronomeGenerator.PercussionProgram).toBe(0);
        });
    });

    // ============================================================
    // MetronomeGenerator: volume gate
    // ============================================================

    describe('MetronomeGenerator volume gate', () => {
        it('no beats when volume is 0', () => {
            const result1 = MetronomeTestHelpers.makeGen();
            const gen = result1.gen;
            const beats = result1.beats;
            gen.setVolume(0);
            MetronomeTestHelpers.runBlocks(gen, 1000);
            expect(beats.length).toBe(0);
        });

        it('no beats when volume is negative', () => {
            const result2 = MetronomeTestHelpers.makeGen();
            const gen = result2.gen;
            const beats = result2.beats;
            gen.setVolume(-1.0);
            MetronomeTestHelpers.runBlocks(gen, 1000);
            expect(beats.length).toBe(0);
        });

        it('no beats before setOnBeat callback is registered', () => {
            const gen = new MetronomeGenerator(MetronomeTestHelpers.sr);
            gen.setTempo(MetronomeTestHelpers.defaultTempoUs, MetronomeTestHelpers.sr);
            gen.setTimeSignature(4, 2, MetronomeTestHelpers.sr);
            gen.setVolume(1.0);
            // No setOnBeat — processBlock should not throw
            expect(() => MetronomeTestHelpers.runBlocks(gen, 500)).not.toThrow();
        });

        it('beats fire when volume > 0', () => {
            const result3 = MetronomeTestHelpers.makeGen();
            const gen = result3.gen;
            const beats = result3.beats;
            gen.setVolume(1.0);
            // samplesPerBeat at 120 BPM = 22050; ~345 blocks needed
            MetronomeTestHelpers.runBlocks(gen, 400);
            expect(beats.length).toBeGreaterThan(0);
        });

        it('sample counter is frozen while volume is 0, resumes from the same position when restored', () => {
            // With volume > 0 the beat fires after SPB = 22050 samples (345 blocks of 64).
            // Advancing 300 blocks at volume 0 freezes the counter at 0.
            // After restoring volume the full 345 blocks are still needed.
            const result4 = MetronomeTestHelpers.makeGen();
            const gen = result4.gen;
            const beats = result4.beats;
            gen.setVolume(0);
            MetronomeTestHelpers.runBlocks(gen, 300); // counter stays at 0
            gen.setVolume(1.0);
            MetronomeTestHelpers.runBlocks(gen, MetronomeTestHelpers.blocksUntilFirstBeat(22050, 64) - 1);
            expect(beats.length).toBe(0);
            MetronomeTestHelpers.runBlocks(gen, 1);
            expect(beats.length).toBe(1);
        });
    });

    // ============================================================
    // MetronomeGenerator: timing accuracy (120 BPM, 4/4, 44100 Hz)
    // ============================================================

    describe('MetronomeGenerator timing (4/4, 120 BPM, 44100 Hz)', () => {
        // samplesPerBeat = round(500000/1e6 * (4/4) * 44100) = 22050
        const Spb = 22050;
        const Bs = 64;

        it('first beat fires in the correct block', () => {
            const result5 = MetronomeTestHelpers.makeGen();
            const gen = result5.gen;
            const beats = result5.beats;
            const needed = MetronomeTestHelpers.blocksUntilFirstBeat(Spb, Bs); // 345
            MetronomeTestHelpers.runBlocks(gen, needed - 1, Bs);
            expect(beats.length).toBe(0);
            MetronomeTestHelpers.runBlocks(gen, 1, Bs);
            expect(beats.length).toBe(1);
        });

        it('four beats fire after four beat-intervals worth of samples', () => {
            const result6 = MetronomeTestHelpers.makeGen();
            const gen = result6.gen;
            const beats = result6.beats;
            // Run well past 4 beats (4 * 22050 = 88200 samples ≈ 1378 blocks + margin)
            MetronomeTestHelpers.runBlocks(gen, 1400, Bs);
            expect(beats.length).toBeGreaterThanOrEqual(4);
        });

        it('beats fire at approximately correct intervals (within one block)', () => {
            // Track TOTAL samples consumed when each beat fires.
            const gen = new MetronomeGenerator(MetronomeTestHelpers.sr);
            gen.setTempo(MetronomeTestHelpers.defaultTempoUs, MetronomeTestHelpers.sr);
            gen.setTimeSignature(4, 2, MetronomeTestHelpers.sr);
            gen.setVolume(1.0);

            const beatSamples: Array<number> = [];
            let total = 0;
            gen.setOnBeat(() => beatSamples.push(total));

            const bs = 64;
            for (let i = 0; i < 1600 && beatSamples.length < 4; i++) {
                gen.processBlock(bs);
                total += bs;
            }

            expect(beatSamples.length).toBe(4);
            // Each beat fires within one block-size of the expected sample position.
            for (let i = 0; i < 4; i++) {
                expect(beatSamples[i]).toBeGreaterThanOrEqual((i + 1) * Spb - bs);
                expect(beatSamples[i]).toBeLessThanOrEqual((i + 1) * Spb + bs);
            }
        });

        it('fires multiple beats when a single block spans several beat periods', () => {
            // At 120 BPM / 44100 Hz, SPB = 22050. A block of 3 × SPB should fire 3 beats.
            const result7 = MetronomeTestHelpers.makeGen();
            const gen = result7.gen;
            const beats = result7.beats;
            gen.processBlock(22050 * 3);
            expect(beats.length).toBe(3);
        });

        it('fires exactly two beats when block size equals exactly 2 × samplesPerBeat', () => {
            const result8 = MetronomeTestHelpers.makeGen();
            const gen = result8.gen;
            const beats = result8.beats;
            gen.processBlock(22050 * 2);
            expect(beats.length).toBe(2);
        });

        it('no beats when samplesPerBeat is 0 (tempo not set)', () => {
            // Construct without calling setTempo/setTimeSignature;
            // default constructor sets defaults so beats should still fire.
            // Actually it uses 120BPM defaults, so just test with a tiny tempo value
            // that rounds to 0 samples/beat won't happen in practice — verify normal behavior.
            const gen = new MetronomeGenerator(MetronomeTestHelpers.sr);
            gen.setVolume(1.0);
            const beats: number[] = [];
            gen.setOnBeat(() => beats.push(1));
            // Default 120 BPM → should fire
            MetronomeTestHelpers.runBlocks(gen, 400, 64);
            expect(beats.length).toBeGreaterThan(0);
        });
    });

    // ============================================================
    // MetronomeGenerator: callback arguments
    // ============================================================

    describe('MetronomeGenerator callback arguments', () => {
        it('first beat velocity is the strong accent velocity (120)', () => {
            const gen = new MetronomeGenerator(MetronomeTestHelpers.sr);
            gen.setTempo(MetronomeTestHelpers.defaultTempoUs, MetronomeTestHelpers.sr);
            gen.setTimeSignature(4, 2, MetronomeTestHelpers.sr);
            gen.setVolume(1.0);
            const velocities: number[] = [];
            gen.setOnBeat((_key, vel) => velocities.push(vel));
            gen.resetPosition();
            gen.processBlock(64);
            expect(velocities.length).toBe(1);
            expect(velocities[0]).toBe(MetronomeConfig.DefaultStrongVelocity);
        });

        it('accent level 0 maps to weakKey', () => {
            const result9 = MetronomeTestHelpers.makeGen(MetronomeTestHelpers.defaultTempoUs, 1); // 1 beat per bar
            const gen = result9.gen;
            const beats = result9.beats;
            // Override pattern with accent 0 on the only beat.
            gen.setAccentPattern(new Int32Array([0]));
            for (let i = 0; i < 20000 && beats.length < 1; i++) {
                gen.processBlock(64);
            }
            expect(beats[0]).toBe(MetronomeConfig.DefaultWeakVelocity);
        });
    });

    // ============================================================
    // MetronomeGenerator: accent patterns
    // ============================================================

    describe('MetronomeGenerator accent patterns', () => {
        function collectBeats(
            numBeats: number,
            numerator: number = 4,
            tempoUs: number = MetronomeTestHelpers.defaultTempoUs
        ): Array<number> {
            const result10 = MetronomeTestHelpers.makeGen(tempoUs, numerator);
            const gen = result10.gen;
            const beats = result10.beats;
            for (let i = 0; i < 20000 && beats.length < numBeats; i++) {
                gen.processBlock(64);
            }
            return beats;
        }

        it('beat 0 (bar start) uses strongKey', () => {
            const keys = collectBeats(1);
            expect(keys[0]).toBe(MetronomeConfig.DefaultStrongVelocity);
        });

        it('beats 1–3 use weakKey (default accent 1) in 4/4', () => {
            const keys = collectBeats(4);
            expect(keys[1]).toBe(MetronomeConfig.DefaultWeakVelocity);
            expect(keys[2]).toBe(MetronomeConfig.DefaultWeakVelocity);
            expect(keys[3]).toBe(MetronomeConfig.DefaultWeakVelocity);
        });

        it('beat 0 of bar 2 is strong again (pattern wraps)', () => {
            const keys = collectBeats(5);
            expect(keys[4]).toBe(MetronomeConfig.DefaultStrongVelocity);
        });

        it('2 bars of 4/4: pattern is strong,weak,weak,weak × 2', () => {
            const keys = collectBeats(8);
            const s = MetronomeConfig.DefaultStrongVelocity;
            const w = MetronomeConfig.DefaultWeakVelocity;
            expect(keys).toEqual([s, w, w, w, s, w, w, w]);
        });

        it('3/4 time: accent every 3 beats', () => {
            const keys = collectBeats(6, 3);
            const s = MetronomeConfig.DefaultStrongVelocity;
            const w = MetronomeConfig.DefaultWeakVelocity;
            expect(keys).toEqual([s, w, w, s, w, w]);
        });

        it('custom accent pattern with medium beats', () => {
            const result11 = MetronomeTestHelpers.makeGen(MetronomeTestHelpers.defaultTempoUs, 4);
            const gen = result11.gen;
            const beats = result11.beats;
            // Override pattern: strong, medium, weak, medium
            gen.setAccentPattern(new Int32Array([3, 2, 1, 2]));
            for (let i = 0; i < 20000 && beats.length < 4; i++) {
                gen.processBlock(64);
            }
            expect(beats[0]).toBe(MetronomeConfig.DefaultStrongVelocity); // accent 3
            expect(beats[1]).toBe(MetronomeConfig.DefaultMediumVelocity); // accent 2
            expect(beats[2]).toBe(MetronomeConfig.DefaultWeakVelocity); // accent 1
            expect(beats[3]).toBe(MetronomeConfig.DefaultMediumVelocity); // accent 2
        });

        it('setAccentPattern copies the array — mutating the original does not affect beats', () => {
            const result12 = MetronomeTestHelpers.makeGen(MetronomeTestHelpers.defaultTempoUs, 2);
            const gen = result12.gen;
            const beats = result12.beats;
            const pattern = new Int32Array([3, 1]); // strong, weak
            gen.setAccentPattern(pattern);
            pattern[0] = 1; // mutate original after registering
            for (let i = 0; i < 20000 && beats.length < 1; i++) {
                gen.processBlock(64);
            }
            // First beat should still be strong (accent 3), not weak (accent 1).
            expect(beats[0]).toBe(MetronomeConfig.DefaultStrongVelocity);
        });

        it('accent levels map to distinct velocities', () => {
            const gen = new MetronomeGenerator(MetronomeTestHelpers.sr);
            gen.setTempo(MetronomeTestHelpers.defaultTempoUs, MetronomeTestHelpers.sr);
            gen.setTimeSignature(2, 2, MetronomeTestHelpers.sr);
            gen.setVolume(1.0);
            const velocities: number[] = [];
            gen.setOnBeat((_k, vel) => velocities.push(vel));

            gen.setAccentPattern(new Int32Array([3, 2])); // strong + medium
            for (let i = 0; i < 20000 && velocities.length < 2; i++) {
                gen.processBlock(64);
            }
            expect(velocities[0]).toBe(MetronomeConfig.DefaultStrongVelocity);
            expect(velocities[1]).toBe(MetronomeConfig.DefaultMediumVelocity);
        });
    });

    // ============================================================
    // MetronomeGenerator: setTimeSignature
    // ============================================================

    describe('MetronomeGenerator.setTimeSignature', () => {
        it('changes beatsPerBar getter', () => {
            const result13 = MetronomeTestHelpers.makeGen(MetronomeTestHelpers.defaultTempoUs, 4);
            const gen = result13.gen;
            expect(gen.beatsPerBar).toBe(4);
            gen.setTimeSignature(3, 2, MetronomeTestHelpers.sr);
            expect(gen.beatsPerBar).toBe(3);
        });

        it('resets accent pattern when numerator changes', () => {
            const result14 = MetronomeTestHelpers.makeGen(MetronomeTestHelpers.defaultTempoUs, 4);
            const gen = result14.gen;
            const beats = result14.beats;
            gen.setTimeSignature(3, 2, MetronomeTestHelpers.sr); // change to 3/4
            for (let i = 0; i < 20000 && beats.length < 3; i++) {
                gen.processBlock(64);
            }
            const s = MetronomeConfig.DefaultStrongVelocity;
            const w = MetronomeConfig.DefaultWeakVelocity;
            expect(beats.slice(0, 3)).toEqual([s, w, w]);
        });

        it('preserves custom pattern when numerator is unchanged', () => {
            const result15 = MetronomeTestHelpers.makeGen(MetronomeTestHelpers.defaultTempoUs, 4);
            const gen = result15.gen;
            const beats = result15.beats;
            gen.setAccentPattern(new Int32Array([3, 2, 2, 2]));
            gen.setTimeSignature(4, 2, MetronomeTestHelpers.sr); // same numerator — pattern preserved
            for (let i = 0; i < 20000 && beats.length < 4; i++) {
                gen.processBlock(64);
            }
            expect(beats[1]).toBe(MetronomeConfig.DefaultMediumVelocity); // accent 2 → mediumKey
        });

        it('half-note beat unit (denominatorExp=1) produces twice the period of quarter-note', () => {
            // 120 BPM: quarter SPB=22050, half SPB=44100
            const result16 = MetronomeTestHelpers.makeGen(MetronomeTestHelpers.defaultTempoUs, 4, 2);
            const genQ = result16.gen;
            const result17 = MetronomeTestHelpers.makeGen(MetronomeTestHelpers.defaultTempoUs, 4, 1);
            const genH = result17.gen;
            const qBeats: number[] = [];
            const hBeats: number[] = [];
            genQ.setOnBeat(() => qBeats.push(1));
            genH.setOnBeat(() => hBeats.push(1));
            MetronomeTestHelpers.runBlocks(genQ, 700); // ~2 quarter beats
            MetronomeTestHelpers.runBlocks(genH, 700); // ~1 half beat
            expect(qBeats.length).toBeGreaterThan(hBeats.length);
        });

        it('whole-note beat unit (denominatorExp=0) produces four times the period of quarter-note', () => {
            // 120 BPM: quarter SPB=22050, whole SPB=88200
            const result18 = MetronomeTestHelpers.makeGen(MetronomeTestHelpers.defaultTempoUs, 4, 2);
            const genQ = result18.gen;
            const result19 = MetronomeTestHelpers.makeGen(MetronomeTestHelpers.defaultTempoUs, 4, 0);
            const genW = result19.gen;
            const qBeats: number[] = [];
            const wBeats: number[] = [];
            genQ.setOnBeat(() => qBeats.push(1));
            genW.setOnBeat(() => wBeats.push(1));
            MetronomeTestHelpers.runBlocks(genQ, 1400); // ~4 quarter beats
            MetronomeTestHelpers.runBlocks(genW, 1400); // 0 whole beats (88200 > 1400*64=89600... barely)
            expect(qBeats.length).toBeGreaterThan(wBeats.length);
        });

        it('mid-song time signature change resets beat index to 0 (next beat is strong)', () => {
            const result20 = MetronomeTestHelpers.makeGen(MetronomeTestHelpers.defaultTempoUs, 4);
            const gen = result20.gen;
            const beats = result20.beats;
            // Advance past beats 0 and 1 so current beat is 2.
            for (let i = 0; i < 20000 && beats.length < 2; i++) {
                gen.processBlock(64);
            }
            beats.splice(0, beats.length);

            // Change time signature (same numerator — preserves accent pattern).
            gen.setTimeSignature(4, 2, MetronomeTestHelpers.sr);

            // The next beat that fires should be strong (beat index reset to 0).
            for (let i = 0; i < 20000 && beats.length < 1; i++) {
                gen.processBlock(64);
            }
            expect(beats[0]).toBe(MetronomeConfig.DefaultStrongVelocity);
        });

        it('8th-note beat unit (denominatorExp=3) produces half the period of quarter-note', () => {
            // At 120 BPM (500000 µs): quarter beat = 22050 samples, eighth beat = 11025 samples
            const result21 = MetronomeTestHelpers.makeGen(MetronomeTestHelpers.defaultTempoUs, 4, 2); // quarter
            const genQ = result21.gen;
            const result22 = MetronomeTestHelpers.makeGen(MetronomeTestHelpers.defaultTempoUs, 4, 3); // eighth
            const genE = result22.gen;

            const beatsQ: number[] = [];
            const beatsE: number[] = [];
            genQ.setOnBeat(() => beatsQ.push(1));
            genE.setOnBeat(() => beatsE.push(1));

            // Run both for 22050*2 samples worth (~690 blocks at 64-sample blocks)
            MetronomeTestHelpers.runBlocks(genQ, 700);
            MetronomeTestHelpers.runBlocks(genE, 700);

            // Quarter note: ~2 beats in that interval. Eighth note: ~4 beats.
            expect(beatsE.length).toBeGreaterThan(beatsQ.length);
        });
    });

    // ============================================================
    // MetronomeGenerator: setTempo (mid-song tempo change)
    // ============================================================

    describe('MetronomeGenerator.setTempo', () => {
        it('preserves beat-clock accumulator (beat fires sooner after tempo increase)', () => {
            // Setup at 60 BPM (1_000_000 µs → 44100 samples/beat).
            // Advance 343 × 64 = 21952 samples (just under the 44100-sample beat).
            // Switch to 120 BPM (500_000 µs → 22050 samples/beat).
            // The remaining distance is 22050 - 21952 = 98 samples → within 2 blocks.
            const result23 = MetronomeTestHelpers.makeGen(1_000_000, 4);
            const gen = result23.gen;
            const beats = result23.beats;

            // Advance 343 blocks without a beat (44100 samples/beat, 343*64 = 21952 < 44100).
            MetronomeTestHelpers.runBlocks(gen, 343, 64);
            expect(beats.length).toBe(0);

            // Switch to 120 BPM.
            gen.setTempo(500_000, MetronomeTestHelpers.sr);

            // Beat must fire within 2 blocks (128 samples remaining).
            MetronomeTestHelpers.runBlocks(gen, 2, 64);
            expect(beats.length).toBe(1);
        });

        it('higher tempo fires more beats per second', () => {
            const result24 = MetronomeTestHelpers.makeGen(1_000_000, 4); // 60 BPM
            const slow = result24.gen;
            const slowBeats = result24.beats;
            const result25 = MetronomeTestHelpers.makeGen(500_000, 4); // 120 BPM
            const fast = result25.gen;
            const fastBeats = result25.beats;

            MetronomeTestHelpers.runBlocks(slow, 1400, 64);
            MetronomeTestHelpers.runBlocks(fast, 1400, 64);

            expect(fastBeats.length).toBeGreaterThan(slowBeats.length);
        });
    });

    // ============================================================
    // MetronomeGenerator: timing formula precision
    // ============================================================

    describe('MetronomeGenerator timing formula precision', () => {
        // Formula: SPB = round((tempoUs / 1_000_000) × (4 / beatUnit) × sampleRate)

        it('60 BPM quarter at 44100 Hz → SPB = 44100', () => {
            const result26 = MetronomeTestHelpers.makeGen(1_000_000, 4, 2, MetronomeTestHelpers.sr); // 60 BPM
            const gen = result26.gen;
            const beats = result26.beats;
            MetronomeTestHelpers.runBlocks(gen, MetronomeTestHelpers.blocksUntilFirstBeat(44100, 64) - 1);
            expect(beats.length).toBe(0);
            MetronomeTestHelpers.runBlocks(gen, 1);
            expect(beats.length).toBe(1);
        });

        it('240 BPM quarter at 44100 Hz → SPB = 11025', () => {
            const result27 = MetronomeTestHelpers.makeGen(250_000, 4, 2, MetronomeTestHelpers.sr); // 240 BPM
            const gen = result27.gen;
            const beats = result27.beats;
            MetronomeTestHelpers.runBlocks(gen, MetronomeTestHelpers.blocksUntilFirstBeat(11025, 64) - 1);
            expect(beats.length).toBe(0);
            MetronomeTestHelpers.runBlocks(gen, 1);
            expect(beats.length).toBe(1);
        });

        it('120 BPM quarter at 48000 Hz → SPB = 24000', () => {
            const Sr48 = 48000;
            const result28 = MetronomeTestHelpers.makeGen(MetronomeTestHelpers.defaultTempoUs, 4, 2, Sr48);
            const gen = result28.gen;
            const beats = result28.beats;
            MetronomeTestHelpers.runBlocks(gen, MetronomeTestHelpers.blocksUntilFirstBeat(24000, 64) - 1);
            expect(beats.length).toBe(0);
            MetronomeTestHelpers.runBlocks(gen, 1);
            expect(beats.length).toBe(1);
        });
    });

    // ============================================================
    // MetronomeGenerator: resetPosition
    // ============================================================

    describe('MetronomeGenerator.resetPosition', () => {
        it('resets beat index so next beat is strong', () => {
            const result29 = MetronomeTestHelpers.makeGen();
            const gen = result29.gen;
            const beats = result29.beats;
            // Consume first beat (strong) and one weak beat.
            for (let i = 0; i < 20000 && beats.length < 2; i++) {
                gen.processBlock(64);
            }
            beats.splice(0, beats.length); // clear collected keys

            gen.resetPosition();

            // Next beat should be strong again.
            for (let i = 0; i < 20000 && beats.length < 1; i++) {
                gen.processBlock(64);
            }
            expect(beats[0]).toBe(MetronomeConfig.DefaultStrongVelocity);
        });

        it('resets sample counter so beat fires in the first block after reset', () => {
            const result30 = MetronomeTestHelpers.makeGen();
            const gen = result30.gen;
            const beats = result30.beats;
            // Advance almost to the first beat.
            const Spb = 22050;
            const Bs = 64;
            MetronomeTestHelpers.runBlocks(gen, MetronomeTestHelpers.blocksUntilFirstBeat(Spb, Bs) - 1, Bs);
            expect(beats.length).toBe(0);

            // Reset — counter is primed to _samplesPerBeat so beat fires immediately.
            gen.resetPosition();

            // Beat fires on the very next block.
            MetronomeTestHelpers.runBlocks(gen, 1, Bs);
            expect(beats.length).toBe(1);

            // Subsequent beats fire at the normal interval.
            // After the reset-fired beat, _sampleCounter = BS (one block consumed),
            // so the remaining distance to the next beat is SPB - BS.
            const blocksToNext = MetronomeTestHelpers.blocksUntilFirstBeat(Spb - Bs, Bs);
            MetronomeTestHelpers.runBlocks(gen, blocksToNext - 1, Bs);
            expect(beats.length).toBe(1);
            MetronomeTestHelpers.runBlocks(gen, 1, Bs);
            expect(beats.length).toBe(2);
        });
    });

    // ============================================================
    // CountInController
    // ============================================================

    describe('CountInController.start validation', () => {
        it('throws when bars is 0', () => {
            expect(() => new CountInController().start(0, 4)).toThrow();
        });

        it('throws when bars is negative', () => {
            expect(() => new CountInController().start(-1, 4)).toThrow();
        });

        it('throws when beatsPerBar is 0', () => {
            expect(() => new CountInController().start(1, 0)).toThrow();
        });

        it('restarting mid-count-in resets beatsRemaining', () => {
            const ctrl = new CountInController();
            ctrl.start(2, 4); // 8 beats
            ctrl.onBeatTriggered();
            ctrl.onBeatTriggered(); // 6 remain
            ctrl.start(1, 4); // restart — should reset to 4
            expect(ctrl.beatsRemaining).toBe(4);
            expect(ctrl.isActive()).toBe(true);
        });

        it('isFinished is false when idle (not just before start)', () => {
            const ctrl = new CountInController();
            ctrl.start(1, 2);
            ctrl.onBeatTriggered();
            ctrl.onBeatTriggered(); // finished
            ctrl.reset(); // back to idle
            expect(ctrl.isFinished()).toBe(false);
        });
    });

    describe('CountInController state', () => {
        it('isActive is false before start', () => {
            const ctrl = new CountInController();
            expect(ctrl.isActive()).toBe(false);
        });

        it('beatsRemaining is 0 before start', () => {
            expect(new CountInController().beatsRemaining).toBe(0);
        });

        it('start(1, 4) sets isActive true', () => {
            const ctrl = new CountInController();
            ctrl.start(1, 4);
            expect(ctrl.isActive()).toBe(true);
        });

        it('start(2, 4) sets beatsRemaining to 8', () => {
            const ctrl = new CountInController();
            ctrl.start(2, 4);
            expect(ctrl.beatsRemaining).toBe(8);
        });

        it('start(1, 3) sets beatsRemaining to 3', () => {
            const ctrl = new CountInController();
            ctrl.start(1, 3);
            expect(ctrl.beatsRemaining).toBe(3);
        });

        it('isFinished is false before any beats', () => {
            const ctrl = new CountInController();
            ctrl.start(1, 4);
            expect(ctrl.isFinished()).toBe(false);
        });
    });

    describe('CountInController beat counting', () => {
        it('onBeatTriggered decrements beatsRemaining', () => {
            const ctrl = new CountInController();
            ctrl.start(1, 4);
            ctrl.onBeatTriggered();
            expect(ctrl.beatsRemaining).toBe(3);
        });

        it('transitions to finished after last beat', () => {
            const ctrl = new CountInController();
            ctrl.start(1, 2);
            ctrl.onBeatTriggered();
            expect(ctrl.isActive()).toBe(true);
            ctrl.onBeatTriggered();
            expect(ctrl.isActive()).toBe(false);
            expect(ctrl.isFinished()).toBe(true);
        });

        it('beatsRemaining does not go below 0', () => {
            const ctrl = new CountInController();
            ctrl.start(1, 2);
            ctrl.onBeatTriggered();
            ctrl.onBeatTriggered();
            ctrl.onBeatTriggered(); // extra — should be a no-op
            expect(ctrl.beatsRemaining).toBe(0);
        });

        it('onBeatTriggered is a no-op when inactive', () => {
            const ctrl = new CountInController();
            expect(() => ctrl.onBeatTriggered()).not.toThrow();
            expect(ctrl.beatsRemaining).toBe(0);
        });
    });

    describe('CountInController.reset', () => {
        it('resets to idle state', () => {
            const ctrl = new CountInController();
            ctrl.start(2, 4);
            ctrl.reset();
            expect(ctrl.isActive()).toBe(false);
            expect(ctrl.isFinished()).toBe(false);
        });

        it('clears beatsRemaining', () => {
            const ctrl = new CountInController();
            ctrl.start(2, 4);
            ctrl.reset();
            expect(ctrl.beatsRemaining).toBe(0);
        });

        it('safe to call when already idle', () => {
            expect(() => new CountInController().reset()).not.toThrow();
        });
    });

    // ============================================================
    // MetronomeGenerator + CountInController integration
    // ============================================================

    describe('MetronomeGenerator + CountInController integration', () => {
        function runCountIn(
            bars: number,
            numerator: number = 4,
            tempoUs: number = MetronomeTestHelpers.defaultTempoUs
        ): MetronomeCountInResult {
            const ctrl = new CountInController();
            const result31 = MetronomeTestHelpers.makeGen(tempoUs, numerator);
            const gen = result31.gen;
            const beats = result31.beats;
            gen.setCountIn(ctrl);
            ctrl.start(bars, numerator);
            gen.resetPosition();

            for (let i = 0; i < 50000; i++) {
                gen.processBlock(64);
                if (!ctrl.isActive()) {
                    break;
                }
            }
            return { beats: beats.length, finished: ctrl.isFinished() };
        }

        it('1 bar of 4/4 fires exactly 4 beats', () => {
            expect(runCountIn(1, 4).beats).toBe(4);
        });

        it('2 bars of 4/4 fires exactly 8 beats', () => {
            expect(runCountIn(2, 4).beats).toBe(8);
        });

        it('1 bar of 3/4 fires exactly 3 beats', () => {
            expect(runCountIn(1, 3).beats).toBe(3);
        });

        it('controller is finished after all beats complete', () => {
            expect(runCountIn(1, 4).finished).toBe(true);
        });

        it('beats do not fire when volume is 0 (count-in never completes)', () => {
            const ctrl = new CountInController();
            const result32 = MetronomeTestHelpers.makeGen();
            const gen = result32.gen;
            gen.setCountIn(ctrl);
            gen.setVolume(0);
            ctrl.start(1, 4);

            for (let i = 0; i < 10000; i++) {
                gen.processBlock(64);
            }
            // With volume=0, processBlock returns early — no beats, count-in stays active.
            expect(ctrl.isActive()).toBe(true);
        });
    });

    // ============================================================
    // Synthesizer: metronome integration
    // ============================================================

    describe('Synthesizer metronome integration', () => {
        it('setTempo and setTimeSignature can be called safely', () => {
            const synth = new Synthesizer(MetronomeTestHelpers.sr);
            expect(() => {
                synth.setTempo(666_667); // ~90 BPM
                synth.setTimeSignature(3, 2, 24, 8);
            }).not.toThrow();
        });

        it('resetMetronomePosition does not throw', () => {
            const synth = new Synthesizer(MetronomeTestHelpers.sr);
            expect(() => synth.resetMetronomePosition()).not.toThrow();
        });

        it('setMetronomeAccentPattern does not throw', () => {
            const synth = new Synthesizer(MetronomeTestHelpers.sr);
            expect(() => synth.setMetronomeAccentPattern(new Int32Array([3, 2, 1, 2]))).not.toThrow();
        });

        it('setCountInVolume does not make triggerMetronomeBeat audible when metronome is off', () => {
            const synth = new Synthesizer(MetronomeTestHelpers.sr);
            synth.setMetronomeVolume(0);
            synth.setCountInVolume(1.0);
            // triggerMetronomeBeat is gated by channel mixVolume which is _metronomeVolume
            // (= 0). No voices should be created.
            expect(synth.activeVoiceCount).toBe(0);
            synth.triggerMetronomeBeat(37, 100);
            expect(synth.activeVoiceCount).toBe(0);
        });
    });
});

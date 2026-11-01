import type { IModulator, IRegion } from '@coderline/alphasynth/core/bank/IRegion';
import type { ISampleData } from '@coderline/alphasynth/core/bank/ISampleData';
import { GeneratorType, LoopMode } from '@coderline/alphasynth/core/core/SynthTypes';
import { SynthConstants } from '@coderline/alphasynth/core/SynthConstants';
import { Sf2Region } from '@coderline/alphasynth/core/soundfont/Sf2Region';
import { Channel } from '@coderline/alphasynth/core/synthesis/Channel';
import type { Voice } from '@coderline/alphasynth/core/synthesis/Voice';
import { VoicePool } from '@coderline/alphasynth/core/synthesis/VoicePool';
import { describe, expect, it } from 'vitest';

/**
 * @internal
 */
class VoicePoolArraySampleData implements ISampleData {
    private readonly _data: Int16Array;
    constructor(data: Int16Array) {
        this._data = data;
    }
    getSample(index: number): number {
        if (index < 0 || index >= this._data.length) {
            return 0;
        }
        return this._data[index];
    }
    isReady(): boolean {
        return true;
    }
}

describe('VoicePool', () => {
    const Sr = 44100;

    // ---- Sample data helpers ----

    // ---- Region helpers ----

    function withGenerators(base: IRegion, generators: Float64Array): IRegion {
        return new Sf2Region(
            generators,
            base.sampleStart,
            base.sampleEnd,
            base.loopStart,
            base.loopEnd,
            base.keyLo,
            base.keyHi,
            base.velLo,
            base.velHi,
            base.modulators,
            base.sampleData,
            base.sampleRate,
            base.rootKey,
            base.pitchCorrection
        );
    }

    function makeRegion(loopMode: LoopMode = LoopMode.NoLoop): IRegion {
        const gens = new Float64Array(61);
        gens[GeneratorType.InitialFilterFc] = 13500;
        gens[GeneratorType.ScaleTuning] = 100;
        gens[GeneratorType.OverridingRootKey] = -1;
        gens[GeneratorType.Keynum] = -1;
        gens[GeneratorType.Velocity] = -1;
        gens[GeneratorType.DelayModLFO] = -12000;
        gens[GeneratorType.FreqModLFO] = 0;
        gens[GeneratorType.DelayVibLFO] = -12000;
        gens[GeneratorType.FreqVibLFO] = 0;
        gens[GeneratorType.DelayModEnv] = -12000;
        gens[GeneratorType.AttackModEnv] = -12000;
        gens[GeneratorType.HoldModEnv] = -12000;
        gens[GeneratorType.DecayModEnv] = -12000;
        gens[GeneratorType.ReleaseModEnv] = -12000;
        gens[GeneratorType.DelayVolEnv] = -12000;
        gens[GeneratorType.AttackVolEnv] = -12000;
        gens[GeneratorType.HoldVolEnv] = -12000;
        gens[GeneratorType.DecayVolEnv] = -12000;
        gens[GeneratorType.ReleaseVolEnv] = -12000;
        gens[GeneratorType.SampleModes] = loopMode;

        const sampleSize = 4000;
        const sampleArr = new Int16Array(sampleSize);
        for (let i = 0; i < sampleSize; i++) {
            sampleArr[i] = 16000;
        }
        const sampleData: ISampleData = new VoicePoolArraySampleData(sampleArr);

        return new Sf2Region(
            gens,
            0,
            sampleSize,
            100,
            sampleSize - 100,
            0,
            127,
            0,
            127,
            [] as Array<IModulator>,
            sampleData,
            Sr,
            60,
            0
        );
    }

    /** Creates a looping region that sustains indefinitely until noteOff. */
    function makeLoopingRegion(): IRegion {
        return makeRegion(LoopMode.Loop);
    }

    // ====================================================================
    // VoicePool — allocation
    // ====================================================================

    describe('VoicePool — allocation', () => {
        it('acquireVoice returns a Voice from fresh pool', () => {
            const pool = new VoicePool(8);
            const v = pool.acquireVoice();
            expect(v).toBeDefined();
        });

        it('acquireVoice returns Voice with isActive = false', () => {
            const pool = new VoicePool(8);
            const v = pool.acquireVoice();
            expect(v.isActive).toBe(false);
        });

        it('can acquire up to initial pool size without growing', () => {
            const size = 4;
            const pool = new VoicePool(size);
            const voices: Array<Voice> = [];
            for (let i = 0; i < size; i++) {
                voices.push(pool.acquireVoice());
            }
            expect(voices.length).toBe(size);
            expect(pool.freeVoiceCount).toBe(0);
        });

        it('acquireVoice returns distinct Voice instances', () => {
            const pool = new VoicePool(4);
            const v1 = pool.acquireVoice();
            const v2 = pool.acquireVoice();
            expect(v1).not.toBe(v2);
        });
    });

    // ====================================================================
    // VoicePool — release and reuse
    // ====================================================================

    describe('VoicePool — release and reuse', () => {
        it('after release, the same Voice object is re-returned on next acquireVoice', () => {
            const pool = new VoicePool(4);
            const v1 = pool.acquireVoice();
            pool.release(v1);
            const v2 = pool.acquireVoice();
            // LIFO stack: the just-released voice should be the next acquired
            expect(v2).toBe(v1);
        });

        it('acquireVoice steals when pool is at VoicePoolHardMax and all voices active', () => {
            const pool = new VoicePool(SynthConstants.VoicePoolHardMax);
            const region = makeLoopingRegion();
            for (let i = 0; i < SynthConstants.VoicePoolHardMax; i++) {
                const filler = pool.acquireVoice();
                filler.noteOn(0, 60, 100, region, Sr, new Channel(0));
            }
            // Pool is at hard max and fully active — acquireVoice must steal
            const v = pool.acquireVoice();
            expect(v.isActive).toBe(false);
        });

        it('release sets isActive to false', () => {
            const pool = new VoicePool(4);
            const v = pool.acquireVoice();
            v.isActive = true;
            pool.release(v);
            expect(v.isActive).toBe(false);
        });

        it('freeVoiceCount and activeCount update correctly', () => {
            const pool = new VoicePool(4);
            expect(pool.freeVoiceCount).toBe(4);
            expect(pool.activeCount).toBe(0);

            const v = pool.acquireVoice();
            v.isActive = true;
            expect(pool.freeVoiceCount).toBe(3);

            pool.release(v);
            expect(pool.freeVoiceCount).toBe(4);
        });
    });

    // ====================================================================
    // VoicePool — forEachActive
    // ====================================================================

    describe('VoicePool — forEachActive', () => {
        it('does not invoke callback when no voices are active', () => {
            const pool = new VoicePool(4);
            let count = 0;
            pool.forEachActive(() => {
                count++;
            });
            expect(count).toBe(0);
        });

        it('invokes callback for each active voice', () => {
            const pool = new VoicePool(4);
            const region = makeLoopingRegion();

            const voices: Array<Voice> = [];
            for (let i = 0; i < 3; i++) {
                const v = pool.acquireVoice();
                v.noteOn(0, 60 + i, 100, region, Sr, new Channel(0));
                voices.push(v);
            }

            let count = 0;
            pool.forEachActive(() => {
                count++;
            });
            expect(count).toBe(3);
        });

        it('skips released voices in forEachActive', () => {
            const pool = new VoicePool(4);
            const region = makeLoopingRegion();
            const v1 = pool.acquireVoice();
            const v2 = pool.acquireVoice();
            v1.noteOn(0, 60, 100, region, Sr, new Channel(0));
            v2.noteOn(0, 62, 100, region, Sr, new Channel(0));

            pool.release(v1);

            let count = 0;
            pool.forEachActive(() => {
                count++;
            });
            expect(count).toBe(1);
        });
    });

    // ====================================================================
    // VoicePool — grow
    // ====================================================================

    describe('VoicePool — grow', () => {
        it('grow increases totalCount by VoicePoolGrowthBatch', () => {
            const pool = new VoicePool(4);
            const before = pool.totalCount;
            const grew = pool.grow();
            expect(grew).toBe(true);
            expect(pool.totalCount).toBe(before + SynthConstants.VoicePoolGrowthBatch);
        });

        it('grow returns false when at VoicePoolHardMax', () => {
            const pool = new VoicePool(SynthConstants.VoicePoolHardMax);
            expect(pool.grow()).toBe(false);
        });

        it('pool auto-grows via acquireVoice when free stack is empty', () => {
            const pool = new VoicePool(1);
            pool.acquireVoice(); // drain the 1 free slot
            // Next acquireVoice should trigger grow internally
            const v = pool.acquireVoice();
            expect(v).toBeDefined();
        });
    });

    // ====================================================================
    // VoicePool — steal via acquireVoice
    // ====================================================================

    describe('VoicePool — steal via acquireVoice', () => {
        it('acquireVoice kills and reuses an active voice when pool is fully active', () => {
            const pool = new VoicePool(2);
            const region = makeLoopingRegion();
            const v1 = pool.acquireVoice();
            v1.noteOn(0, 60, 100, region, Sr, new Channel(0));
            const v2 = pool.acquireVoice();
            v2.noteOn(0, 62, 100, region, Sr, new Channel(0));

            // Pool is full and both active — acquireVoice must steal
            const v3 = pool.acquireVoice();
            expect(v3.isActive).toBe(false);
        });

        it('acquireVoice at HardMax leaves freeVoiceCount at 0 after steal+reuse', () => {
            // Regression: steal must not leave a stale index in freeStack after the slot
            // is consumed by the same acquireVoice call (i.e. freeCount must not go to 1
            // then stay there — it must go to 1 internally and immediately back to 0).
            const pool = new VoicePool(SynthConstants.VoicePoolHardMax);
            const region = makeLoopingRegion();
            for (let i = 0; i < SynthConstants.VoicePoolHardMax; i++) {
                const v = pool.acquireVoice();
                v.noteOn(0, 60, 100, region, Sr, new Channel(0));
            }
            expect(pool.freeVoiceCount).toBe(0);

            // Pool is at hard max — acquireVoice must steal internally, leaving freeStack empty
            pool.acquireVoice();
            expect(pool.freeVoiceCount).toBe(0);
        });

        it('acquireVoice after full pool produces a voice usable for noteOn', () => {
            const pool = new VoicePool(1);
            const region = makeLoopingRegion();
            const v1 = pool.acquireVoice();
            v1.noteOn(0, 60, 100, region, Sr, new Channel(0));

            const v2 = pool.acquireVoice();
            expect(() => v2.noteOn(0, 64, 100, region, Sr, new Channel(0))).not.toThrow();
            expect(v2.isActive).toBe(true);
        });
    });

    // ====================================================================
    // VoicePool — no grow after full-capacity construction
    // ====================================================================

    describe('VoicePool — no grow after full-capacity construction', () => {
        it('pool constructed at DefaultVoicePoolSize reports correct counts', () => {
            const pool = new VoicePool(SynthConstants.DefaultVoicePoolSize);
            expect(pool.totalCount).toBe(SynthConstants.DefaultVoicePoolSize);
            expect(pool.freeVoiceCount).toBe(SynthConstants.DefaultVoicePoolSize);
        });

        it('acquiring and releasing all voices does not change totalCount', () => {
            const pool = new VoicePool(SynthConstants.DefaultVoicePoolSize);
            const region = makeLoopingRegion();
            const voices: Array<Voice> = [];
            for (let i = 0; i < SynthConstants.DefaultVoicePoolSize; i++) {
                const v = pool.acquireVoice();
                v.noteOn(0, 60, 100, region, Sr, new Channel(0));
                voices.push(v);
            }
            expect(pool.totalCount).toBe(SynthConstants.DefaultVoicePoolSize);
            for (const v of voices) {
                pool.release(v);
            }
            expect(pool.totalCount).toBe(SynthConstants.DefaultVoicePoolSize);
        });
    });

    // ====================================================================
    // VoicePool — totalCount
    // ====================================================================

    describe('VoicePool — totalCount', () => {
        it('totalCount equals initial size', () => {
            const pool = new VoicePool(16);
            expect(pool.totalCount).toBe(16);
        });

        it('totalCount increases after grow', () => {
            const pool = new VoicePool(4);
            pool.grow();
            expect(pool.totalCount).toBe(4 + SynthConstants.VoicePoolGrowthBatch);
        });
    });

    // ====================================================================
    // VoicePool — edge cases (phase2b)
    // ====================================================================

    describe('VoicePool — edge cases', () => {
        it('size 1 pool clamps to 1', () => {
            const pool = new VoicePool(0); // 0 < min(1); should be clamped to 1
            expect(pool.totalCount).toBe(1);
        });

        it('size > VoicePoolHardMax clamps to VoicePoolHardMax', () => {
            const pool = new VoicePool(SynthConstants.VoicePoolHardMax + 100);
            expect(pool.totalCount).toBe(SynthConstants.VoicePoolHardMax);
        });

        it('grow() returns false when pool is already at VoicePoolHardMax', () => {
            const pool = new VoicePool(SynthConstants.VoicePoolHardMax);
            expect(pool.grow()).toBe(false);
        });

        it('grow() returns true and increases totalCount when below hard max', () => {
            const pool = new VoicePool(1);
            const before = pool.totalCount;
            const grew = pool.grow();
            expect(grew).toBe(true);
            expect(pool.totalCount).toBeGreaterThan(before);
        });

        it('release() returns the slot to the free stack (freeVoiceCount increases)', () => {
            const pool = new VoicePool(4);
            const before = pool.freeVoiceCount;
            const v = pool.acquireVoice();
            expect(pool.freeVoiceCount).toBe(before - 1);
            pool.release(v);
            expect(pool.freeVoiceCount).toBe(before);
            // freeCount must never exceed totalCount.
            expect(pool.freeVoiceCount).toBeLessThanOrEqual(pool.totalCount);
        });
    });

    // ====================================================================
    // Channel — sustain pedal edge cases
    // ====================================================================

    describe('Channel — sustain pedal edge cases', () => {
        it('isSustainOn is true at exactly 64', () => {
            const ch = new Channel(0);
            ch.handleControlChange(64, 64);
            expect(ch.isSustainOn).toBe(true);
        });

        it('isSustainOn is false at 63', () => {
            const ch = new Channel(0);
            ch.handleControlChange(64, 63);
            expect(ch.isSustainOn).toBe(false);
        });

        it('isSustainOn is true at 127', () => {
            const ch = new Channel(0);
            ch.handleControlChange(64, 127);
            expect(ch.isSustainOn).toBe(true);
        });
    });

    // ====================================================================
    // VoicePool — forEachActive modifies isActive
    // ====================================================================

    describe('VoicePool — forEachActive modifies isActive', () => {
        it('forEachActive allows killing a voice mid-iteration', () => {
            const pool = new VoicePool(4);
            const region = makeLoopingRegion();
            for (let i = 0; i < 4; i++) {
                const v = pool.acquireVoice();
                v.noteOn(0, 60 + i, 100, region, Sr, new Channel(0));
            }

            // Kill all voices inside the callback
            pool.forEachActive(v => {
                v.kill();
            });

            let count = 0;
            pool.forEachActive(() => {
                count++;
            });
            expect(count).toBe(0);
        });
    });

    // ====================================================================
    // VoicePool — activeCount integration
    // ====================================================================

    describe('VoicePool — activeCount integration', () => {
        it('activeCount matches number of allocated-and-active voices', () => {
            const pool = new VoicePool(8);
            const region = makeLoopingRegion();

            expect(pool.activeCount).toBe(0);

            const v1 = pool.acquireVoice();
            v1.noteOn(0, 60, 100, region, Sr, new Channel(0));
            expect(pool.activeCount).toBe(1);

            const v2 = pool.acquireVoice();
            v2.noteOn(0, 62, 100, region, Sr, new Channel(0));
            expect(pool.activeCount).toBe(2);

            pool.release(v1);
            // v1.isActive is false; activeCount counts voices where isActive=true
            // But freeCount only reflects pool bookkeeping.
            // Since release sets isActive=false and pushes to free stack:
            expect(pool.freeVoiceCount).toBe(7); // 8 - 1 (v2 still "allocated" from stack)
        });
    });

    // ====================================================================
    // VoicePool — kill vs release
    // ====================================================================

    describe('VoicePool — kill vs release', () => {
        it('kill() alone does not restore the slot to the free stack', () => {
            const pool = new VoicePool(2);
            const region = makeLoopingRegion();
            const v = pool.acquireVoice();
            v.noteOn(0, 60, 100, region, Sr, new Channel(0));
            expect(pool.freeVoiceCount).toBe(1);

            v.kill(); // sets isActive=false only — pool knows nothing
            // The slot is NOT returned; freeVoiceCount must stay the same
            expect(pool.freeVoiceCount).toBe(1);
        });

        it('release() after kill() restores the slot', () => {
            const pool = new VoicePool(2);
            const region = makeLoopingRegion();
            const v = pool.acquireVoice();
            v.noteOn(0, 60, 100, region, Sr, new Channel(0));
            expect(pool.freeVoiceCount).toBe(1);

            v.kill();
            pool.release(v); // explicitly returns slot
            expect(pool.freeVoiceCount).toBe(2);
        });

        it('release() without prior kill() also restores the slot and clears isActive', () => {
            const pool = new VoicePool(2);
            const region = makeLoopingRegion();
            const v = pool.acquireVoice();
            v.noteOn(0, 60, 100, region, Sr, new Channel(0));
            expect(v.isActive).toBe(true);

            pool.release(v); // should set isActive=false AND return slot
            expect(v.isActive).toBe(false);
            expect(pool.freeVoiceCount).toBe(2);
        });

        it('forEachActive skips voices killed via release()', () => {
            const pool = new VoicePool(4);
            const region = makeLoopingRegion();
            const v1 = pool.acquireVoice();
            const v2 = pool.acquireVoice();
            v1.noteOn(0, 60, 100, region, Sr, new Channel(0));
            v2.noteOn(0, 62, 100, region, Sr, new Channel(0));

            pool.release(v1); // return v1 to pool

            let count = 0;
            pool.forEachActive(() => {
                count++;
            });
            expect(count).toBe(1); // only v2 remains active
        });
    });

    // ====================================================================
    // Exclusive-class choke (mirrors Synthesizer.noteOn logic — SF2 §8.1.3 gen 57)
    // ====================================================================

    describe('Exclusive-class choke (via VoicePool + region generators)', () => {
        it('ExclusiveClass = 0: guard prevents choke — voices remain active', () => {
            const pool = new VoicePool(4);
            const region = makeLoopingRegion(); // ExclusiveClass defaults to 0

            const v1 = pool.acquireVoice();
            v1.noteOn(0, 60, 100, region, Sr, new Channel(0));
            const v2 = pool.acquireVoice();
            v2.noteOn(0, 62, 100, region, Sr, new Channel(0));

            // Verify the premise: default ExclusiveClass is 0.
            const excClass = region.generators[GeneratorType.ExclusiveClass];
            expect(excClass).toBe(0);

            // With excClass === 0 the guard `if (excClass !== 0)` is false, so no
            // forEachActive/release call fires. Both voices must remain active.
            expect(pool.activeCount).toBe(2);
            expect(v1.isActive).toBe(true);
            expect(v2.isActive).toBe(true);
        });

        it('ExclusiveClass != 0: same-channel, same-class voices are choked', () => {
            const pool = new VoicePool(4);
            const base = makeLoopingRegion();
            const gens = new Float64Array(base.generators);
            gens[GeneratorType.ExclusiveClass] = 7;
            const excRegion = withGenerators(base, gens);

            const v1 = pool.acquireVoice();
            v1.noteOn(0, 60, 100, excRegion, Sr, new Channel(0));
            const v2 = pool.acquireVoice();
            v2.noteOn(0, 62, 100, excRegion, Sr, new Channel(0));

            // Simulate Synthesizer.noteOn exclusive-class choke on channel 0, class 7.
            const chIdx = 0;
            const excClass = gens[GeneratorType.ExclusiveClass];
            if (excClass !== 0) {
                pool.forEachActive((v: Voice) => {
                    if (v.channel === chIdx && v.region.generators[GeneratorType.ExclusiveClass] === excClass) {
                        pool.release(v);
                    }
                });
            }

            expect(v1.isActive).toBe(false);
            expect(v2.isActive).toBe(false);
            expect(pool.activeCount).toBe(0);
            expect(pool.freeVoiceCount).toBe(4);
        });

        it('ExclusiveClass != 0: voices on a different channel are not choked', () => {
            const pool = new VoicePool(4);
            const base = makeLoopingRegion();
            const gens = new Float64Array(base.generators);
            gens[GeneratorType.ExclusiveClass] = 7;
            const excRegion = withGenerators(base, gens);

            const v1 = pool.acquireVoice();
            v1.noteOn(0, 60, 100, excRegion, Sr, new Channel(0)); // channel 0
            const v2 = pool.acquireVoice();
            v2.noteOn(1, 60, 100, excRegion, Sr, new Channel(1)); // channel 1

            // Choke only channel 0.
            const chIdx = 0;
            const excClass = gens[GeneratorType.ExclusiveClass];
            if (excClass !== 0) {
                pool.forEachActive((v: Voice) => {
                    if (v.channel === chIdx && v.region.generators[GeneratorType.ExclusiveClass] === excClass) {
                        pool.release(v);
                    }
                });
            }

            expect(v1.isActive).toBe(false); // choked (channel 0)
            expect(v2.isActive).toBe(true); // spared (channel 1)
            expect(pool.activeCount).toBe(1);
        });

        it('ExclusiveClass != 0: voices with a different class are not choked', () => {
            const pool = new VoicePool(4);
            const base = makeLoopingRegion();
            const gens3 = new Float64Array(base.generators);
            gens3[GeneratorType.ExclusiveClass] = 3;
            const region3 = withGenerators(base, gens3);
            const gens7 = new Float64Array(base.generators);
            gens7[GeneratorType.ExclusiveClass] = 7;
            const region7 = withGenerators(base, gens7);

            const v1 = pool.acquireVoice();
            v1.noteOn(0, 60, 100, region3, Sr, new Channel(0)); // class 3
            const v2 = pool.acquireVoice();
            v2.noteOn(0, 62, 100, region7, Sr, new Channel(0)); // class 7

            // Choke class 7 only.
            const chIdx = 0;
            const excClass: number = 7;
            if (excClass !== 0) {
                pool.forEachActive((v: Voice) => {
                    if (v.channel === chIdx && v.region.generators[GeneratorType.ExclusiveClass] === excClass) {
                        pool.release(v);
                    }
                });
            }

            expect(v1.isActive).toBe(true); // class 3, not choked
            expect(v2.isActive).toBe(false); // class 7, choked
        });
    });

    // ====================================================================
    // VoicePool — exclusive class kill simulation
    // ====================================================================

    describe('VoicePool — exclusive class kill simulation', () => {
        it('pool.release inside forEachActive correctly kills same-class voices', () => {
            // Simulates the exclusive-class kill loop inside Synthesizer.noteOn.
            // Two voices share ExclusiveClass = 1 on channel 0. When a third noteOn
            // arrives with the same class, the first two must be released and the
            // new voice must survive as the sole active voice.
            const excClass = 1;
            const makeExcRegion = (): IRegion => {
                const region = makeLoopingRegion();
                const gens = new Float64Array(region.generators);
                gens[GeneratorType.ExclusiveClass] = excClass;
                return withGenerators(region, gens);
            };

            const pool = new VoicePool(8);
            const chIdx = 0;

            const v1 = pool.acquireVoice();
            v1.noteOn(chIdx, 60, 100, makeExcRegion(), Sr, new Channel(chIdx));
            const v2 = pool.acquireVoice();
            v2.noteOn(chIdx, 62, 100, makeExcRegion(), Sr, new Channel(chIdx));

            expect(pool.activeCount).toBe(2);

            // Simulate Synthesizer.noteOn exclusive-class kill for chIdx, excClass=1.
            pool.forEachActive((v: Voice) => {
                if (v.channel === chIdx && v.region.generators[GeneratorType.ExclusiveClass] === excClass) {
                    pool.release(v);
                }
            });

            // Both same-class voices must have been released.
            expect(pool.activeCount).toBe(0);

            // New voice for the arriving note survives.
            const v3 = pool.acquireVoice();
            v3.noteOn(chIdx, 64, 100, makeExcRegion(), Sr, new Channel(chIdx));
            expect(pool.activeCount).toBe(1);
        });

        it('exclusive class kill does not affect voices on other channels', () => {
            const makeExcRegion = (ec: number): IRegion => {
                const region = makeLoopingRegion();
                const gens = new Float64Array(region.generators);
                gens[GeneratorType.ExclusiveClass] = ec;
                return withGenerators(region, gens);
            };

            const pool = new VoicePool(8);

            // ch0 voice with excClass 1
            const v0 = pool.acquireVoice();
            v0.noteOn(0, 60, 100, makeExcRegion(1), Sr, new Channel(0));
            // ch1 voice with same excClass 1 — must survive a ch0 kill
            const v1 = pool.acquireVoice();
            v1.noteOn(1, 60, 100, makeExcRegion(1), Sr, new Channel(1));

            // Kill only ch0 voices with excClass 1.
            pool.forEachActive((v: Voice) => {
                if (v.channel === 0 && v.region.generators[GeneratorType.ExclusiveClass] === 1) {
                    pool.release(v);
                }
            });

            // v1 (ch1) must still be active.
            expect(v1.isActive).toBe(true);
            expect(pool.activeCount).toBe(1);
        });
    });
});

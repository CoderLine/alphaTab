/**
 * The pitch of `playBeat` against the pitch of the same beat in the song, for a
 * transposed staff, with and without a `notation.transpositionPitches` override and a live
 * track transposition.
 *
 * @target web
 */
import { AlphaTabApiBase } from '@coderline/alphatab/AlphaTabApiBase';
import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import type { Beat } from '@coderline/alphatab/model/Beat';
import { PlayerMode } from '@coderline/alphatab/PlayerSettings';
import { Settings } from '@coderline/alphatab/Settings';
import type { InProcessSynthOutput } from 'test/audio/InProcessSynthOutput';
import { TestPlatform } from 'test/TestPlatform';
import { TestUiFacade } from 'test/visualTests/TestUiFacade';
import { describe, expect, it } from 'vitest';

describe('OneShotPitchTests', () => {
    const sampleRate = 44100;
    const lowKey = 36;
    const highKey = 96;

    async function flush(): Promise<void> {
        for (let i = 0; i < 5; i++) {
            await new Promise<void>(resolve => setImmediate(resolve));
        }
    }

    /** DFT energy at the fundamental of every key in `lowKey..highKey`. */
    function keyProfile(samples: number[], from: number, frames: number): number[] {
        const profile: number[] = [];
        for (let key = lowKey; key <= highKey; key++) {
            const f = 440 * Math.pow(2, (key - 69) / 12);
            const omega = (2 * Math.PI * f) / sampleRate;
            let re = 0;
            let im = 0;
            for (let i = 0; i < frames; i++) {
                const s = samples[(from + i) * 2] + samples[(from + i) * 2 + 1];
                re += s * Math.cos(omega * i);
                im -= s * Math.sin(omega * i);
            }
            profile.push(Math.sqrt(re * re + im * im));
        }
        return profile;
    }

    /** The key shift (semitones) of `b` against `a` maximising the correlation of their profiles. */
    function bestShift(a: number[], b: number[]): number {
        let best = 0;
        let bestScore = -1;
        for (let shift = -12; shift <= 12; shift++) {
            let score = 0;
            for (let i = 0; i < a.length; i++) {
                const j = i + shift;
                if (j >= 0 && j < b.length) {
                    score += a[i] * b[j];
                }
            }
            if (score > bestScore) {
                bestScore = score;
                best = shift;
            }
        }
        return best;
    }

    async function measure(override: number[] | null, live: number): Promise<number> {
        const settings = new Settings();
        settings.core.engine = 'svg';
        settings.core.useWorkers = false;
        settings.player.playerMode = PlayerMode.EnabledSynthesizer;
        if (override) {
            settings.notation.transpositionPitches = override;
        }
        const facade = new TestUiFacade();
        facade.rootContainer.width = 1300;
        const api = new AlphaTabApiBase<unknown>(facade, settings);
        await flush();
        const output = facade.synthOutputs.last as InProcessSynthOutput;
        api.player!.loadSoundFont(await TestPlatform.loadFile('test-data/audio/default.sf2'), false);
        output.runPending();
        const score = ScoreLoader.loadAlphaTex('\\track "T" \\staff {score} \\transpose 3 C4.1', settings);
        const rendered = Promise.withResolvers<void>();
        api.postRenderFinished.on(() => rendered.resolve());
        api.renderScore(score);
        await rendered.promise;
        await flush();
        output.runPending();
        const track = api.score!.tracks[0];
        if (live !== 0) {
            api.changeTrackTranspositionPitch([track], live);
            output.runPending();
        }
        const beat: Beat = track.staves[0].bars[0].voices[0].beats[0];
        const window = 8192;

        output.sink.captured.length = 0;
        output.sink.captureLimit = 20000 * 2;
        api.play();
        output.play(400);
        const song = output.sink.captured.slice();
        api.stop();
        output.runPending();

        api.playBeat(beat);
        output.runPending();
        output.play(400);
        expect(output.sink.oneShots.length).toBe(1);
        const preview: number[] = [];
        for (const v of output.sink.oneShots[0]) {
            preview.push(v);
        }
        api.destroy();

        expect(song.length).toBeGreaterThanOrEqual((2000 + window) * 2);
        expect(preview.length).toBeGreaterThanOrEqual((2000 + window) * 2);
        return bestShift(keyProfile(song, 2000, window), keyProfile(preview, 2000, window));
    }

    it('staff-transposition', async () => {
        expect(await measure(null, 0)).toBe(0);
    });

    it('override', async () => {
        expect(await measure([5], 0)).toBe(0);
    });

    it('live-transposition', async () => {
        expect(await measure(null, 2)).toBe(0);
    });

    it('override-and-live', async () => {
        expect(await measure([5], 2)).toBe(0);
    });
});

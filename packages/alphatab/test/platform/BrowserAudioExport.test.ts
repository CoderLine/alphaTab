/**
 * @target web
 */
import type { AlphaTabApiBase } from '@coderline/alphatab/AlphaTabApiBase';
import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { PlayerMode } from '@coderline/alphatab/PlayerSettings';
import { AlphaTabApi } from '@coderline/alphatab/platform/javascript/AlphaTabApi';
import { Settings } from '@coderline/alphatab/Settings';
import { AudioExportOptions, type IAudioExporter } from '@coderline/alphatab/synth/IAudioExporter';
import { TestPlatform } from 'test/TestPlatform';
import { TestPlatformFacade } from 'test/TestPlatformFacade';
import { TestUiFacade } from 'test/visualTests/TestUiFacade';
import { describe, expect, it } from 'vitest';

describe('BrowserAudioExportTests', () => {
    // the constructor of AlphaTabApi requires a browser
    function exportAudio(
        api: AlphaTabApiBase<unknown>,
        ...args: Parameters<AlphaTabApi['exportAudio']>
    ): Promise<IAudioExporter> {
        return AlphaTabApi.prototype.exportAudio.apply(api as unknown as AlphaTabApi, args);
    }

    async function renderAll(exporter: IAudioExporter): Promise<number[]> {
        const samples: number[] = [];
        let chunk = await exporter.render(500);
        while (chunk) {
            for (const sample of chunk.samples) {
                samples.push(sample);
            }
            chunk = await exporter.render(500);
        }
        exporter.destroy();
        return samples;
    }

    it('options-as-object-literal-without-trackProgram-and-trackBalance', async () => {
        const settings = new Settings();
        settings.core.engine = 'svg';
        settings.player.playerMode = PlayerMode.EnabledSynthesizer;
        const facade = new TestPlatformFacade();
        facade.host.width = 1300;
        const api = TestUiFacade.createTestApi(facade, settings);
        const rendered = Promise.withResolvers<void>();
        api.postRenderFinished.on(() => rendered.resolve());
        api.renderScore(ScoreLoader.loadAlphaTex('\\tempo 240 . C4.4 D4.4 E4.4 F4.4', settings));
        await rendered.promise;
        const soundFonts = [await TestPlatform.loadFile('test-data/audio/default.sf2')];

        const samples = await renderAll(
            await exportAudio(api, {
                soundFonts,
                sampleRate: 22050,
                useSyncPoints: false,
                masterVolume: 0.5,
                metronomeVolume: 1,
                playbackRange: undefined,
                trackVolume: new Map([[0, 0.5]]),
                trackTranspositionPitches: new Map([[0, 2]])
            })
        );

        const options = new AudioExportOptions();
        options.soundFonts = soundFonts;
        options.sampleRate = 22050;
        options.masterVolume = 0.5;
        options.metronomeVolume = 1;
        options.trackVolume.set(0, 0.5);
        options.trackTranspositionPitches.set(0, 2);
        const expected = await renderAll(await exportAudio(api, options));
        expect(expected.some(s => s !== 0)).toBe(true);
        expect(samples).toEqual(expected);
        api.destroy();
    });
});

import * as alphaSkiaModule from '@coderline/alphaskia';
import { AlphaSkiaCanvas, AlphaSkiaImage } from '@coderline/alphaskia';
import type { AlphaTabApiBase } from '@coderline/alphatab/AlphaTabApiBase';
import { AlphaTabError, AlphaTabErrorType } from '@coderline/alphatab/AlphaTabError';
import { Environment } from '@coderline/alphatab/Environment';
import { AlphaTexImporter } from '@coderline/alphatab/importer/AlphaTexImporter';
import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { ByteBuffer } from '@coderline/alphatab/io/ByteBuffer';
import { JsonConverter } from '@coderline/alphatab/model/JsonConverter';
import type { Score } from '@coderline/alphatab/model/Score';
import type { RenderFinishedEventArgs } from '@coderline/alphatab/rendering/RenderFinishedEventArgs';
import { Settings } from '@coderline/alphatab/Settings';
import { Completion } from 'test/Completion';
import { TestPlatform } from 'test/TestPlatform';
import { TestPlatformFacade } from 'test/TestPlatformFacade';
import { PixelMatch, PixelMatchOptions } from 'test/visualTests/PixelMatch';
import { TestUiFacade } from './TestUiFacade';

/**
 * @internal
 */
export class VisualTestRun {
    public width: number;
    public referenceFileName: string;
    public constructor(width: number, referenceFileName: string) {
        this.width = width === -1 ? 1300 : width;
        this.referenceFileName = referenceFileName;
    }
}

/**
 * @internal
 */
export class VisualTestOptions {
    public score: Score;
    public runs: VisualTestRun[];
    public settings: Settings;
    public tracks?: number[];
    public tolerancePercent?: number;
    public prepareFullImage?: (run: VisualTestRun, api: AlphaTabApiBase<unknown>, fullImage: AlphaSkiaCanvas) => void;

    public constructor(score: Score, runs: VisualTestRun[], settings: Settings | undefined) {
        this.score = score;
        this.runs = runs;
        this.settings = settings ?? new Settings();
    }

    public static async file(inputFile: string, runs: VisualTestRun[], settings?: Settings) {
        const inputFileData = await TestPlatform.loadFile(`test-data/visual-tests/${inputFile}`);
        const score: Score = ScoreLoader.loadScoreFromBytes(inputFileData, settings);

        return new VisualTestOptions(score, runs, settings);
    }

    public static tex(tex: string, referenceFileName: string, settings?: Settings) {
        if (!settings) {
            settings = new Settings();
        }

        const importer = new AlphaTexImporter();
        importer.init(ByteBuffer.fromString(tex), settings);
        const score: Score = importer.readScore();

        const o = new VisualTestOptions(score, [new VisualTestRun(1300, referenceFileName)], settings);
        return o;
    }
}

/**
 * @partial
 * @internal
 */
export class VisualTestHelper {
    public static async runVisualTest(
        inputFile: string,
        settings?: Settings,
        configure?: (o: VisualTestOptions) => void
    ): Promise<void> {
        inputFile = `test-data/visual-tests/${inputFile}`;
        const inputFileData = await TestPlatform.loadFile(inputFile);
        const referenceFileName = TestPlatform.changeExtension(inputFile, '.png');
        const score: Score = ScoreLoader.loadScoreFromBytes(inputFileData, settings);

        const o = new VisualTestOptions(score, [new VisualTestRun(-1, referenceFileName)], settings);
        if (configure) {
            configure(o);
        }

        await VisualTestHelper.runVisualTestFull(o);
    }

    public static runVisualTestTex(
        tex: string,
        referenceFileName: string,
        settings?: Settings,
        configure?: (o: VisualTestOptions) => void
    ): Promise<void> {
        const o = VisualTestOptions.tex(tex, referenceFileName, settings);
        if (configure) {
            configure(o);
        }
        return VisualTestHelper.runVisualTestFull(o);
    }

    /**
     * Renders `score` and waits until `finished` returns true: it is called after every layout. It fails with an error
     * of the API object, of `finished`, and without a result after some seconds.
     */
    public static async render(
        api: AlphaTabApiBase<unknown>,
        score: Score,
        tracks: number[],
        finished: () => boolean
    ): Promise<void> {
        const rendered = new Completion<boolean>();
        api.renderer.postRenderFinished.on(() => {
            try {
                if (finished()) {
                    rendered.resolve(true);
                }
            } catch (e) {
                rendered.reject(e as Error);
            }
        });
        api.error.on(e => {
            rendered.reject(new AlphaTabError(AlphaTabErrorType.General, `Failed to render (${e.message})`, e));
        });
        const timeout = TestPlatform.throttle(() => rendered.reject(new Error('Rendering did not complete')), 10000);
        timeout();
        api.renderScore(score, tracks);
        await rendered.promise;
    }

    public static async runVisualTestFull(options: VisualTestOptions): Promise<void> {
        const settings = options.settings ?? new Settings();
        const tracks = options.tracks ?? [0];
        const runs = options.runs;
        let runIndex = 0;

        await VisualTestHelper.prepareAlphaSkia();
        VisualTestHelper.prepareSettingsForTest(settings!);

        const referenceFileData: Uint8Array[] = [];
        for (const run of runs) {
            try {
                referenceFileData.push(await TestPlatform.loadFile(run.referenceFileName));
            } catch {
                referenceFileData.push(new Uint8Array(0));
            }
        }

        const results: RenderFinishedEventArgs[][] = [];
        const totalWidths: number[] = [];
        const totalHeights: number[] = [];
        const platform = new TestPlatformFacade();
        platform.host.width = runs[runIndex++].width;

        const api = TestUiFacade.createTestApi(platform, settings);

        api.renderStarted.on(_ => {
            results.push([]);
            totalWidths.push(0);
            totalHeights.push(0);
        });
        api.renderer.partialRenderFinished.on(e => {
            if (e) {
                results[results.length - 1].push(e);
            }
        });
        api.renderer.renderFinished.on(e => {
            totalWidths[totalWidths.length - 1] = e.totalWidth;
            totalHeights[totalHeights.length - 1] = e.totalHeight;
            results[results.length - 1].push(e);
        });

        // NOTE: on some platforms we serialize/deserialize the score objects
        // this logic does the same just to ensure we get the right result
        const renderScore = JsonConverter.jsObjectToScore(JsonConverter.scoreToJsObject(options.score), settings);
        const lastPartials = new Completion<boolean>();
        await VisualTestHelper.render(api, renderScore, tracks, () => {
            const isLast = runIndex === runs.length;
            // the partials of a layout render in the UI turn after it
            platform.beginInvoke(() => {
                if (isLast) {
                    lastPartials.resolve(true);
                } else {
                    platform.host.width = runs[runIndex++].width;
                    api.triggerResize();
                }
            });
            return isLast;
        });
        await lastPartials.promise;

        try {
            const errors: Error[] = [];
            for (let i = 0; i < results.length; i++) {
                try {
                    await VisualTestHelper.compareVisualResult(
                        runs[i],
                        totalWidths[i],
                        totalHeights[i],
                        results[i],
                        referenceFileData[i]!,
                        api,
                        options
                    );
                } catch (e) {
                    if (e instanceof Error) {
                        errors.push(e);
                    } else {
                        throw e;
                    }
                }
            }

            if (errors.length === 1) {
                throw errors[0];
            }
            if (errors.length > 0) {
                throw new Error(errors.map(e => e.message).join('\n'));
            }
        } finally {
            api.destroy();
        }
    }

    private static _alphaSkiaPrepared: boolean = false;

    static async prepareAlphaSkia() {
        if (VisualTestHelper._alphaSkiaPrepared) {
            return;
        }

        const bravura: ArrayBuffer = (await TestPlatform.loadFile('font/bravura/Bravura.otf')).buffer as ArrayBuffer;
        VisualTestHelper.enableAlphaSkia(bravura);

        const fonts = [
            'font/noto-sans/NotoSans-Regular.otf',
            'font/noto-sans/NotoSans-Italic.otf',
            'font/noto-sans/NotoSans-Bold.otf',
            'font/noto-sans/NotoSans-BoldItalic.otf',
            'font/noto-serif/NotoSerif-Regular.otf',
            'font/noto-serif/NotoSerif-Italic.otf',
            'font/noto-serif/NotoSerif-Bold.otf',
            'font/noto-serif/NotoSerif-BoldItalic.otf',
            'font/noto-music/NotoMusic-Regular.otf',
            'font/noto-sans-math/NotoSansMath-Regular.ttf',
            'font/noto-sans-sc/NotoSansSC-Regular.otf',
            'font/noto-color-emoji/NotoColorEmoji_WindowsCompatible.ttf',
            'font/petaluma/Petaluma.otf'
        ];

        for (const font of fonts) {
            Environment.registerAlphaSkiaCustomFont(await TestPlatform.loadFile(font));
        }

        VisualTestHelper._alphaSkiaPrepared = true;
    }

    /**
     * @target web
     * @partial
     */
    static enableAlphaSkia(bravura: ArrayBuffer) {
        alphaSkiaModule.AlphaSkiaCanvas.switchToFreeTypeFonts();
        Environment.enableAlphaSkia(bravura, alphaSkiaModule);
    }

    static prepareSettingsForTest(settings: Settings) {
        settings.core.engine = 'skia';
        Environment.highDpiFactor = 1; // test data is in scale 1
        settings.core.enableLazyLoading = false;

        settings.display.resources.tablatureFont.families = VisualTestHelper._testFontFamilies('Noto Sans');
        settings.display.resources.graceFont.families = VisualTestHelper._testFontFamilies('Noto Sans');
        settings.display.resources.numberedNotationFont.families = VisualTestHelper._testFontFamilies('Noto Sans');
        settings.display.resources.numberedNotationGraceFont.families = VisualTestHelper._testFontFamilies('Noto Sans');

        for (const f of settings.display.resources.elementFonts.values()) {
            if (f.families.includes('sans-serif')) {
                f.families = VisualTestHelper._testFontFamilies('Noto Sans');
            } else {
                f.families = VisualTestHelper._testFontFamilies('Noto Serif');
            }
        }
    }

    /**
     * The registered test fonts covering every character drawn by the tests, so no font of the operating system is used.
     * Noto Sans Math also has the accidentals and must come after Noto Music.
     */
    private static _testFontFamilies(textFamily: string): string[] {
        return [textFamily, 'Noto Music', 'Noto Sans Math', 'Noto Sans SC', 'Noto Color Emoji'];
    }

    /**
     * Loads `tex` with `settings` and applies `configure`; alphaSkia and the test fonts are
     * ready for rendering afterwards.
     */
    public static async loadTex(
        tex: string,
        settings: Settings,
        configure?: (settings: Settings, score: Score) => void
    ): Promise<Score> {
        await VisualTestHelper.prepareAlphaSkia();
        const score = ScoreLoader.loadAlphaTex(tex, settings);
        if (configure) {
            configure(settings, score);
        }
        return score;
    }

    public static async compareVisualResult(
        run: VisualTestRun,
        totalWidth: number,
        totalHeight: number,
        result: RenderFinishedEventArgs[],
        referenceFileData: Uint8Array,
        api: AlphaTabApiBase<unknown>,
        options: VisualTestOptions
    ): Promise<void> {
        // create final full image
        using actual = new AlphaSkiaCanvas();
        actual.beginRender(totalWidth, totalHeight);
        for (const partialResult of result) {
            if (partialResult.renderResult) {
                using partialCanvas = partialResult.renderResult as AlphaSkiaImage;
                actual.drawImage(
                    partialCanvas,
                    partialResult.x,
                    partialResult.y,
                    partialResult.width,
                    partialResult.height
                );
            }
        }

        if (options.prepareFullImage) {
            options.prepareFullImage!(run, api, actual);
        }

        using actualImage = actual.endRender()!;

        // convert reference image to canvas
        if (referenceFileData.length > 0) {
            using expected = AlphaSkiaImage.decode(referenceFileData.buffer as ArrayBuffer);
            await VisualTestHelper._expectToEqualVisuallyAsync(actualImage, run.referenceFileName, expected, options);
        } else {
            await VisualTestHelper._expectToEqualVisuallyAsync(actualImage, run.referenceFileName, undefined, options);
        }
    }

    private static async _expectToEqualVisuallyAsync(
        actual: AlphaSkiaImage,
        expectedFileName: string,
        expected: AlphaSkiaImage | undefined,
        options: VisualTestOptions
    ): Promise<void> {
        let pass = false;
        let errorMessage = '';
        const oldActual = actual;

        const tolerancePercent = options.tolerancePercent ?? 0;

        if (expected) {
            const sizeMismatch = expected.width !== actual.width || expected.height !== actual.height;
            using resized = sizeMismatch ? VisualTestHelper._resizeWithBorder(actual, expected) : undefined;
            if (resized) {
                actual = resized;
            }

            const actualImageData = actual.readPixels()!;
            const expectedImageData = expected.readPixels()!;

            // do visual comparison
            pass = true;
            errorMessage = '';

            try {
                const pixelMatchOptions = new PixelMatchOptions();
                pixelMatchOptions.threshold = 0.3;
                pixelMatchOptions.includeAA = false;
                pixelMatchOptions.alpha = 1;

                const match = PixelMatch.match(
                    new Uint8Array(expectedImageData),
                    new Uint8Array(actualImageData),
                    expected.width,
                    expected.height,
                    pixelMatchOptions
                );

                // only pixels that are not transparent are relevant for the diff-ratio
                const totalPixels = match.totalPixels - match.transparentPixels;
                const percentDifference = (match.differentPixels / totalPixels) * 100;

                pass = percentDifference <= tolerancePercent;
                // result.pass = match.differentPixels === 0;
                errorMessage = '';

                if (!pass) {
                    const percentDifferenceText = Math.round(percentDifference * 100) / 100;
                    errorMessage = `Difference between original and new image is too big: ${match.differentPixels}/${totalPixels} (${percentDifferenceText}%)`;

                    VisualTestHelper.saveFiles(expectedFileName, oldActual);
                }

                if (sizeMismatch) {
                    errorMessage += `Image sizes do not match: expected ${expected.width}x${expected.height} but got ${oldActual.width}x${oldActual.height}`;
                    pass = false;
                }
            } catch (e) {
                pass = false;
                errorMessage = `Error comparing images: ${e}`;
            }
        } else {
            pass = false;
            errorMessage = `Missing reference image file${expectedFileName}`;
            VisualTestHelper.saveFiles(expectedFileName, oldActual);
        }

        if (!pass) {
            throw new Error(errorMessage);
        }
        VisualTestHelper.deleteFiles(expectedFileName);
    }

    private static _resizeWithBorder(actual: AlphaSkiaImage, expected: AlphaSkiaImage): AlphaSkiaImage {
        using canvas = new AlphaSkiaCanvas();
        canvas.beginRender(expected.width, expected.height);
        canvas.drawImage(actual, 0, 0, expected.width, expected.height);
        canvas.color = AlphaSkiaCanvas.rgbaToColor(255, 0, 0, 255);
        canvas.lineWidth = 2;
        canvas.strokeRect(0, 0, expected.width, expected.height);
        return canvas.endRender()!;
    }

    static saveFiles(expectedFilePath: string, actual: AlphaSkiaImage): void {
        const actualData = actual.toPng()!;
        const actualFile = TestPlatform.changeExtension(expectedFilePath, '.new.png');
        TestPlatform.saveFile(actualFile, new Uint8Array(actualData));
    }

    static deleteFiles(expectedFilePath: string): void {
        const diffFileName = TestPlatform.changeExtension(expectedFilePath, '.diff.png');
        TestPlatform.deleteFile(diffFileName);

        const actualFile = TestPlatform.changeExtension(expectedFilePath, '.new.png');
        TestPlatform.deleteFile(actualFile);
    }

    static createFileName(oldName: string, part: string) {
        oldName = oldName.split('\\').join('/');
        let i = oldName.lastIndexOf('/');
        if (i >= 0) {
            oldName = oldName.substr(i + 1);
        }

        if (part.length > 0) {
            part = `-${part}`;
        }

        i = oldName.lastIndexOf('.');
        if (i >= 0) {
            oldName = oldName.substr(0, i) + part + oldName.substr(i);
        } else {
            oldName += part;
        }
        return oldName;
    }
}

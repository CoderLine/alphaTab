import { Environment } from '@coderline/alphatab/Environment';
import { EventEmitterOfT, type IEventEmitterOfT } from '@coderline/alphatab/EventEmitter';
import { Logger } from '@coderline/alphatab/Logger';
import { FontParser } from '@coderline/alphatab/model/Font';
import { WebFontCollector } from '@coderline/alphatab/platform/javascript/WebFontCollector';

/**
 * This small utility helps to detect whether a particular font is already loaded.
 * @target web
 * @internal
 */
export class FontLoadingChecker {
    /**
     * The text the fonts are loaded for: Basic Latin to Latin Extended-B. Of a font split into `unicode-range`
     * subsets, the faces covering it are loaded.
     */
    public static readonly sampleText: string = 'AZaz09 ÄÖÜß ĀŁőŽ ƒȘ';

    private readonly _document: Document;
    private readonly _originalFamilies: string[];
    private readonly _families: string[];
    private readonly _variants: string[];

    private _loadError: Error | null = null;
    private _isStarted: boolean = false;
    public isFontLoaded: boolean = false;

    /**
     * Fired once with the family of the list whose regular face is available.
     */
    public fontLoaded: IEventEmitterOfT<string> = new EventEmitterOfT<string>();

    /**
     * Fired once no family of the list can be loaded, also for handlers registered later. A slow font never fires it.
     */
    public readonly fontLoadFailed: IEventEmitterOfT<Error> = new EventEmitterOfT<Error>(() => this._loadError);

    /**
     * @param document The document whose fonts are checked.
     * @param families The family list in order of preference.
     * @param variants The CSS `font-style` and `font-weight` values of every face in use, like `italic bold`. The
     * regular face is `normal normal` if listed, otherwise the first variant. A family counts as loaded once its
     * regular face is loaded and the other variants settled, waiting at most {@link WebFontCollector.budgetMillis}
     * for them. Only a regular face which fails or is not loaded within 5 seconds switches to the next family.
     */
    public constructor(document: Document, families: string[], variants: string[] = ['normal normal']) {
        this._document = document;
        this._originalFamilies = families.slice();
        this._families = families.slice();
        const listed = variants.length > 0 ? variants : ['normal normal'];
        this._variants = listed.includes('normal normal')
            ? ['normal normal', ...listed.filter(v => v !== 'normal normal')]
            : listed.slice();
    }

    public checkForFontAvailability(): void {
        if (Environment.isRunningInWorker) {
            // no web fonts in web worker
            this.isFontLoaded = false;
            return;
        }

        if (this._isStarted) {
            return;
        }

        this._isStarted = true;
        const fonts = (this._document as any).fonts;
        let failCounterId: number = 0;
        const startFailCounter = () => {
            window.clearInterval(failCounterId);
            let failCounter: number = 0;
            failCounterId = window.setInterval(() => {
                failCounter++;
                Logger.warning(
                    'Rendering',
                    `Could not load font '${this._families[0]}' within ${failCounter * 5} seconds`
                );
                // WebKit tries the next `src` of a face only when it is asked again
                fonts.load(this._fontStrings(this._families[0])[0], FontLoadingChecker.sampleText).catch(() => {});
                if (this._families.length > 1) {
                    errorHandler(this._families[0], 'Timeout');
                }
            }, 5000);
        };

        Logger.debug('Font', `Start checking for font availablility: ${this._families.join(', ')}`);

        const errorHandler = (family: string, e: unknown) => {
            if (this.isFontLoaded || family !== this._families[0]) {
                return;
            }
            if (this._families.length > 1) {
                Logger.debug('Font', `[${family}] Loading Failed, switching to ${this._families[1]}`, e);
                this._families.shift();
                startFailCounter();
                window.setTimeout(() => {
                    // tslint:disable-next-line: no-floating-promises
                    checkFont(this._families[0]);
                }, 0);
            } else {
                Logger.error('Font', `[${this._originalFamilies.join(',')}] Loading Failed, rendering cannot start`, e);
                window.clearInterval(failCounterId);
                this._loadError = e as Error;
                (this.fontLoadFailed as EventEmitterOfT<Error>).trigger(this._loadError);
            }
        };

        const successHandler = (family: string) => {
            if (this.isFontLoaded) {
                return;
            }
            Logger.debug('Font', `[${family}] Font API signaled available`);
            this.isFontLoaded = true;
            window.clearInterval(failCounterId);
            (this.fontLoaded as EventEmitterOfT<string>).trigger(family);
        };

        const checkFont = async (family: string) => {
            // `fonts.check()` cannot replace the loads: Chromium reports unloaded web faces as available when a
            // local font has the same family name.
            const fontStrings = this._fontStrings(family);
            const states: ('pending' | 'loaded' | 'failed')[] = fontStrings.map(() => 'pending');
            const loads = fontStrings.map((f, i) =>
                (fonts.load(f, FontLoadingChecker.sampleText) as Promise<FontFace[]>).then(
                    () => {
                        states[i] = 'loaded';
                    },
                    (e: unknown) => {
                        states[i] = 'failed';
                        if (i === 0) {
                            errorHandler(family, e);
                        } else if (states[0] !== 'failed' && family === this._families[0]) {
                            Logger.warning(
                                'Font',
                                `[${family}] Could not load the face '${this._variants[i]}', the browser synthesizes it`,
                                e
                            );
                        }
                    }
                )
            );
            await loads[0];
            if (states[0] !== 'loaded' || this.isFontLoaded || family !== this._families[0]) {
                return;
            }
            window.clearInterval(failCounterId);

            let timeoutId: number = 0;
            await Promise.race([
                Promise.all(loads),
                new Promise<void>(resolve => {
                    timeoutId = window.setTimeout(resolve, WebFontCollector.budgetMillis);
                })
            ]);
            window.clearTimeout(timeoutId);
            const pending = this._variants.filter((_, i) => states[i] === 'pending');
            if (pending.length > 0) {
                Logger.warning(
                    'Font',
                    `[${family}] Rendering starts without the faces ${pending.map(v => `'${v}'`).join(', ')}, which did not load within ${WebFontCollector.budgetMillis / 1000} seconds`
                );
            }

            Logger.debug('Font', `[${family}] Font API signaled loaded`);
            if (
                await this._isFontAvailable(
                    family,
                    fontStrings.filter((_, i) => states[i] === 'loaded')
                )
            ) {
                successHandler(family);
            } else {
                errorHandler(family, new Error('Font not available'));
            }
        };

        // a font of the page can stay pending, it must not block the score
        const pageFontsTimeout = new Promise<void>(resolve => {
            window.setTimeout(resolve, 5000);
        });
        Promise.race([fonts.ready, pageFontsTimeout]).then(() => {
            startFailCounter();
            // tslint:disable-next-line: no-floating-promises
            checkFont(this._families[0]);
        });
    }

    private _fontStrings(family: string): string[] {
        const quoted = FontParser.quoteFont(family);
        return this._variants.map(v => `${v} 1em ${quoted}`);
    }

    private _areAllAvailable(fontStrings: string[]): boolean {
        for (const f of fontStrings) {
            if (!(this._document as any).fonts.check(f)) {
                return false;
            }
        }
        return true;
    }

    private _isFontAvailable(family: string, fontStrings: string[]): Promise<boolean> {
        return new Promise<boolean>(resolve => {
            if (this._areAllAvailable(fontStrings)) {
                resolve(true);
                return;
            }
            // In some very rare occasions Chrome reports false for the font.
            // in this case we try to force some refresh and reload by creating an element with this font.
            Logger.debug('Font', `Font ${family} not available, creating test element to trigger load`);
            const doc = this._document;
            const testElement = doc.createElement('div');
            testElement.style.opacity = '0';
            testElement.style.position = 'absolute';
            testElement.style.top = '0';
            testElement.style.left = '0';
            for (const fontString of fontStrings) {
                const variantElement = doc.createElement('span');
                variantElement.style.font = fontString;
                variantElement.textContent = `Trigger ${family} load`;
                testElement.appendChild(variantElement);
            }
            doc.body.appendChild(testElement);
            window.setTimeout(() => {
                doc.body.removeChild(testElement);
                resolve(this._areAllAvailable(fontStrings));
            }, 200);
        });
    }
}

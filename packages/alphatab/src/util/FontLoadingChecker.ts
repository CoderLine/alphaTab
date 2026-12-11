import { type IEventEmitterOfT, EventEmitterOfT } from '@coderline/alphatab/EventEmitter';
import { Logger } from '@coderline/alphatab/Logger';
import { Environment } from '@coderline/alphatab/Environment';
import { WebFontCollector } from '@coderline/alphatab/platform/javascript/WebFontCollector';

/**
 * This small utility helps to detect whether a particular font is already loaded.
 * @target web
 * @internal
 */
export class FontLoadingChecker {
    private _originalFamilies: string[];
    private _families: string[];
    private _variants: string[];

    private _isStarted: boolean = false;
    public isFontLoaded: boolean = false;

    /**
     * The faces the page uses for the variants of the loaded family, filled once {@link isFontLoaded} is true.
     */
    public loadedFaces: FontFace[] = [];

    /**
     * Fired once with the family of the list which is available in all variants.
     */
    public fontLoaded: IEventEmitterOfT<string> = new EventEmitterOfT<string>();

    /**
     * @param families The family list in order of preference.
     * @param variants The CSS `font-style` and `font-weight` values of every face in use, like `italic bold`.
     * The font counts as loaded once the loads of all variants of one family settled, trying the families in order.
     */
    public constructor(families: string[], variants: string[] = ['normal normal']) {
        this._originalFamilies = families.slice();
        this._families = families.slice();
        this._variants = variants.length > 0 ? variants.slice() : ['normal normal'];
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
        let failCounter: number = 0;
        const failCounterId: number = window.setInterval(() => {
            Logger.warning(
                'Rendering',
                `Could not load font '${this._families[0]}' within ${(failCounter + 1) * 5} seconds`
            );

            // try loading next font if there are more than 1 left
            if (this._families.length > 1) {
                this._families.shift();
                failCounter = 0;
            } else {
                failCounter++;
            }
        }, 5000);

        Logger.debug('Font', `Start checking for font availablility: ${this._families.join(', ')}`);

        const errorHandler = (e: unknown) => {
            if (this.isFontLoaded) {
                return;
            }
            if (this._families.length > 1) {
                Logger.debug('Font', `[${this._families[0]}] Loading Failed, switching to ${this._families[1]}`, e);
                this._families.shift();
                window.setTimeout(() => {
                    // tslint:disable-next-line: no-floating-promises
                    checkFont();
                }, 0);
            } else {
                Logger.error('Font', `[${this._originalFamilies.join(',')}] Loading Failed, rendering cannot start`, e);
                window.clearInterval(failCounterId);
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

        const checkFont = async () => {
            // `fonts.check()` cannot replace the loads: Chromium reports unloaded web faces as available when a
            // local font has the same family name.
            const family = this._families[0];
            const results = await Promise.allSettled(
                this._fontStrings(family).map(f => (document as any).fonts.load(f) as Promise<FontFace[]>)
            );
            const faces: FontFace[] = [];
            for (const r of results) {
                if (r.status === 'rejected') {
                    errorHandler(r.reason);
                    return;
                }
                faces.push(...r.value);
            }

            Logger.debug('Font', `[${family}] Font API signaled loaded`);
            if (await this._isFontAvailable(family, true)) {
                this.loadedFaces = faces;
                successHandler(family);
            } else {
                errorHandler('Font not available');
            }
        };

        (document as any).fonts.ready.then(() => {
            // tslint:disable-next-line: no-floating-promises
            checkFont();
        });
    }

    private _fontStrings(family: string): string[] {
        const quoted = WebFontCollector.quoteFamily(family);
        return this._variants.map(v => `${v} 1em ${quoted}`);
    }

    private static _areAllAvailable(fontStrings: string[]): boolean {
        for (const f of fontStrings) {
            if (!(document as any).fonts.check(f)) {
                return false;
            }
        }
        return true;
    }

    private _isFontAvailable(family: string, advancedCheck: boolean): Promise<boolean> {
        return new Promise<boolean>(resolve => {
            const fontStrings = this._fontStrings(family);
            if (FontLoadingChecker._areAllAvailable(fontStrings)) {
                resolve(true);
            } else if (advancedCheck) {
                // In some very rare occasions Chrome reports false for the font.
                // in this case we try to force some refresh and reload by creating an element with this font.
                Logger.debug('Font', `Font ${family} not available, creating test element to trigger load`);
                const testElement = document.createElement('div');
                testElement.style.opacity = '0';
                testElement.style.position = 'absolute';
                testElement.style.top = '0';
                testElement.style.left = '0';
                for (const fontString of fontStrings) {
                    const variantElement = document.createElement('span');
                    variantElement.style.font = fontString;
                    variantElement.textContent = `Trigger ${family} load`;
                    testElement.appendChild(variantElement);
                }
                document.body.appendChild(testElement);
                setTimeout(() => {
                    document.body.removeChild(testElement);
                    resolve(FontLoadingChecker._areAllAvailable(fontStrings));
                }, 200);
            } else {
                resolve(false);
            }
        });
    }
}

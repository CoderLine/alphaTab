/**
 * Pins that a text font loaded by the page outdates the text measurements taken before.
 *
 * @target web
 */
import { BrowserPlatformFacade } from '@coderline/alphatab/platform/javascript/BrowserPlatformFacade';
import { FontSizes } from '@coderline/alphatab/platform/svg/FontSizes';
import { TextFontsVersion } from '@coderline/alphatab/platform/TextFontsVersion';
import { describe, expect, it } from 'vitest';

describe('BrowserTextFontLoadTests', () => {
    it('loaded-text-font-increments-the-fonts-version', () => {
        const family = 'alphaTab-test-loaded-text-font';
        // the constructor requires a browser; the member under test only needs these fields
        const facade = Object.create(BrowserPlatformFacade.prototype) as BrowserPlatformFacade;
        const internals = facade as unknown as Record<string, unknown>;
        internals._isDestroyed = false;
        internals._updateCanRender = () => {};
        const version = TextFontsVersion.current;
        try {
            (internals._onTextFontLoaded as (family: string) => void).call(facade, family);
            expect(TextFontsVersion.current).toBeGreaterThan(version);
        } finally {
            FontSizes.fontSizeLookupTables.delete(family);
        }
    });
});

import { Logger } from '@coderline/alphatab/Logger';
import { LogLevel } from '@coderline/alphatab/LogLevel';
import { DeprecatedSoundFontUrls } from '@coderline/alphatab/synth/DeprecatedSoundFontUrls';
import { WarningCollectingLogger } from 'test/WarningCollectingLogger';
import { describe, expect, it } from 'vitest';

describe('DeprecatedSoundFontUrlsTests', () => {
    function warnings(urls: string[]): string[] {
        const previous = Logger.log;
        const previousLevel = Logger.logLevel;
        const logger = new WarningCollectingLogger();
        Logger.log = logger;
        Logger.logLevel = LogLevel.Info;
        try {
            const check = new DeprecatedSoundFontUrls();
            for (const url of urls) {
                check.check(url);
            }
        } finally {
            Logger.log = previous;
            Logger.logLevel = previousLevel;
        }
        return logger.warnings;
    }

    it('sonivox-file-names', () => {
        expect(DeprecatedSoundFontUrls.isDeprecated('/soundfont/sonivox.sf2')).toBe(true);
        expect(DeprecatedSoundFontUrls.isDeprecated('/soundfont/sonivox.sf3')).toBe(true);
        expect(DeprecatedSoundFontUrls.isDeprecated('sonivox.sf3')).toBe(true);
        expect(
            DeprecatedSoundFontUrls.isDeprecated(
                'https://cdn.jsdelivr.net/npm/@coderline/alphatab@1.9.0/dist/soundfont/Sonivox.SF3'
            )
        ).toBe(true);
        expect(DeprecatedSoundFontUrls.isDeprecated('/soundfont/sonivox.sf3?v=2#start')).toBe(true);
        expect(DeprecatedSoundFontUrls.isDeprecated('/soundfont/sonivox.sf3#start')).toBe(true);
    });

    it('other-file-names', () => {
        expect(DeprecatedSoundFontUrls.isDeprecated('/soundfont/default.sf3')).toBe(false);
        expect(DeprecatedSoundFontUrls.isDeprecated('/soundfont/my-sonivox.sf2')).toBe(false);
        expect(DeprecatedSoundFontUrls.isDeprecated('/sonivox.sf3/default.sf3')).toBe(false);
        expect(DeprecatedSoundFontUrls.isDeprecated('/soundfont/default.sf3?file=sonivox.sf3')).toBe(false);
        expect(DeprecatedSoundFontUrls.isDeprecated('')).toBe(false);
    });

    it('warns-once-per-url', () => {
        const logged = warnings([
            '/soundfont/sonivox.sf3',
            '/soundfont/default.sf3',
            '/soundfont/sonivox.sf3',
            '/soundfont/sonivox.sf2'
        ]);
        expect(logged.length).toBe(2);
        expect(logged[0].indexOf('/soundfont/sonivox.sf3') >= 0).toBe(true);
        expect(logged[0].indexOf('default.sf3') >= 0).toBe(true);
        expect(logged[0].indexOf('2.0') >= 0).toBe(true);
        expect(logged[1].indexOf('/soundfont/sonivox.sf2') >= 0).toBe(true);
    });

    it('each-instance-warns', () => {
        expect(warnings(['/soundfont/sonivox.sf3']).length).toBe(1);
        expect(warnings(['/soundfont/sonivox.sf3']).length).toBe(1);
    });
});

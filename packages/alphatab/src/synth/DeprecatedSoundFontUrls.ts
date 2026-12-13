import { Logger } from '@coderline/alphatab/Logger';

/**
 * Warns when a SoundFont is loaded from the URL of a bundled SoundFont that alphaTab 2.0 removes.
 * @internal
 */
export class DeprecatedSoundFontUrls {
    private readonly _warnedUrls: Set<string> = new Set<string>();

    /**
     * Logs a deprecation warning when {@link isDeprecated} holds for `url`, at most once per URL
     * for this instance.
     * @returns Whether this call logged the warning.
     */
    public check(url: string): boolean {
        if (this._warnedUrls.has(url) || !DeprecatedSoundFontUrls.isDeprecated(url)) {
            return false;
        }
        this._warnedUrls.add(url);
        Logger.warning(
            'AlphaSynth',
            `The SoundFont ${url} is deprecated: alphaTab 2.0 no longer ships sonivox.sf2 and sonivox.sf3. Load default.sf3 from the same folder instead (soundfont/default.sf3 in the alphaTab package).`
        );
        return true;
    }

    /**
     * Whether the file name of `url`, without query and fragment and ignoring case, is
     * `sonivox.sf2` or `sonivox.sf3`.
     */
    public static isDeprecated(url: string): boolean {
        let end = url.length;
        const query = url.indexOf('?');
        if (query >= 0) {
            end = query;
        }
        const fragment = url.indexOf('#');
        if (fragment >= 0 && fragment < end) {
            end = fragment;
        }
        const path = url.substring(0, end);
        const fileName = path.substring(path.lastIndexOf('/') + 1).toLowerCase();
        return fileName === 'sonivox.sf2' || fileName === 'sonivox.sf3';
    }
}

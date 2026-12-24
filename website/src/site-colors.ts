import type { Settings } from '@coderline/alphatab';

/**
 * The colors every score on the site shares. `--at-accent` follows the color mode; a printed score,
 * which does not know the variable, gets the light value.
 *
 * Every page loads this module, so it imports only types: an import of alphaTab adds its code to every page.
 */
export function applySiteColors(settings: Settings): void {
    settings.fillFromJson({ display: { resources: { barNumberColor: 'var(--at-accent, #3b6db8)' } } });
}

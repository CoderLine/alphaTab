// Shared by the React components and docusaurus.config.mts (head script), so it must stay free of
// React and Docusaurus client imports.

export const PLATFORMS = ['js', 'net', 'kotlin'] as const;
export type PlatformId = (typeof PLATFORMS)[number];
export const DEFAULT_PLATFORM: PlatformId = 'js';

/** Same key as `<Tabs groupId="platform">`, so both share one choice. */
export const PLATFORM_STORAGE_KEY = 'docusaurus.tab.platform';
export const PLATFORM_QUERY_KEY = 'platform';

export type PlatformSwitchVariant = 'app' | 'runtime';

export const PLATFORM_LABELS: Record<PlatformSwitchVariant, Record<PlatformId, string>> = {
    app: { js: 'Web', net: '.NET (Avalonia)', kotlin: 'Android (Compose)' },
    runtime: { js: 'Node.js', net: '.NET', kotlin: 'JVM (Kotlin)' },
};

export function toPlatform(value: string | null | undefined): PlatformId | null {
    return PLATFORMS.includes(value as PlatformId) ? (value as PlatformId) : null;
}

/**
 * Inline script for the start of `<body>` that sets `<html data-platform>` from `?platform=`
 * or the stored choice before the first paint. Mirrors Docusaurus' own color mode script.
 */
export function platformInlineScript(siteStorage: { type: string; namespace: string }): string {
    const storageKey = JSON.stringify(PLATFORM_STORAGE_KEY + siteStorage.namespace);
    const storageType = JSON.stringify(siteStorage.type);
    return `(function () {
  var valid = ${JSON.stringify(PLATFORMS)};
  function read() {
    var query = new URLSearchParams(window.location.search).get(${JSON.stringify(PLATFORM_QUERY_KEY)});
    if (valid.indexOf(query) >= 0) { return query; }
    try { return window[${storageType}].getItem(${storageKey}); } catch (e) { return null; }
  }
  var platform = read();
  if (valid.indexOf(platform) >= 0) { document.documentElement.setAttribute('data-platform', platform); }
})();`;
}

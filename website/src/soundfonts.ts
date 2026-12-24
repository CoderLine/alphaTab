import type { SoundFontEntry } from '@coderline/alphatab-ui';

/** The SoundFonts the site offers; `url` is relative to the site root. */
export const SITE_SOUNDFONTS: readonly SoundFontEntry[] = [
    {
        id: 'default',
        label: 'Standard',
        description: 'GeneralUser GS 2.0.3, General MIDI set (alphaTab default)',
        url: 'soundfont/default.sf3',
        sizeBytes: 4_305_944,
        attribution: {
            author: 'S. Christian Collins',
            license: 'GeneralUser GS License: free for any use, including commercial use and modification',
            href: 'https://www.schristiancollins.com/generaluser.php',
        },
    },
    {
        id: 'generaluser-gs',
        label: 'High quality',
        description: 'GeneralUser GS 2.0.3, complete bank with the GS variations',
        url: 'files/soundfonts/GeneralUser-GS.v2.0.3.sf3',
        sizeBytes: 9_126_642,
        attribution: {
            author: 'S. Christian Collins',
            license: 'GeneralUser GS License: free for any use, including commercial use and modification',
            href: 'https://www.schristiancollins.com/generaluser.php',
        },
    },
];

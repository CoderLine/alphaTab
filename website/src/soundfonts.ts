import type { SoundFontEntry } from '@coderline/alphatab-ui';

/** The SoundFonts the site offers; `url` is absolute or relative to the site root. */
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
        id: 'alex-gm',
        label: 'High quality',
        description: "Alex's GM 1.3, large and realistic General MIDI set",
        url: 'https://demo.alphatab.net/files/Alex-GM.v1.3.sf3',
        sizeBytes: 74_844_196,
        attribution: {
            author: 'Alex Beneventi',
            license: 'CC BY 3.0, samples converted to Ogg Vorbis (SF3)',
            href: 'https://musical-artifacts.com/artifacts/1390',
        },
    },
];

import * as alphaTab from '@coderline/alphatab';
import type { PropertyDefinition } from '@coderline/alphatab-alphatex/types';

export const beatLyrics: PropertyDefinition = {
    property: 'lyrics',
    snippet: 'lyrics "$1"$0',
    shortDescription: 'Lyrics',
    longDescription: `
    Sets the syllable sung on this beat.

    This is an alternative to the \`\\lyrics\` metadata for writing the syllables directly on the beats. The value sets the syllable of the given verse (default: the first) of the voice at this beat; the verse is added to the staff if it does not exist yet. Rests have no syllables.

    The value is one syllable in the [lyric syntax](https://alphatab.net/docs/alphatex/staff-metadata#lyrics), spaces belong to the syllable: \`"re-"\` is \`re\` followed by a hyphen, \`"love_"\` is \`love\` held with a melisma line, \`"di~a"\` is an elision.
    `,
    signatures: [
        {
            parameters: [
                {
                    name: 'text',
                    shortDescription: 'The syllable in lyric syntax',
                    type: alphaTab.importer.alphaTex.AlphaTexNodeType.String,
                    parseMode: alphaTab.importer.alphaTex.ArgumentListParseTypesMode.Required
                }
            ]
        },
        {
            parameters: [
                {
                    name: 'line',
                    shortDescription: 'The index of the verse, starting at 0',
                    type: alphaTab.importer.alphaTex.AlphaTexNodeType.Number,
                    parseMode: alphaTab.importer.alphaTex.ArgumentListParseTypesMode.Required
                },
                {
                    name: 'text',
                    shortDescription: 'The syllable in lyric syntax',
                    type: alphaTab.importer.alphaTex.AlphaTexNodeType.String,
                    parseMode: alphaTab.importer.alphaTex.ArgumentListParseTypesMode.Required
                }
            ]
        }
    ],
    examples: `
        C4 {lyrics "Do"}
        D4 {lyrics "Re"}
        E4 {lyrics "Glo-"}
        F4 {lyrics "ri-"} |
        G4 {lyrics 0 "a" lyrics 1 "G"}
        A4 {lyrics 0 "La" lyrics 1 "A"}
        B4 {lyrics 0 "Ti_" lyrics 1 "B"}
        C5
        `
};

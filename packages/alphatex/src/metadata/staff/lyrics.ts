import * as alphaTab from '@coderline/alphatab';
import type { MetadataTagDefinition } from '@coderline/alphatab-alphatex/types';
import { properties } from '@coderline/alphatab-alphatex/common';

export const lyrics: MetadataTagDefinition = {
    tag: '\\lyrics',
    snippet: '\\lyrics "{$1}"$0',
    shortDescription: 'Add a verse of lyrics to the current staff.',
    longDescription: `
    Adds a verse of lyrics to the staff where it is written. Every \`\\lyrics\` adds one verse; the verses of a voice are shown in rows in the order they are written.

    The syllables of the verse are spread across the beats of the voice: syllable 1 is sung on the first beat of the start bar that is not a rest, syllable 2 on the next one, and so on. Tied notes and grace notes get a syllable too. The lyric syntax is the one of Guitar Pro with a few additions:

    | Written | Meaning |
    |---|---|
    | \`Joy to the world\` | Four syllables on four beats. |
    | \`re-ceive\` | \`re\` and \`ceive\`, joined by a hyphen. |
    | \`love_\` | \`love\`, held over the following beats with empty syllables (melisma line). |
    | \`Do  Mi\` | Two spaces: the beat between gets no syllable. |
    | \`glo- - - ri-a\` | A lone \`-\` is an empty syllable inside a hyphenated word. |
    | \`love_ _ _\` | A lone \`_\` is an empty syllable inside a melisma. |
    | \`world,+and\` | \`+\` is a space inside a syllable: "world, and" on one beat. |
    | \`[Chorus]\` | A comment at the start of a syllable, not shown. |
    | \`di~a\` | An elision: two vowels sung on one note, shown with an undertie. |
    | \`\\-\` \`\\_\` \`\\+\` \`\\~\` \`\\[\` \`\\\\\` | The character itself, without its special meaning. |

    A \`-\` at the start of a syllable is an empty syllable of its own, so \`re -ceive\` occupies three beats. Write a syllable that starts with a dash as \`\\-\`.

    Inside an alphaTex string a backslash is written twice: \`\\lyrics "C\\\\+\\\\+ is fun"\` shows "C++" on the first beat.
    `,
    signatures: [
        {
            parameters: [
                {
                    name: 'lyrics',
                    shortDescription: 'The verse in lyric syntax',
                    type: alphaTab.importer.alphaTex.AlphaTexNodeType.String,
                    parseMode: alphaTab.importer.alphaTex.ArgumentListParseTypesMode.Required
                }
            ]
        },
        {
            parameters: [
                {
                    name: 'startBar',
                    shortDescription: 'The index of the bar in which the verse starts',
                    type: alphaTab.importer.alphaTex.AlphaTexNodeType.Number,
                    parseMode: alphaTab.importer.alphaTex.ArgumentListParseTypesMode.Required
                },
                {
                    name: 'lyrics',
                    shortDescription: 'The verse in lyric syntax',
                    type: alphaTab.importer.alphaTex.AlphaTexNodeType.String,
                    parseMode: alphaTab.importer.alphaTex.ArgumentListParseTypesMode.Required
                }
            ]
        }
    ],
    examples: [
        `
        \\title "With Lyrics"
        \\instrument piano
        \\lyrics "Do Re Mi Fa So La Ti"
        C4 D4 E4 F4 | G4 A4 B4 r
        `,
        `
        \\title "Combine Syllables (and empty beats)"
        \\instrument piano
        \\lyrics "Do+Do  Mi+Mi"
        C4 C4 E4 E4
        `,
        `
        \\title "Hyphens, Melismas and Elisions"
        \\instrument piano
        \\lyrics "Glo- - - ri-a in ex-cel-sis De~o_ _"
        C4 D4 E4 F4 | G4 A4 B4 C5 | D5 C5 B4 A4
        `,
        `
        \\title "Start Later"
        \\instrument piano
        \\lyrics 2 "Do Re Mi Fa So La Ti"
        r r r r | r r r r |
        C4 D4 E4 F4 | G4 A4 B4 r
        `,
        `
        \\title "Comment"
        \\subtitle "Useful when loading lyrics from a different source"
        \\instrument piano
        \\lyrics "[This is a comment]Do Re Mi Fa"
        C4 D4 E4 F4        
        `
    ],
    properties: properties({
        property: 'voice',
        snippet: 'voice $1$0',
        shortDescription: 'Sets the voice the verse is sung on.',
        longDescription: `Sets the index of the voice on which the syllables of the verse are sung. Without it, the verse is sung on the first voice (index 0).`,
        signatures: [
            {
                parameters: [
                    {
                        name: 'index',
                        shortDescription: 'The index of the voice, starting at 0',
                        parseMode: alphaTab.importer.alphaTex.ArgumentListParseTypesMode.Required,
                        type: alphaTab.importer.alphaTex.AlphaTexNodeType.Number
                    }
                ]
            }
        ],
        examples: `
            \\track "Choir"
            \\instrument "Choir Aahs"
            \\lyrics "Glo-ri-a"
            \\lyrics "Ah_ _" { voice 1 }
            \\voice
            C5 D5 E5 F5
            \\voice
            C4.2 G3.2
            `
    })
};

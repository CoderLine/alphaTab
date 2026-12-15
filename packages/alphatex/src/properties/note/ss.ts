import * as alphaTab from '@coderline/alphatab';
import type { PropertyDefinition } from '@coderline/alphatab-alphatex/types';

export const ss: PropertyDefinition = {
    property: 'ss',
    snippet: 'ss',
    shortDescription: 'Slide (shift)',
    longDescription: `
    Adds a shift slide effect to the note.

    Without ID the slide leads to the note on the same string on the next beat. Without such a note it is drawn and
    played as a slide out downwards. With an ID it leads to the other note of the staff with the same ID on the same
    string: \`3.3{ss 1} 0.2 5.3{ss 1}\`. Every ID is used by two notes; afterwards it can start a new link.
    `,
    signatures: [
        {
            parameters: []
        },
        {
            description: 'Links the note explicitly with the other note that has the same link ID.',
            parameters: [
                {
                    name: 'id',
                    shortDescription: 'The ID of the link. The earlier of the two notes with this ID starts the slide, the later one is its target.',
                    type: alphaTab.importer.alphaTex.AlphaTexNodeType.Number,
                    parseMode: alphaTab.importer.alphaTex.ArgumentListParseTypesMode.Required
                }
            ]
        },
        {
            description: 'Links the note explicitly with the other note that has the same link ID.',
            parameters: [
                {
                    name: 'id',
                    shortDescription: 'The ID of the link. The earlier of the two notes with this ID starts the slide, the later one is its target.',
                    type: alphaTab.importer.alphaTex.AlphaTexNodeType.String,
                    parseMode: alphaTab.importer.alphaTex.ArgumentListParseTypesMode.Required
                }
            ]
        }
    ],
    examples: 
        `
        3.3{sl} 4.3 3.3{ss} 4.3 |
        3.3{sib} 3.3{sia} 3.3{sou} 3.3{sod} |
        3.3{sib sou} 3.3{sib sod} 3.3{sia sod} 3.3{sia sou} |
        x.3{psd} 3.3 |
        x.3{psu} 3.3 |
        3.3{sl 1} 0.2 5.3{sl 1} 3.3{ss 2} 0.2 5.3{ss 2}
        `
};

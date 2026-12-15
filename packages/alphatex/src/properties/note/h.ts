import * as alphaTab from '@coderline/alphatab';
import type { PropertyDefinition } from '@coderline/alphatab-alphatex/types';

export const h: PropertyDefinition = {
    property: 'h',
    snippet: 'h',
    shortDescription: 'Hammer-On/Pull-Off',
    longDescription: `
    Applies a hammer-on or pull-off effect to the note.

    Without ID the hammer-on or pull-off leads to the note on the same string on the next beat, or else to a left-hand
    tapped note on that beat. Without such a note it is drawn as a short arc after the note.
    With an ID it leads to the other note of the staff with the same ID: \`3.3{h 1} 0.2 5.3{h 1}\` hammers on from
    fret 3 to fret 5 over the note on string 2. Both notes need the same string, unless the destination is left-hand
    tapped. Every ID is used by two notes; afterwards it can start a new link.

    The fret of the destination defines whether it is a hammer-on or pull-off.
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
                    shortDescription: 'The ID of the link. The earlier of the two notes with this ID starts the hammer-on or pull-off, the later one is its destination.',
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
                    shortDescription: 'The ID of the link. The earlier of the two notes with this ID starts the hammer-on or pull-off, the later one is its destination.',
                    type: alphaTab.importer.alphaTex.AlphaTexNodeType.String,
                    parseMode: alphaTab.importer.alphaTex.ArgumentListParseTypesMode.Required
                }
            ]
        }
    ],
    examples: `
        3.3{h} 4.3 4.3{h} 3.3 | 3.3{h} 4.3{h} 3.3{h} 4.3 |
        3.3{h 1} 0.2 5.3{h 1} r
        `
};

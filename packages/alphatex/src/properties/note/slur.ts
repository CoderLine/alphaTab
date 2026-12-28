import * as alphaTab from '@coderline/alphatab';
import { curveDirectionParameter } from '@coderline/alphatab-alphatex/common';
import type { PropertyDefinition } from '@coderline/alphatab-alphatex/types';

export const slur: PropertyDefinition = {
    property: 'slur',
    snippet: 'slur $1$0',
    shortDescription: 'Slur',
    longDescription: `
    Marks the start or end of a slur for the note.

    The optional direction \`up\` or \`down\` on the start of the slur places the slur above or below the notes. Without it, alphaTab decides the direction. A direction on the end of the slur has no effect and is reported as a warning.
    `,
    signatures: [
        {
            parameters: [
                {
                    name: 'id',
                    shortDescription: 'A unique ID to mark the start and end of the slur.',
                    type: alphaTab.importer.alphaTex.AlphaTexNodeType.String,
                    parseMode: alphaTab.importer.alphaTex.ArgumentListParseTypesMode.Required
                },
                curveDirectionParameter('slur')
            ]
        },
        {
            parameters: [
                {
                    name: 'id',
                    shortDescription: 'A unique ID to mark the start and end of the slur.',
                    type: alphaTab.importer.alphaTex.AlphaTexNodeType.Ident,
                    parseMode: alphaTab.importer.alphaTex.ArgumentListParseTypesMode.Required
                },
                curveDirectionParameter('slur')
            ]
        }
    ],
    examples: [
        `
        (3.3 {slur s1} 4.4).4 7.3.8 8.3.8 10.3 {slur s1} .8
        `,
        `
        (3.3 {slur (s1 up)} 4.4).4 7.3.8 8.3.8 10.3 {slur s1} .8 |
        (3.3 {slur (s2 down)} 4.4).4 7.3.8 8.3.8 10.3 {slur s2} .8
        `
    ]
};

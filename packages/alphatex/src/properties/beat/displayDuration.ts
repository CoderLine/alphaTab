import * as alphaTab from '@coderline/alphatab';
import type { PropertyDefinition } from '@coderline/alphatab-alphatex/types';

const { AlphaTexNodeType, ArgumentListParseTypesMode } = alphaTab.importer.alphaTex;

export const displayDuration: PropertyDefinition = {
    property: 'displayDuration',
    snippet: 'displayDuration ${1:1920}$0',
    shortDescription: 'Display Duration',
    longDescription: `
    Sets how much time the beat takes when no note value fits. You rarely need it: it keeps the gaps of scores converted from MusicXML, where a voice can skip any amount of time. The beat is still drawn with its note value.
    `,
    signatures: [
        {
            parameters: [
                {
                    name: 'ticks',
                    shortDescription: 'The duration, greater than 0. A quarter note is 960 ticks.',
                    type: AlphaTexNodeType.Number,
                    parseMode: ArgumentListParseTypesMode.RequiredAsFloat
                }
            ]
        }
    ],
    examples: `
        ().256{ displayDuration 2400 } C4.8 D4.4
        `
};

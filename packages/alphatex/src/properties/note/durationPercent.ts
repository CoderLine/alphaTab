import * as alphaTab from '@coderline/alphatab';
import type { PropertyDefinition } from '@coderline/alphatab-alphatex/types';

const { AlphaTexNodeType, ArgumentListParseTypesMode } = alphaTab.importer.alphaTex;

export const durationPercent: PropertyDefinition = {
    property: 'durationPercent',
    snippet: 'durationPercent ${1:0.75}',
    shortDescription: 'Duration Percent',
    longDescription:
        'Sets the sounding duration as a fraction of the written note value. On tied notes the value of the first note applies to the whole tied note, let ring notes keep their full length.',
    signatures: [
        {
            parameters: [
                {
                    name: 'ratio',
                    shortDescription: 'A positive multiplier. Use 1 for the original duration.',
                    type: AlphaTexNodeType.Number,
                    parseMode: ArgumentListParseTypesMode.RequiredAsFloat
                }
            ]
        }
    ],
    examples: '3.3{durationPercent 0.75} 3.3'
};

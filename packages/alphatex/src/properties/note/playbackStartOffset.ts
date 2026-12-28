import * as alphaTab from '@coderline/alphatab';
import type { PropertyDefinition } from '@coderline/alphatab-alphatex/types';

const { AlphaTexNodeType, ArgumentListParseTypesMode } = alphaTab.importer.alphaTex;

export const playbackStartOffset: PropertyDefinition = {
    property: 'playbackStartOffset',
    snippet: 'playbackStartOffset ${1:-24}',
    shortDescription: 'Playback Start Offset',
    longDescription: 'Shifts the attack relative to its scheduled time. Has no effect on the later notes of a tie.',
    signatures: [
        {
            parameters: [
                {
                    name: 'ticks',
                    shortDescription: 'A signed offset. A quarter note is 960 ticks.',
                    type: AlphaTexNodeType.Number,
                    parseMode: ArgumentListParseTypesMode.RequiredAsFloat
                }
            ]
        }
    ],
    examples: '3.3{playbackStartOffset -24} 3.3'
};

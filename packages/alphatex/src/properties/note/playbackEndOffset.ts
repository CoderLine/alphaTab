import * as alphaTab from '@coderline/alphatab';
import type { PropertyDefinition } from '@coderline/alphatab-alphatex/types';

const { AlphaTexNodeType, ArgumentListParseTypesMode } = alphaTab.importer.alphaTex;

export const playbackEndOffset: PropertyDefinition = {
    property: 'playbackEndOffset',
    snippet: 'playbackEndOffset ${1:24}',
    shortDescription: 'Playback End Offset',
    longDescription:
        'Shifts the release after scaling the sounding duration. On tied notes the value of the first note moves the end of the whole tied note.',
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
    examples: '3.3{playbackEndOffset 24} 3.3'
};

import * as alphaTab from '@coderline/alphatab';
import type { PropertyDefinition } from '@coderline/alphatab-alphatex/types';

const { AlphaTexNodeType, ArgumentListParseTypesMode } = alphaTab.importer.alphaTex;

export const playbackVelocityGain: PropertyDefinition = {
    property: 'playbackVelocityGain',
    snippet: 'playbackVelocityGain ${1:-3.5}',
    shortDescription: 'Playback Velocity Gain',
    longDescription: 'Makes the note louder or softer by adjusting its MIDI velocity.',
    signatures: [
        {
            parameters: [
                {
                    name: 'decibels',
                    shortDescription: 'A signed gain in decibels. Use 0 for no adjustment.',
                    type: AlphaTexNodeType.Number,
                    parseMode: ArgumentListParseTypesMode.RequiredAsFloat
                }
            ]
        }
    ],
    examples: '3.3{playbackVelocityGain -3.5} 3.3'
};

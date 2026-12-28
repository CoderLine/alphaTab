import * as alphaTab from '@coderline/alphatab';
import type { PropertyDefinition } from '@coderline/alphatab-alphatex/types';

const { AlphaTexNodeType, ArgumentListParseTypesMode } = alphaTab.importer.alphaTex;

export const playbackVelocity: PropertyDefinition = {
    property: 'playbackVelocity',
    snippet: 'playbackVelocity ${1:72}',
    shortDescription: 'Playback Velocity',
    longDescription:
        'Sets the base MIDI note-on velocity in place of the written dynamics. Articulations and playback velocity gain still apply. A velocity of 0 silences the note: it is shown, but not played.',
    signatures: [
        {
            parameters: [
                {
                    name: 'velocity',
                    shortDescription: 'An integer from 0 to 127. 0 means the note is not played.',
                    type: AlphaTexNodeType.Number,
                    parseMode: ArgumentListParseTypesMode.Required
                }
            ]
        }
    ],
    examples: '3.3{playbackVelocity 72} 3.3 3.3{playbackVelocity 0} 3.3'
};

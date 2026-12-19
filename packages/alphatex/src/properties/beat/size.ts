import * as alphaTab from '@coderline/alphatab';
import { enumParameter } from '@coderline/alphatab-alphatex/enum';
import type { PropertyDefinition } from '@coderline/alphatab-alphatex/types';

export const size: PropertyDefinition = {
    property: 'size',
    snippet: 'size $1$0',
    shortDescription: 'Beat size',
    longDescription: `
    Sets the size at which the noteheads, stems, flags, beams, rests and dots of the beat are drawn.

    Without \`size\`, grace beats are drawn at cue size and all other beats at full size. Use \`cue\` for cue notes and \`full\` for full-size grace notes.

    The size does not change the spacing. A cue-sized beat takes the same space as a full-size beat of the same duration.
    `,
    signatures: [
        {
            parameters: [
                {
                    name: 'size',
                    shortDescription: 'The size of the beat',
                    parseMode: alphaTab.importer.alphaTex.ArgumentListParseTypesMode.Required,
                    ...enumParameter('BeatSize')
                }
            ]
        }
    ],
    examples: `
    C5.4 D5 {size cue} E5 {size cue} F5 |
    D5 {gr ob size full} C5.2 C5
    `
};

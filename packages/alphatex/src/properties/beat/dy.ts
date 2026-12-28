import * as alphaTab from '@coderline/alphatab';
import { enumParameter } from '@coderline/alphatab-alphatex/enum';
import type { PropertyDefinition } from '@coderline/alphatab-alphatex/types';

export const dy: PropertyDefinition = {
    property: 'dy',
    snippet: 'dy $1$0',
    shortDescription: 'Dynamics',
    longDescription: `
    Defines the dynamics of this beat and all following beats of the voice.

    The marking is drawn below the beat. On a rest, it is drawn at the next note. The same dynamics written again are not
    drawn again. Every voice starts with \`f\`. Beats before the first marking show no marking.`,
    signatures: [
        {
            parameters: [
                {
                    name: 'dynamic',
                    shortDescription: 'The dynamic value to apply',
                    parseMode: alphaTab.importer.alphaTex.ArgumentListParseTypesMode.Required,
                    ...enumParameter('DynamicValue')
                }
            ]
        }
    ],
    examples: `
        \\chord ("C" 0 1 0 2 3 x)
        \\ts 2 4
        (0.1 1.2 0.3 2.4 3.5){ch "C"} (0.1 1.2 0.3 2.4 3.5) |
        (0.1 2.2 2.3 2.4 0.5){ch "A"}
        `
};

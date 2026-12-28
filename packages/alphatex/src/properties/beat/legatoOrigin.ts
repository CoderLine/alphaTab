import { curveDirectionParameter } from '@coderline/alphatab-alphatex/common';
import type { PropertyDefinition } from '@coderline/alphatab-alphatex/types';

export const legatoOrigin: PropertyDefinition = {
    property: 'legatoOrigin',
    snippet: 'legatoOrigin',
    shortDescription: 'Legato',
    longDescription: `
    Adds a legato from this beat to the next one.

    The optional direction \`up\` or \`down\` places the legato slur above or below the notes. Without it, alphaTab decides the direction.
    `,
    signatures: [
        {
            parameters: [curveDirectionParameter('legato slur')]
        }
    ],
    examples: [
        `
        3.3.4{ legatoOrigin } 10.3.4
        `,
        `
        3.3.4{ legatoOrigin up } 10.3.4 3.3.4{ legatoOrigin down } 10.3.4
        `
    ]
};

import type { PropertyDefinition } from '@coderline/alphatab-alphatex/types';

export const sti: PropertyDefinition = {
    property: 'sti',
    snippet: 'sti',
    shortDescription: 'Staccatissimo',
    longDescription: `Applies a staccatissimo effect to the note, played shorter than a staccato.`,
    signatures: [
        {
            parameters: []
        }
    ],
    examples: `
        3.3{st} 3.3{sti}
        `
};

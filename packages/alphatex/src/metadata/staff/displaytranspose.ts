import * as alphaTab from '@coderline/alphatab';
import type { MetadataTagDefinition } from '@coderline/alphatab-alphatex/types';

export const displayTranspose: MetadataTagDefinition = {
    tag: '\\displayTranspose',
    snippet: '\\displayTranspose {$1}$0',
    shortDescription: 'Set the transpose for the standard notation display.',
    longDescription: `
    Defines the number of semitones by which the standard notation should be transposed.

    This only affects the display of the notes, not their audio.

    It is typically used in situations like for guitars where the standard notation is displayed 1 octave lower to fit better into the standard staff.

    It is a common practice to show a standard clef on guitar notes even though they are transposed by 1 octave to better fit into the standard staff lines.

    Without \`\\displayTranspose\`, the value depends on the notes and the instrument of the staff. Staves with fretted notes (\`fret.string\`) of a guitar (programs 24-31), a bass (programs 32-39) or a contrabass (program 43) show the standard notation one octave above the sounding pitch, as \`\\displayTranspose 12\` does. All other staves use \`0\`, also staves of these instruments written with pitched notes like \`C4\` and percussion staves.
    `,
    signatures: [
        {
            parameters: [
                {
                    name: 'semitones',
                    shortDescription: 'The number of semitones by which the notes should be transposed',
                    type: alphaTab.importer.alphaTex.AlphaTexNodeType.Number,
                    parseMode: alphaTab.importer.alphaTex.ArgumentListParseTypesMode.Required
                }
            ]
        }
    ],
    examples: `
        \\track \\staff \\instrument piano
        \\displayTranspose -12
            C4.4 D4 E4 F4 | r.1
        `
};

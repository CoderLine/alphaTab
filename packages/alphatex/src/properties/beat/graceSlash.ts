import * as alphaTab from '@coderline/alphatab';
import type { PropertyDefinition } from '@coderline/alphatab-alphatex/types';

export const graceSlash: PropertyDefinition = {
    property: 'graceSlash',
    snippet: 'graceSlash $1$0',
    shortDescription: 'Slash of a grace beat',
    longDescription: `
    Sets whether the grace beat is notated with a slash through its stem or beam. The slash does not change when the grace notes are played.

    \`gr\` already sets the slash like Guitar Pro: with a slash before the beat, and without one on the beat. Use \`graceSlash\` after \`gr\` for the other two combinations.
    `,
    signatures: [
        {
            parameters: [
                {
                    name: 'visibility',
                    shortDescription: 'Whether the slash is notated',
                    parseMode: alphaTab.importer.alphaTex.ArgumentListParseTypesMode.Optional,
                    defaultValue: 'true',
                    type: alphaTab.importer.alphaTex.AlphaTexNodeType.Ident,
                    values: [
                        { name: 'true', snippet: 'true', shortDescription: 'With a slash' },
                        { name: 'false', snippet: 'false', shortDescription: 'Without a slash' }
                    ]
                }
            ]
        }
    ],
    examples: `
    C5 D5 {gr bb graceSlash false} C5 C5 D5 {gr ob graceSlash true} C5
    `
};

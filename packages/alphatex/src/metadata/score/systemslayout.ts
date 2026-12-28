import * as alphaTab from '@coderline/alphatab';
import type { MetadataTagDefinition } from '@coderline/alphatab-alphatex/types';

export const systemsLayout: MetadataTagDefinition = {
    tag: '\\systemsLayout',
    snippet: '\\systemsLayout (${1:3})$0',
    shortDescription: 'Set the number of bars for every system.',
    longDescription: `
    Defines the number of bars to display per system when rendering multiple tracks.

    The \`systemsLayout\` and \`defaultSystemsLayout\` allow configuring the system layout. The system layout, defines how many bars should be displayed per system (line) if enabled via [\`systemsLayoutMode\`](https://alphatab.net/docs/reference/settings/display/systemslayoutmode).

    In the [Parchment layout](https://alphatab.net/docs/features/render/parchment-layout) a value of \`0\` or less is treated as \`1\`.
    `,
    signatures: [
        {
            parameters: [
                {
                    name: 'numberOfBars',
                    parseMode: alphaTab.importer.alphaTex.ArgumentListParseTypesMode.ValueListWithoutParenthesis,
                    type: alphaTab.importer.alphaTex.AlphaTexNodeType.Number,
                    shortDescription: 'Defines for every system (line) the number of bars it should contain'
                }
            ]
        }
    ],
    examples: {
        options: { display: { systemsLayoutMode: 'UseModelLayout' } },
        tex: `
        \\systemsLayout (2 3 2)
        \\track 
            :1 c4 | c4 | c4 | c4 | c4 | c4 | c4
        \\track 
            :1 c4 | c4 | c4 | c4 | c4 | c4 | c4
        `
    }
};

import * as alphaTab from '@coderline/alphatab';
import type { MetadataTagDefinition } from '@coderline/alphatab-alphatex/types';

export const scale: MetadataTagDefinition = {
    tag: '\\scale',
    snippet: '\\scale $1 $0',
    shortDescription: 'Adjusts the relative scale of the bar',
    longDescription: `Adjusts the relative scale of the bar in the parchment layout, or when using \`systemsLayoutMode: 'UseModelLayout'\` with the page layout. When the scales of a system that is not stretched to the full width (usually the last one) sum up to less than 1, the sum is the share of the available width its bars take.`,
    signatures: [
        {
            parameters: [
                {
                    name: 'scale',
                    shortDescription: 'The scale of the bar within the system',
                    parseMode: alphaTab.importer.alphaTex.ArgumentListParseTypesMode.RequiredAsFloat,
                    type: alphaTab.importer.alphaTex.AlphaTexNodeType.Number
                }
            ]
        }
    ],
    examples: {
        options: { display: { systemsLayoutMode: 'UseModelLayout' } },
        tex: `
        \\track { defaultSystemsLayout 3 }
          \\scale 0.25 :1 c4 | \\scale 0.5 c4 | \\scale 0.25 c4 | 
          \\scale 0.5 c4 | \\scale 2 c4 | \\scale 0.5 c4 |
          c4 | c4
        `
    }
};

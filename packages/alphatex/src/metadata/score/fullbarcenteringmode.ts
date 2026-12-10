import * as alphaTab from '@coderline/alphatab';
import { enumParameter } from '@coderline/alphatab-alphatex/enum';
import type { MetadataTagDefinition } from '@coderline/alphatab-alphatex/types';

export const fullBarCenteringMode: MetadataTagDefinition = {
    tag: '\\fullBarCenteringMode',
    snippet: '\\fullBarCenteringMode ${1:notesAndRests}$0',
    shortDescription: 'Sets which notes and rests that fill a whole bar are centered in the bar.',
    signatures: [
        {
            parameters: [
                {
                    name: 'mode',
                    shortDescription: 'The mode to use',
                    parseMode: alphaTab.importer.alphaTex.ArgumentListParseTypesMode.Required,
                    ...enumParameter('FullBarCenteringMode')
                }
            ]
        }
    ],
    examples: `
        \\fullBarCenteringMode notesAndRests
        \\track "Piano"
            \\staff { score }
            C4.1 | r.1
    `
};

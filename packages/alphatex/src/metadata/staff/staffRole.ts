import * as alphaTab from '@coderline/alphatab';
import { enumParameter } from '@coderline/alphatab-alphatex/enum';
import type { MetadataTagDefinition } from '@coderline/alphatab-alphatex/types';

export const staffRole: MetadataTagDefinition = {
    tag: '\\staffRole',
    snippet: '\\staffRole $1$0',
    shortDescription: 'Set the role of the current staff',
    longDescription: `
    Defines the role of the current staff within its track.

    Only regular staves are played. Use the other roles for staves which show music without playing it, like a second staff with the same music in another notation, cue notes from another part, or an ossia.

    The role does not change how the staff is displayed. Without \`\\staffRole\`, the staff is regular.
    `,
    signatures: [
        {
            parameters: [
                {
                    name: 'role',
                    shortDescription: 'The role of the staff',
                    parseMode: alphaTab.importer.alphaTex.ArgumentListParseTypesMode.Required,
                    ...enumParameter('StaffRole')
                }
            ]
        }
    ],
    examples: `
        \\track "Guitar"
            \\staff {score}
            3.3.4 5.3 7.3 8.3
            \\staff {tabs}
            \\staffRole alternate
            3.3.4 5.3 7.3 8.3
        `
};

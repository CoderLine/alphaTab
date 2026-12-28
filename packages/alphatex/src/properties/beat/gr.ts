import * as alphaTab from '@coderline/alphatab';
import { enumParameter } from '@coderline/alphatab-alphatex/enum';
import type { PropertyDefinition } from '@coderline/alphatab-alphatex/types';

export const gr: PropertyDefinition = {
    property: 'gr',
    snippet: 'gr $1$0',
    shortDescription: 'Grace-Beat',
    longDescription: `
    Marks the beat as a grace beat holding grace notes.

    The note values follow the number of grace beats in a row: one is an eighth, two are 16ths, three or more are 32nds. A duration written on a grace beat, like \`D5.16 {gr}\`, sets another value for this beat and the ones after it in the group. A duration set before with \`:4\` or on an earlier note is not used for grace beats.

    The note values do not change how long the grace notes play. A group of grace beats takes the time of one 32nd note.
    `,
    signatures: [
        {
            parameters: [
                {
                    name: 'type',
                    shortDescription: 'The type of grace notes',
                    parseMode: alphaTab.importer.alphaTex.ArgumentListParseTypesMode.Optional,
                    defaultValue: 'bb',
                    ...enumParameter('GraceType')
                }
            ]
        }
    ],
    examples: `
    C5
    D5 {gr} C5
    C5
    D5 {gr} C5
        |
        C5
        D5 {gr ob} C5
        C5
        D5 {gr ob} C5
        |
        C5
        D5.16 {gr} C5.4
        C5
        D5.8 {gr} E5 {gr} C5.4
        `
};

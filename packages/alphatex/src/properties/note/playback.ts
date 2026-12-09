import * as alphaTab from '@coderline/alphatab';
import type { PropertyDefinition } from '@coderline/alphatab-alphatex/types';

const { AlphaTexNodeType, ArgumentListParseTypesMode } = alphaTab.importer.alphaTex;

function playbackProperty(
    property: string,
    title: string,
    description: string,
    parameter: string,
    parameterDescription: string,
    example: string,
    parseMode: alphaTab.importer.alphaTex.ArgumentListParseTypesMode = ArgumentListParseTypesMode.RequiredAsFloat
): PropertyDefinition {
    return {
        property,
        snippet: property + ' ${1:' + example + '}',
        shortDescription: title,
        longDescription: description,
        signatures: [
            {
                parameters: [
                    {
                        name: parameter,
                        shortDescription: parameterDescription,
                        type: AlphaTexNodeType.Number,
                        parseMode
                    }
                ]
            }
        ],
        examples: `3.3{${property} ${example}} 3.3`
    };
}

export const playbackVelocity = playbackProperty(
    'velocity',
    'Playback Velocity',
    'Sets the MIDI note-on velocity before any gain adjustment. When omitted, alphaTab derives the velocity from dynamics and articulations.',
    'velocity',
    'MIDI velocity from 1 to 127. Use 0 for a silent note.',
    '72',
    ArgumentListParseTypesMode.Required
);

export const playbackVelocityGain = playbackProperty(
    'velocitygain',
    'Playback Velocity Gain',
    'Makes the note louder or softer. alphaTab approximates this gain by adjusting the MIDI velocity.',
    'decibels',
    'Signed gain in decibels. Zero leaves the velocity unchanged.',
    '-3.5'
);

export const playbackStartOffset = playbackProperty(
    'playbackstartoffset',
    'Playback Start Offset',
    'Moves the attack relative to its scheduled time. The release time is unchanged.',
    'ticks',
    'Signed offset in ticks, with 960 ticks per quarter note.',
    '-24'
);

export const playbackDuration = playbackProperty(
    'playbackduration',
    'Playback Duration Ratio',
    'Scales the sounding duration before applying any start and end offsets. The written note value stays the same.',
    'ratio',
    'Positive multiplier. Use 1 for the original duration.',
    '0.75'
);

export const playbackEndOffset = playbackProperty(
    'playbackendoffset',
    'Playback End Offset',
    'Moves the release after applying the duration ratio. The attack time is unchanged.',
    'ticks',
    'Signed offset in ticks, with 960 ticks per quarter note.',
    '24'
);

import type * as alphaTab from '@coderline/alphatab';

/** The song of the demo and who plays which part, see scripts/generate-iron-waltz-band.mts. */
export const SONG = {
    score: '/files/iron-waltz-band.gp',
    recording: '/files/iron-waltz-band.ogg',
    /** The tracks in the recording. The synthesizer plays them only while the recording is off. */
    recordedTracks: ['Rhythm Guitar', 'Bass', 'Drums'],
    /** The tracks missing in the recording, always played by the synthesizer. */
    synthesizerTracks: ['Lead Guitar', 'Synth Lead'],
    /** The recording has the tempo of the score, so it needs only the time of the first beat. */
    syncPoints: [
        { barIndex: 0, barPosition: 0, barOccurence: 0, millisecondOffset: 0 }
    ] satisfies alphaTab.model.FlatSyncPoint[],
    /** The start value of the balance, from 0 (only the recording) to 1 (only the synthesizer). */
    balance: 0.6
};

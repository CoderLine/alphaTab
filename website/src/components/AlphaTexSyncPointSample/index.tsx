import type React from 'react';
import type * as alphaTab from '@coderline/alphatab';
import { type BackingTrackSource, CompactPlayer } from '@coderline/alphatab-ui';
import CodeBlock from '@theme/CodeBlock';
import * as Riffs from '@site/src/tex-riffs';

const tex = Riffs.BACH_PRELUDE_BWV999_SYNCED;
const RECORDING: BackingTrackSource = {
    kind: 'external',
    audioUrl: '/files/Bach_Prelude_BWV999.ogg',
    syncPoints: { from: 'score' },
};
const SETTINGS: alphaTab.json.SettingsJson = {
    core: { useWorkers: false },
    display: { staveProfile: 'Tab' },
    notation: { elements: new Map([['ScoreCopyright', false]]) },
};

export const AlphaTexSyncPointSample: React.FC = () => (
    <>
        <CompactPlayer tex={tex} backingTrack={RECORDING} settings={SETTINGS} scoreClassName="playing-score" />
        <CodeBlock>{tex}</CodeBlock>
    </>
);

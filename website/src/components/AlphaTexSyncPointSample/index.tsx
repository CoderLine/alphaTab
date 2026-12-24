import React, { useEffect } from 'react';
import * as alphaTab from '@coderline/alphatab';
import { AlphaTabHost, AlphaTabProvider, useAlphaTabApi } from '@coderline/alphatab-react';
import { useSiteAlphaTabSettings } from '@site/src/alphatab-settings';
import { DemoPlayButton } from '@site/src/components/DemoPlayButton';
import CodeBlock from '@theme/CodeBlock';
import * as Riffs from '@site/src/tex-riffs';

const tex = Riffs.BACH_PRELUDE_BWV999_SYNCED;

const SyncPointInner: React.FC = () => {
    const api = useAlphaTabApi();

    useEffect(() => {
        if (!api) { return; }
        const request = new XMLHttpRequest();
        request.open('GET', '/files/Bach_Prelude_BWV999.ogg', true);
        request.responseType = 'arraybuffer';
        request.onload = () => {
            const score = alphaTab.importer.ScoreLoader.loadAlphaTex(tex, api.settings);
            score.backingTrack = new alphaTab.model.BackingTrack();
            score.backingTrack.rawAudioFile = new Uint8Array(request.response);
            api.renderScore(score);
        };
        request.send();

        return () => {
            request.abort();
        };
    }, [api]);

    return (
        <div>
            <div className="demo-controls">
                <DemoPlayButton />
            </div>
            <AlphaTabHost />
        </div>
    );
};

export const AlphaTexSyncPointSample: React.FC = () => {
    const site = useSiteAlphaTabSettings({
        player: true,
        settings: {
            core: { tex: true },
            player: { playerMode: 'EnabledBackingTrack' },
        },
    });
    return (
        <>
            <AlphaTabProvider configureSettings={site.configureSettings} settings={site.settings}>
                <SyncPointInner />
            </AlphaTabProvider>
            <CodeBlock>{tex}</CodeBlock>
        </>
    );
};

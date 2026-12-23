import { PlayerProvider, useScoreDocument } from '@coderline/alphatab-ui';
import { TouchLog } from '../components/TouchLog';
import { DemoPlayerView } from '../player/DemoPlayerView';
import { playerSettings, singleSampleDocuments } from '../player/environment';
import { DevGlobals } from '../player/mount';
import { Paths } from '../util/Paths';

const SETTINGS = playerSettings();

const DOCUMENTS = singleSampleDocuments(
    {
        id: 'default',
        fileName: Paths.defaultScore.split('/').pop()!,
        color: 'var(--at-track-indigo)',
        source: { url: Paths.defaultScore }
    },
    { tracks: [0] }
);

const SHOW_TOUCH_LOG = new URL(window.location.href).searchParams.has('touch');

/**
 * The full player: tracks, transport, settings, downloads and drag-drop loading. `?touch` adds the hold time of the
 * touch selection and a log of the events, to try the touch input on a device.
 */
export function ControlApp() {
    return (
        <PlayerProvider fonts="noto" settings={SETTINGS}>
            <DevGlobals />
            <ControlView />
            {SHOW_TOUCH_LOG && <TouchLog />}
        </PlayerProvider>
    );
}

function ControlView() {
    const doc = useScoreDocument(DOCUMENTS);
    return <DemoPlayerView demo="control" doc={doc} />;
}

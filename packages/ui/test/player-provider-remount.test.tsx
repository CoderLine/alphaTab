import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@coderline/alphatab', () => ({
    Settings: class {
        public player = {};
        public fillFromJson() {}
    },
    AlphaTabApi: class {
        public destroy() {}
    }
}));

const snapshot = vi.hoisted(() => {
    // Test files share their modules; the mocks need the provider to be loaded again.
    vi.resetModules();
    return {};
});

vi.mock('../src/state/store', () => ({
    initialPlayerStoreState: snapshot,
    PlayerStore: class {
        public subscribe = () => () => {};
        public getSnapshot = () => snapshot;
        public setTheme() {}
        public setBaseLayer() {}
        public destroy() {}
    }
}));

vi.mock('../src/state/settings', () => ({ applyBaseSettings: () => {} }));
vi.mock('../src/state/spacebar-playback', () => ({ registerForSpacebar: () => () => {} }));

import { PlayerHost, PlayerProvider, usePlayerControls } from '../src/player/PlayerProvider';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('PlayerProvider', () => {
    it('keeps the store of the new API after its host remounts', async () => {
        let controls: unknown = null;
        const Probe = () => {
            controls = usePlayerControls();
            return null;
        };
        const App = ({ layout }: { layout: 'a' | 'b' }) => (
            <PlayerProvider player={false}>
                <Probe />
                {layout === 'a' ? (
                    <div key="a">
                        <PlayerHost />
                    </div>
                ) : (
                    <section key="b">
                        <PlayerHost />
                    </section>
                )}
            </PlayerProvider>
        );

        const root = createRoot(document.createElement('div'));
        await act(async () => root.render(<App layout="a" />));
        expect(controls).not.toBeNull();

        await act(async () => root.render(<App layout="b" />));
        expect(controls).not.toBeNull();
        await act(async () => root.unmount());
    });
});

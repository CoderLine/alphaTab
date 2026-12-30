import * as alphaTab from '@coderline/alphatab';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFakeApi } from './fake-api';

const mocks = vi.hoisted(() => {
    // Test files share their modules; the mocks need the hook to be loaded again.
    vi.resetModules();
    return { api: null as unknown, store: null as unknown, state: {} as Record<string, unknown> };
});

vi.mock('@coderline/alphatab-react', () => ({ useAlphaTabApi: () => mocks.api }));
vi.mock('../src/environment', () => ({ useUiEnvironment: () => ({ theme: 'light', settingsLayer: null }) }));
vi.mock('../src/player/PlayerProvider', () => ({
    usePlayerControls: () => mocks.store,
    usePlayerSelector: (selector: (state: unknown) => unknown) => selector(mocks.state)
}));
vi.mock('../src/player/use-persisted-state', async () => {
    const { useState } = await import('react');
    return { usePersistedState: (_key: string, initial: unknown) => useState(initial) };
});

import { createScoreExportSettings } from '../src/state/exports';
import { type SchemaSettings, useSchemaSettings } from '../src/player/settings/use-schema-settings';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('additional lyrics settings', () => {
    let unmount: () => void = () => {};
    afterEach(() => act(async () => unmount()));

    it('hides the own lyrics only while the additional lyrics replace them', async () => {
        const api = createFakeApi();
        mocks.api = api;
        mocks.store = {
            createDefaultSettings: () => new alphaTab.Settings(),
            createDefaultExportSettings: () => createScoreExportSettings(),
            exportSettings: createScoreExportSettings(),
            addSettingsLayer: () => () => {},
            updateSettings: vi.fn()
        };
        mocks.state = { currentScore: null, scoreRevision: 0, view: {}, renderedTracks: [{ index: 0 }] };

        let settings: SchemaSettings | null = null;
        const Probe = () => {
            settings = useSchemaSettings({ onReload: () => {} });
            return null;
        };
        const root = createRoot(document.createElement('div'));
        unmount = () => root.unmount();
        const render = () => act(async () => root.render(<Probe />));
        const set = (id: string, value: number | boolean) =>
            act(async () => {
                const entry = settings!.groups.flatMap((g) => g.entries).find((e) => e.id === id)!;
                settings!.setValue(entry, value);
            });
        const isOwnVisible = () => api.settings.notation.isNotationElementVisible(alphaTab.NotationElement.EffectLyrics);
        await render();

        await set('notation.elements.EffectLyrics', false);
        expect(isOwnVisible()).toBe(true);

        await set('notation.additionalLyricsTrackIndex', 1);
        expect(isOwnVisible()).toBe(false);

        mocks.state = { ...mocks.state, renderedTracks: [{ index: 0 }, { index: 1 }] };
        await render();
        expect(isOwnVisible()).toBe(true);

        mocks.state = { ...mocks.state, renderedTracks: [{ index: 0 }] };
        await render();
        expect(isOwnVisible()).toBe(false);

        await act(async () => api.scoreLoaded.trigger(new alphaTab.model.Score()));
        expect(isOwnVisible()).toBe(true);
    });
});

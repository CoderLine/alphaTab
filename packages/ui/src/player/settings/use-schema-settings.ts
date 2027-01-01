import * as alphaTab from '@coderline/alphatab';
import type { Settings } from '@coderline/alphatab';
import { useAlphaTabApi } from '@coderline/alphatab-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useUiEnvironment } from '../../environment';
import { type PlayerViewSettings, sameTrackLayout } from '../../state/store';
import { usePlayerControls, usePlayerSelector } from '../PlayerProvider';
import { usePersistedState } from '../use-persisted-state';
import { buildQuickEntries, buildSchema, type SchemaEntry, type SchemaGroup, type SettingsEntry, type SettingValue } from './schema';

const SINGER = 'notation.additionalLyricsTrackIndex';
const REPLACE_OWN = 'lyrics.replaceOwn';
const RENDER_DEBOUNCE_MS = 120;

type Overrides = Record<string, SettingValue>;
type PersistedView = Pick<PlayerViewSettings, 'scale' | 'playbackSpeed' | 'masterVolume' | 'highlight'>;

/** Where a full settings view differs from the base player settings: how the notation follows the playback. */
function applyFollowPlayback(settings: Settings): void {
    // Keeps a bit of the system above the cursor in view instead of scrolling it flush to the top edge.
    settings.player.scrollOffsetY = -24;
}

export interface SchemaSettingsOptions {
    /** Imports the open score again, for settings the importer reads. */
    onReload: () => void;
    /** Storage key of the persisted overrides. */
    overridesKey?: string;
    /** Storage key of the persisted zoom, speed, volume and highlighting. */
    viewKey?: string;
}

export interface SchemaSettings {
    groups: SchemaGroup[];
    /** The layout, for the quick section. */
    quick: SettingsEntry[];
    valueOf: (entry: SchemaEntry) => SettingValue | undefined;
    isOverridden: (entry: SchemaEntry) => boolean;
    setValue: (entry: SchemaEntry, value: SettingValue) => void;
    resetValue: (entry: SchemaEntry) => void;
    /** Clears every persisted override and the quick settings. */
    resetAll: () => void;
    overrideCount: number;
}

/**
 * The settings model behind {@link SettingsPanel}: every alphaTab setting of the schema, with the
 * overrides persisted in the environment's storage. Overrides survive theme switches and resets of
 * the base settings; export entries edit the store's export options and stylesheet entries the loaded
 * score. Mount once per player.
 */
export function useSchemaSettings({
    onReload,
    overridesKey = 'alphatab.playground-settings.v1',
    viewKey = 'alphatab.playground-view.v1'
}: SchemaSettingsOptions): SchemaSettings {
    const store = usePlayerControls();
    const api = useAlphaTabApi();
    const module = alphaTab;
    const { theme, settingsLayer } = useUiEnvironment();
    const score = usePlayerSelector((s) => s.currentScore);
    const scoreRevision = usePlayerSelector((s) => s.scoreRevision);
    const view = usePlayerSelector((s) => s.view);
    const renderedTracks = usePlayerSelector((s) => s.renderedTracks);

    const groups = useMemo(() => buildSchema(module), [module]);
    const quick = useMemo(() => buildQuickEntries(module), [module]);
    const entries = useMemo(
        () => new Map<string, SchemaEntry>([...quick, ...groups.flatMap((g) => g.entries)].map((e) => [e.id, e])),
        [groups, quick],
    );
    const onReloadRef = useRef(onReload);
    onReloadRef.current = onReload;

    // A track index belongs to one piece. Keep it across theme changes and edits but never save it for another file.
    const [singer, setSinger] = useState(-1);
    const [savedOverrides, setOverrides] = usePersistedState<Overrides>(overridesKey, {});
    const overrides = useMemo(() => singer === -1 ? savedOverrides : { ...savedOverrides, [SINGER]: singer }, [savedOverrides, singer]);
    const overridesRef = useRef(overrides);
    overridesRef.current = overrides;

    // The own lyrics are only hidden while the additional lyrics take their place.
    const isReplaced = singer >= 0 && !renderedTracks.some((t) => t.index === singer);
    const isReplacedRef = useRef(isReplaced);
    isReplacedRef.current = isReplaced;
    useEffect(() => {
        if (!store || !api || overrides[REPLACE_OWN] !== true) { return; }
        const { notation } = api.settings;
        const element = module.NotationElement.EffectLyrics;
        if (notation.isNotationElementVisible(element) === isReplaced) {
            notation.elements.set(element, !isReplaced);
            store.updateSettings();
        }
    }, [store, api, module, isReplaced, overrides]);

    useEffect(() => {
        let loaded = api?.score ?? null;
        return api?.scoreLoaded.on((score) => {
            const isSamePiece = sameTrackLayout(loaded, score);
            loaded = score;
            if (isSamePiece) { return; }
            if (SINGER in overridesRef.current) {
                api.settings.notation.additionalLyricsTrackIndex = -1;
                api.updateSettings();
            }
            setSinger(-1);
        });
    }, [api]);

    const defaults = useMemo(() => {
        const result: Overrides = {};
        if (!store) { return result; }
        const settings = store.createDefaultSettings();
        applyFollowPlayback(settings);
        const exportSettings = store.createDefaultExportSettings();
        for (const entry of entries.values()) {
            if (entry.effect === 'export') { result[entry.id] = entry.read(exportSettings); }
            else if (entry.effect !== 'stylesheet') { result[entry.id] = entry.read(settings); }
        }
        return result;
        // The theme colors and the host layer are part of the defaults.
    }, [store, entries, theme, settingsLayer]);

    // Re-applied by the store after it rebuilds base settings (theme switch, reset).
    useEffect(() => {
        if (!store) { return; }
        return store.addSettingsLayer((settings) => {
            applyFollowPlayback(settings);
            for (const [id, value] of Object.entries(overridesRef.current)) {
                const entry = entries.get(id);
                if (entry && entry.effect !== 'stylesheet' && entry.effect !== 'export') { entry.write(settings, value, module); }
            }
            if (overridesRef.current[REPLACE_OWN] === true) {
                settings.notation.elements.set(module.NotationElement.EffectLyrics, !isReplacedRef.current);
            }
        });
    }, [store, module, entries]);

    // The store keeps its export options across settings rebuilds, so they take the overrides once.
    useEffect(() => {
        if (!store) { return; }
        for (const [id, value] of Object.entries(overridesRef.current)) {
            const entry = entries.get(id);
            if (entry?.effect === 'export') { entry.write(store.exportSettings, value); }
        }
    }, [store, entries]);

    const [savedView, setSavedView] = usePersistedState<PersistedView | null>(viewKey, null);
    const viewRestored = useRef(false);
    useEffect(() => {
        if (!store || viewRestored.current) { return; }
        viewRestored.current = true;
        if (!savedView) { return; }
        store.setScale(savedView.scale);
        store.setPlaybackSpeed(savedView.playbackSpeed);
        store.setMasterVolume(savedView.masterVolume);
        store.setEnableHighlight(savedView.highlight);
        // Restores once per mount; later changes flow the other way.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [store]);
    useEffect(() => {
        if (!store || !viewRestored.current) { return; }
        const { scale, playbackSpeed, masterVolume, highlight } = view;
        setSavedView({ scale, playbackSpeed, masterVolume, highlight });
    }, [store, view, setSavedView]);

    const renderTimer = useRef(0);
    useEffect(() => () => window.clearTimeout(renderTimer.current), []);

    const applyEntry = useCallback(
        (entry: SchemaEntry, value: SettingValue) => {
            if (!store || !api) { return; }
            if (entry.effect === 'stylesheet') {
                store.mutateScore((s) => entry.write(s, value));
                return;
            }
            if (entry.effect === 'export') {
                entry.write(store.exportSettings, value);
                return;
            }
            entry.write(api.settings, value, module);
            switch (entry.effect) {
                case 'render':
                case 'renderMidi':
                    // Drags and color pickers fire continuously; only the settled value is worth a re-layout.
                    window.clearTimeout(renderTimer.current);
                    renderTimer.current = window.setTimeout(() => {
                        store.updateSettings();
                        if (entry.effect === 'renderMidi') { store.regenerateMidi(); }
                    }, RENDER_DEBOUNCE_MS);
                    break;
                case 'apply':
                    store.updateSettings(undefined, { render: false });
                    break;
                case 'midi':
                    store.updateSettings(undefined, { render: false });
                    store.regenerateMidi();
                    break;
                case 'player':
                    store.rebuildPlayer();
                    break;
                case 'reload':
                    onReloadRef.current();
                    break;
            }
        },
        [store, api, module],
    );

    const setValue = useCallback(
        (entry: SchemaEntry, value: SettingValue) => {
            applyEntry(entry, value);
            if (entry.id === SINGER) { setSinger(value as number); return; }
            if (entry.effect === 'stylesheet') { return; }
            setOverrides((prev) => {
                const next = { ...prev };
                if (value === defaults[entry.id]) { delete next[entry.id]; }
                else { next[entry.id] = value; }
                return next;
            });
        },
        [applyEntry, defaults, setOverrides],
    );

    const resetValue = useCallback(
        (entry: SchemaEntry) => {
            if (entry.effect === 'stylesheet') { return; }
            const fallback = defaults[entry.id];
            if (fallback !== undefined) { setValue(entry, fallback); }
        },
        [defaults, setValue],
    );

    const resetAll = useCallback(() => {
        if (!store || !api) { return; }
        const effects = new Set<string>();
        for (const id of Object.keys(overridesRef.current)) {
            const entry = entries.get(id);
            if (!entry || entry.effect === 'stylesheet' || defaults[id] === undefined) { continue; }
            if (entry.effect === 'export') {
                entry.write(store.exportSettings, defaults[id]);
                continue;
            }
            entry.write(api.settings, defaults[id], module);
            effects.add(entry.effect);
        }
        overridesRef.current = {};
        setSinger(-1);
        setOverrides({});
        store.resetSettings();
        if (effects.has('midi') || effects.has('renderMidi')) { store.regenerateMidi(); }
        if (effects.has('player')) { store.rebuildPlayer(); }
        if (effects.has('reload')) { onReloadRef.current(); }
    }, [store, api, module, entries, defaults, setOverrides]);

    const readValue = useCallback(
        (entry: SchemaEntry): SettingValue | undefined => {
            if (entry.effect === 'stylesheet') { return score ? entry.read(score) : undefined; }
            return overrides[entry.id] ?? defaults[entry.id];
        },
        // `scoreRevision` invalidates reads from the mutable score model.
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [overrides, defaults, score, scoreRevision],
    );

    const isOverridden = useCallback((entry: SchemaEntry) => entry.id in overrides, [overrides]);

    return {
        groups,
        quick,
        valueOf: readValue,
        isOverridden,
        setValue,
        resetValue,
        resetAll,
        overrideCount: Object.keys(overrides).filter((id) => entries.has(id)).length,
    };
}

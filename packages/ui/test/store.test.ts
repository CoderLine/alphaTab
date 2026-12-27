import * as alphaTab from '@coderline/alphatab';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createMemoryPreferences, PlaybackPreferencesStore } from '../src/state/playback/preferences';
import type { ScoreExportSettingsJson } from '../src/state/exports';
import { PlayerStore } from '../src/state/store';
import { asApi, createFakeApi, type FakeApi, scoreFromTex, tickCacheFor } from './fake-api';

const QUARTER_BAR = 3840;

// Two tracks, four 4/4 bars, a tempo change in bar 3 and a bar of 3/4 at the end.
const TEX = `
\\tempo 120
\\track "Lead"
\\staff
3.3.4 3.3.4 3.3.4 3.3.4 | 3.3.1 | \\tempo 90 3.3.1 | \\ts 3 4 3.3.2.
\\track "Bass"
\\staff
3.4.1 | 3.4.1 | 3.4.1 | \\ts 3 4 3.4.2.
`;

function createStore(api: FakeApi, exportSettings?: ScoreExportSettingsJson): PlayerStore {
    return new PlayerStore(asApi(api), {
        exportSettings,
        base: { theme: 'light', fonts: 'default', suppliedSoundFont: false },
        playback: {
            fixedSource: true,
            ownSoundFont: true,
            onDemand: false,
            soundFonts: null,
            preferences: new PlaybackPreferencesStore(createMemoryPreferences(), null)
        }
    });
}

describe('PlayerStore', () => {
    let api: FakeApi;
    let store: PlayerStore;

    beforeEach(() => {
        api = createFakeApi();
        store = createStore(api);
        const score = scoreFromTex(TEX);
        api.score = score;
        api.tracks = [...score.tracks];
        api.scoreLoaded.trigger(score);
        api.tickCache = tickCacheFor(score);
        api.midiLoad.trigger({});
    });

    afterEach(() => {
        store.destroy();
    });

    const position = (currentTick: number, currentTime: number, endTime: number) =>
        api.playerPositionChanged.trigger({ currentTick, currentTime, endTime });
    const range = (startTick: number, endTick: number) =>
        api.playbackRangeChanged.trigger({ playbackRange: { startTick, endTick } });

    it('takes the time of the player', () => {
        position(2.5 * QUARTER_BAR, 4000, 9000);
        expect(store.getSnapshot()).toMatchObject({ currentTime: 4000, endTime: 9000, totalBars: 4 });
    });

    it('starts another song at 0 and keeps the duration until its own is known', () => {
        position(2.5 * QUARTER_BAR, 4000, 9000);
        api.scoreLoaded.trigger(scoreFromTex(TEX));
        expect(store.getSnapshot()).toMatchObject({ currentTime: 0, endTime: 9000 });
    });

    it('keeps playing when the song finishes to loop', () => {
        api.playerStateChanged.trigger({ state: alphaTab.synth.PlayerState.Playing, stopped: false });
        position(2.5 * QUARTER_BAR, 4000, 9000);
        api.playerFinished.trigger();
        expect(store.getSnapshot()).toMatchObject({ isPlaying: true, currentTime: 4000 });
    });

    it('names the bars of the playback range as numbered in the score', () => {
        // alphaTab ends a selection shortly before the end of its last bar
        range(0, 2 * QUARTER_BAR - 50);
        expect(store.getSnapshot().loopRangeBars?.bars).toBe('1–2');
        range(QUARTER_BAR, 3 * QUARTER_BAR);
        expect(store.getSnapshot().loopRangeBars?.bars).toBe('2–3');
        range(QUARTER_BAR, 2 * QUARTER_BAR);
        expect(store.getSnapshot().loopRangeBars?.bars).toBe('2');

        const pickup = scoreFromTex('\\ac C4.4 | C4.1 | C4.1');
        api.tickCache = tickCacheFor(pickup);
        range(0, QUARTER_BAR);
        expect(store.getSnapshot().loopRangeBars?.bars).toBe('1');
        range(0, 0.25 * QUARTER_BAR);
        expect(store.getSnapshot().loopRangeBars?.bars).toBe('');

        api.playbackRangeChanged.trigger({ playbackRange: null });
        expect(store.getSnapshot().loopRangeBars).toBeNull();
    });

    it('provides the song as played once it can be played, and none without a player', () => {
        api.settings.player.playerMode = alphaTab.PlayerMode.EnabledSynthesizer;
        api.isReadyForPlayback = false;
        const loading = createStore(api);
        api.midiLoad.trigger({});
        expect(loading.getSnapshot().tickCache).toBeNull();
        api.isReadyForPlayback = true;
        api.playerReady.trigger();
        expect(loading.getSnapshot().tickCache).toBe(api.tickCache);

        // a new player or edited alphaTex replaces it without a gap
        api.isReadyForPlayback = false;
        api.playerReady.trigger();
        expect(loading.getSnapshot().tickCache).toBe(api.tickCache);
        const score = scoreFromTex(TEX);
        api.scoreLoaded.trigger(score);
        api.tickCache = tickCacheFor(score);
        api.midiLoad.trigger({});
        expect(loading.getSnapshot().tickCache).toBe(api.tickCache);

        api.settings.player.playerMode = alphaTab.PlayerMode.Disabled;
        api.scoreLoaded.trigger(score);
        expect(loading.getSnapshot().tickCache).toBeNull();
        loading.destroy();
    });

    it('moves at once when seeking while the player is replaced, also at half speed', () => {
        store.setPlaybackSpeed(0.5);
        store.rebuildPlayer();
        store.seekToTick(QUARTER_BAR);
        expect(store.getSnapshot().currentTime).toBe(4000);
    });

    it('applies the track mix to the synthesizer again after a MIDI load and a new player', () => {
        const [lead, bass] = api.score!.tracks;
        store.setTrackMute(bass, true);
        store.setTrackVolume(lead, 0.5);
        store.setTransposeAllTracks(2);

        for (const reload of [() => api.midiLoaded.trigger({}), () => api.playerReady.trigger()]) {
            api.changeTrackMute.mockClear();
            api.changeTrackVolume.mockClear();
            api.changeTrackTranspositionPitch.mockClear();
            reload();
            expect(api.changeTrackMute).toHaveBeenCalledWith([bass], true);
            expect(api.changeTrackMute).toHaveBeenCalledWith([lead], false);
            expect(api.changeTrackVolume).toHaveBeenCalledWith([lead], 0.5);
            expect(api.changeTrackTranspositionPitch).toHaveBeenCalledWith([bass], 2);
        }
    });

    it('combines the drum tracks, which share a channel', () => {
        const drums = scoreFromTex(
            '\\track "Kit 1" \\instrument percussion 38 \\track "Kit 2" \\instrument percussion 36 \\track "Lead" \\instrument 25 C4'
        );
        api.score = drums;
        api.scoreLoaded.trigger(drums);
        const [kit1, kit2, lead] = drums.tracks;
        expect(kit1.playbackInfo.primaryChannel).toBe(kit2.playbackInfo.primaryChannel);

        // the state of the channels after all calls, as the synthesizer keeps it
        const channels = (change: { mock: { calls: unknown[][] } }, track: alphaTab.model.Track) => {
            let last: unknown;
            for (const [tracks, value] of change.mock.calls) {
                for (const t of tracks as alphaTab.model.Track[]) {
                    if (t.playbackInfo.primaryChannel === track.playbackInfo.primaryChannel) {
                        last = value;
                    }
                }
            }
            return last;
        };

        store.setTrackMute(kit1, true);
        api.midiLoaded.trigger({});
        expect(channels(api.changeTrackMute, kit1)).toBe(false);
        store.setTrackMute(kit2, true);
        expect(channels(api.changeTrackMute, kit1)).toBe(true);
        expect(channels(api.changeTrackMute, lead)).toBe(false);
        store.setTrackMute(kit1, false);
        expect(channels(api.changeTrackMute, kit1)).toBe(false);
        expect(store.getSnapshot().trackMix[1].mute).toBe(true);

        store.setTrackSolo(kit1, true);
        api.midiLoaded.trigger({});
        expect(channels(api.changeTrackSolo, kit1)).toBe(true);
        store.setTrackSolo(kit1, false);
        expect(channels(api.changeTrackSolo, kit1)).toBe(false);

        // the channel has one volume, the one set last
        store.setTrackVolume(kit1, 0.25);
        api.midiLoaded.trigger({});
        expect(channels(api.changeTrackVolume, kit1)).toBe(0.25);
        expect(store.getSnapshot().trackMix[1].volume).toBe(0.25);
        expect(store.getSnapshot().trackMix[2].volume).toBe(1);
    });

    it('keeps the mix when the same piece is parsed again and resets it for another one', () => {
        const bass = api.score!.tracks[1];
        store.setTrackMute(bass, true);

        const edited = scoreFromTex(TEX.replace('3.3.1 |', '5.3.1 |'));
        api.score = edited;
        api.scoreLoaded.trigger(edited);
        expect(store.getSnapshot().trackMix[1].mute).toBe(true);

        const other = scoreFromTex('\\track "Solo" \\staff 3.3.4 3.3.4 3.3.4 3.3.4');
        api.score = other;
        api.scoreLoaded.trigger(other);
        expect(store.getSnapshot().trackMix).toEqual({
            0: { mute: false, solo: false, volume: 1, transpose: 0, notationTranspose: 0, displayTranspose: 0 }
        });
    });

    it('renders alphaTex only without errors and reports where an error is', () => {
        api.renderScore.mockClear();
        const failed = store.loadTex('3.3.4 | x.y.z');
        expect(failed.rendered).toBe(false);
        const error = failed.diagnostics.find(d => d.severity === 'error')!;
        expect(error.code).toMatch(/^AT\d{3}$/);
        // `x.y.z` spans columns 9 to 13 of the first line.
        expect(error.start!.line).toBe(1);
        expect(error.start!.col).toBeGreaterThanOrEqual(9);
        expect(error.start!.col).toBeLessThanOrEqual(13);
        expect(api.renderScore).not.toHaveBeenCalled();

        const ok = store.loadTex('3.3.4 3.3.4 3.3.4 3.3.4', { reuseViewport: true });
        expect(ok.rendered).toBe(true);
        expect(api.renderScore).toHaveBeenCalledWith(expect.anything(), undefined, { reuseViewport: true });
    });

    it('shows nothing of a closed score, also when its player and renderer still report', () => {
        store.closeScore();
        position(QUARTER_BAR, 1000, 9000);
        api.midiLoad.trigger({});
        api.postRenderFinished.trigger();
        store.playPause();
        expect(store.getSnapshot()).toMatchObject({
            currentScore: null,
            tracks: [],
            renderedTracks: [],
            currentTime: 0,
            endTime: 0
        });
        expect(api.playPause).not.toHaveBeenCalled();
    });

    it('maps every layout mode to the display settings and back', () => {
        const { LayoutMode } = alphaTab;
        const modes = [
            ['page', LayoutMode.Page],
            ['parchment', LayoutMode.Parchment],
            ['scroll', LayoutMode.Horizontal]
        ] as const;
        for (const [key, mode] of modes) {
            store.setLayoutMode(key);
            expect(api.settings.display.layoutMode).toBe(mode);
            expect(store.getSnapshot().view.layoutMode).toBe(key);
        }
        for (const [key, mode] of modes) {
            api.settings.display.layoutMode = mode;
            api.settingsUpdated.trigger();
            expect(store.getSnapshot().view.layoutMode).toBe(key);
        }
    });

    it('exports with its own export options, starting from the construction options', () => {
        const plain = store.exportAlphaTex();
        store.exportSettings.alphaTex.comments = true;
        const commented = store.exportAlphaTex();
        expect(commented).not.toBe(plain);
        expect(commented.length).toBeGreaterThan(plain.length);
        expect(store.createDefaultExportSettings().alphaTex.comments).toBe(false);

        const preset = createStore(api, { alphaTex: { comments: true }, gp7: { showBackingTrackPanel: true } });
        try {
            expect(preset.exportAlphaTex()).toBe(commented);
            expect(preset.exportSettings.gp7.showBackingTrackPanel).toBe(true);
            expect(preset.createDefaultExportSettings().alphaTex.comments).toBe(true);
            expect(preset.createDefaultExportSettings()).not.toBe(preset.exportSettings);
        } finally {
            preset.destroy();
        }
    });
});

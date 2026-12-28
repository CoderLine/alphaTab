import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import * as alphaTab from '@coderline/alphatab';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMemoryPreferences, PlaybackPreferencesStore } from '../src/state/playback/preferences';
import type { BackingTrackSource } from '../src/state/playback/score-source';
import type { SoundFontEntry } from '../src/state/playback/soundfont-entry';
import { SoundFontLibrary } from '../src/state/playback/soundfont-library';
import { registerForSpacebar } from '../src/state/spacebar-playback';
import { PlayerStore } from '../src/state/store';
import { asApi, createFakeApi, type FakeApi, scoreFromTex } from './fake-api';

const { PlayerMode } = alphaTab;
const { PlayerState } = alphaTab.synth;
const FONTS = [{ id: 'default' }, { id: 'other' }] as SoundFontEntry[];

/** A SoundFont library whose downloads the test finishes. */
class ManualLibrary extends SoundFontLibrary {
    override prefetch = vi.fn();
    downloads: { id: string; finish: () => void; fail: () => void }[] = [];

    constructor() {
        super({ entries: FONTS, cacheName: null });
    }

    get lastDownload() {
        return this.downloads[this.downloads.length - 1];
    }

    override load(id: string): Promise<Uint8Array> {
        return new Promise((resolve, reject) => {
            this.downloads.push({
                id,
                finish: () => resolve(new Uint8Array(1)),
                fail: () => reject(new Error('offline'))
            });
        });
    }
}

/** Lets the fake play, seek and load SoundFonts like alphaTab. `finishLoading` completes a SoundFont load. */
function behave(api: FakeApi) {
    const state = (next: alphaTab.synth.PlayerState, stopped = false) => {
        api.playerState = next;
        api.playerStateChanged.trigger({ state: next, stopped });
    };
    api.isReadyForPlayback = false;
    api.actualPlayerMode = PlayerMode.Disabled;
    api.updateSettings.mockImplementation(() => {
        if (api.actualPlayerMode === api.settings.player.playerMode) {
            return;
        }
        api.actualPlayerMode = api.settings.player.playerMode;
        api.tickPosition = 0;
        // A backing-track player needs no SoundFont, and does not wait for its audio.
        api.isReadyForPlayback = api.actualPlayerMode === PlayerMode.EnabledBackingTrack;
        if (api.isReadyForPlayback) {
            api.playerReady.trigger();
        }
    });
    api.renderScore.mockImplementation((score: alphaTab.model.Score) => {
        api.score = score;
        api.scoreLoaded.trigger(score);
    });
    api.play.mockImplementation(() => {
        if (api.isReadyForPlayback) {
            state(PlayerState.Playing);
        }
    });
    api.pause.mockImplementation(() => state(PlayerState.Paused));
    api.playPause.mockImplementation(() => (api.playerState === PlayerState.Playing ? api.pause() : api.play()));
    api.resetSoundFonts.mockImplementation(() => {
        api.isReadyForPlayback = false;
        api.tickPosition = 0;
        state(PlayerState.Paused, true);
    });
    return {
        finishLoading: () => {
            api.isReadyForPlayback = true;
            api.playerReady.trigger();
            vi.runAllTimers();
        }
    };
}

describe('players on demand', () => {
    let fonts: ManualLibrary;
    let preferences: PlaybackPreferencesStore;
    let players: ReturnType<typeof createPlayer>[];

    function createPlayer(fixedSource = false, onDemand = true, backingTrack?: BackingTrackSource) {
        const api = createFakeApi();
        const { finishLoading } = behave(api);
        const store = new PlayerStore(asApi(api), {
            base: { theme: 'light', fonts: 'default', suppliedSoundFont: true },
            playback: { fixedSource, ownSoundFont: false, onDemand, soundFonts: fonts, preferences }
        });
        store.loadTex('C4.1 | C4.1 | C4.1 | \\sync 0 0 0', { backingTrack });
        return { api, store, finishLoading };
    }

    /** Finishes the last download and lets the synthesizer take the SoundFont. */
    async function deliverSoundFont(player: ReturnType<typeof createPlayer>) {
        fonts.lastDownload.finish();
        await vi.advanceTimersByTimeAsync(0);
        player.finishLoading();
    }

    beforeEach(() => {
        vi.useFakeTimers();
        fonts = new ManualLibrary();
        preferences = new PlaybackPreferencesStore(createMemoryPreferences(), fonts);
        players = [createPlayer(), createPlayer()];
    });

    afterEach(() => {
        for (const { store } of players) {
            store.destroy();
        }
        vi.useRealTimers();
    });

    it('have a player without synthesizer and SoundFont until one is started', () => {
        for (const { api, store } of players) {
            expect(api.actualPlayerMode).toBe(PlayerMode.EnabledSynthesizer);
            expect(api.isSynthesizerEnabled).toBe(false);
            expect(store.getSnapshot()).toMatchObject({ isPlaying: false, playback: { isReadyForPlayback: true } });
        }
        expect(fonts.downloads).toHaveLength(0);
    });

    it('play after one press, whenever the SoundFont arrives', async () => {
        const [{ api, store }] = players;
        api.tickPosition = 1234;
        store.playPause();
        // within the press
        expect(api.isSynthesizerEnabled).toBe(true);
        expect(api.player.output.activate).toHaveBeenCalled();
        expect(store.getSnapshot().isPlaying).toBe(true);

        await vi.advanceTimersByTimeAsync(7000);
        expect(api.play).not.toHaveBeenCalled();
        await deliverSoundFont(players[0]);
        expect(api.play).toHaveBeenCalledTimes(1);
        expect(api.tickPosition).toBe(1234);
        expect(store.getSnapshot()).toMatchObject({ isPlaying: true, playback: { isStartPending: false } });
    });

    it('keep their position when another one starts, and continue there', async () => {
        const [a, b] = players;
        a.store.playPause();
        await deliverSoundFont(a);
        a.api.tickPosition = 1234;

        b.store.playPause();
        expect(a.api.playerState).toBe(PlayerState.Paused);
        expect(a.api.resetSoundFonts).toHaveBeenCalledTimes(1);
        expect(a.api.isSynthesizerEnabled).toBe(false);
        expect(a.api.tickPosition).toBe(1234);
        expect(a.store.getSnapshot()).toMatchObject({ isPlaying: false, playback: { isReadyForPlayback: true } });
        await deliverSoundFont(b);

        a.store.playPause();
        expect(b.store.getSnapshot().isPlaying).toBe(false);
        await deliverSoundFont(a);
        expect(a.store.getSnapshot().isPlaying).toBe(true);
        expect(a.api.tickPosition).toBe(1234);
        // the player itself was never replaced
        expect(a.api.updateSettings).toHaveBeenCalledTimes(1);
    });

    it('start nothing after a second press while loading, and play after the next one', async () => {
        const [a] = players;
        a.store.playPause();
        a.store.playPause();
        expect(a.store.getSnapshot().isPlaying).toBe(false);
        await deliverSoundFont(a);
        expect(a.api.play).not.toHaveBeenCalled();
        a.store.playPause();
        expect(a.store.getSnapshot().isPlaying).toBe(true);
    });

    it('start nothing after pause() or another score while loading', async () => {
        const [a, b] = players;
        a.store.play();
        a.store.pause();
        await deliverSoundFont(a);
        b.store.play();
        b.api.scoreLoaded.trigger(b.api.score!);
        expect(b.store.getSnapshot().isPlaying).toBe(false);
        await deliverSoundFont(b);
        for (const { api } of players) {
            expect(api.play).not.toHaveBeenCalled();
        }
    });

    it('prefetch the SoundFont unless the user chose another one', () => {
        expect(fonts.prefetch).toHaveBeenCalled();
        fonts.prefetch.mockClear();
        preferences.setSoundFont('other');
        createPlayer().store.destroy();
        expect(fonts.prefetch).not.toHaveBeenCalled();
    });

    it('are released from memory once destroyed', async () => {
        vi.useRealTimers();
        const start = () => {
            const playback = {
                fixedSource: false,
                ownSoundFont: false,
                onDemand: true,
                soundFonts: fonts,
                preferences
            };
            const api = createFakeApi();
            behave(api);
            const store = new PlayerStore(asApi(api), {
                base: { theme: 'light', fonts: 'default', suppliedSoundFont: true },
                playback
            });
            api.scoreLoaded.trigger(scoreFromTex('C4.1'));
            store.play();
            expect(store.getSnapshot().isPlaying).toBe(true);
            store.destroy();
            fonts.downloads = [];
            // only the controller refers to its options
            return new WeakRef(playback);
        };
        const options = start();
        setFlagsFromString('--expose-gc');
        await new Promise(resolve => setTimeout(resolve));
        runInNewContext('gc')();
        expect(options.deref()).toBeUndefined();
    });

    it('play only the second of two pressed quickly, also when the first receives its SoundFont late', async () => {
        const [a, b] = players;
        a.store.playPause();
        fonts.downloads[0].finish();
        await vi.advanceTimersByTimeAsync(0);
        expect(a.api.loadSoundFont).toHaveBeenCalled();
        b.store.playPause();
        a.api.resetSoundFonts.mockClear();
        a.finishLoading();
        expect(a.api.resetSoundFonts).toHaveBeenCalledTimes(1);
        await deliverSoundFont(b);
        expect(a.api.play).not.toHaveBeenCalled();
        expect(a.store.getSnapshot().isPlaying).toBe(false);
        expect(b.store.getSnapshot().isPlaying).toBe(true);
    });

    it('report a failed download, and play after a retry or another press', async () => {
        const [a] = players;
        for (const again of [() => a.store.retryPlayback(), () => a.store.playPause()]) {
            a.store.playPause();
            fonts.lastDownload.fail();
            await vi.advanceTimersByTimeAsync(0);
            expect(a.store.getSnapshot()).toMatchObject({
                isPlaying: false,
                playback: { notice: 'SoundFont could not be loaded: offline', isReadyForPlayback: true }
            });
            again();
            expect(a.store.getSnapshot()).toMatchObject({ isPlaying: true, playback: { notice: null } });
            await deliverSoundFont(a);
            expect(a.api.playerState).toBe(PlayerState.Playing);
            players[1].store.playPause();
        }
    });

    it('report no failed download once another SoundFont is chosen', async () => {
        const [a] = players;
        a.store.playPause();
        fonts.lastDownload.fail();
        await vi.advanceTimersByTimeAsync(0);
        expect(a.store.getSnapshot().playback.notice).toBe('SoundFont could not be loaded: offline');

        preferences.setSoundFont('other');
        expect(a.store.getSnapshot().playback).toMatchObject({ preparing: { kind: 'soundFont' }, notice: null });
        await deliverSoundFont(a);
        expect(a.store.getSnapshot().playback).toMatchObject({ preparing: null, notice: null });
    });

    it('load another SoundFont at once only into the active one', async () => {
        const [a, b] = players;
        a.store.playPause();
        await deliverSoundFont(a);
        fonts.downloads.length = 0;
        preferences.setSoundFont('other');
        expect(fonts.downloads.map(d => d.id)).toEqual(['other']);
        b.store.playPause();
        expect(fonts.downloads.map(d => d.id)).toEqual(['other', 'other']);
    });

    it('start with the space key like with the button', () => {
        const [{ store }] = players;
        const element = document.body.appendChild(document.createElement('div'));
        element.getBoundingClientRect = () => new DOMRect(0, 0, 100, 100);
        const unregister = registerForSpacebar(element, store);
        const press = () => document.body.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', bubbles: true }));
        press();
        expect(store.getSnapshot().isPlaying).toBe(true);
        press();
        expect(store.getSnapshot().isPlaying).toBe(false);
        unregister();
    });

    it('keep their synthesizer when the player mode is fixed', () => {
        const fixed = createPlayer(true);
        fixed.store.playPause();
        expect(fixed.api.isSynthesizerEnabled).toBe(true);
        expect(fixed.api.playPause).toHaveBeenCalledTimes(1);
        fixed.store.destroy();
    });

    describe('with a recording', () => {
        let recording: ReturnType<typeof createPlayer>;
        let requests: { finish: () => void; fail: () => void }[];
        let recordings = 0;

        /** Finishes the last download of the recording. */
        async function answer(result: 'finish' | 'fail') {
            requests[requests.length - 1][result]();
            await vi.advanceTimersByTimeAsync(0);
        }

        function createRecordingPlayer(onDemand = true) {
            const player = createPlayer(false, onDemand, {
                kind: 'external',
                // The downloads are shared per address.
                audioUrl: `/recording-${++recordings}.ogg`,
                syncPoints: { from: 'score' }
            });
            players.push(player);
            return player;
        }

        const refused = () =>
            new alphaTab.AlphaTabError(alphaTab.AlphaTabErrorType.BackingTrack, 'The browser cannot play it');
        const failure = (reason: string) => `Backing track unavailable (${reason}), using the synthesizer.`;

        beforeEach(() => {
            requests = [];
            vi.stubGlobal('fetch', () => {
                return new Promise<Response>((resolve, reject) => {
                    requests.push({
                        finish: () => resolve(new Response(new Uint8Array(8))),
                        fail: () => reject(new Error('offline'))
                    });
                });
            });
            recording = createRecordingPlayer();
        });

        afterEach(() => {
            vi.unstubAllGlobals();
        });

        it('add it to the player at its position', async () => {
            const { api, store } = recording;
            expect(api.actualPlayerMode).toBe(PlayerMode.EnabledBackingTrack);
            expect(store.getSnapshot()).toMatchObject({ isPlaying: false, playback: { isReadyForPlayback: true } });
            api.tickPosition = 1234;
            await answer('finish');
            expect(api.player.loadBackingTrack).toHaveBeenCalledWith(api.score);
            expect(api.score!.backingTrack!.rawAudioFile).toHaveLength(8);
            expect(api.tickPosition).toBe(1234);
            expect(api.play).not.toHaveBeenCalled();
            expect(api.updateSettings).toHaveBeenCalledTimes(1);
        });

        it('start it within the press and without a SoundFont, also when returning to it', async () => {
            const [other] = players;
            const { api, store } = recording;
            await answer('finish');
            store.playPause();
            expect(api.playerState).toBe(PlayerState.Playing);
            api.tickPosition = 1234;
            expect(fonts.downloads).toHaveLength(0);

            other.store.playPause();
            expect(api.playerState).toBe(PlayerState.Paused);
            store.playPause();
            expect(api.playerState).toBe(PlayerState.Playing);
            expect(other.store.getSnapshot().isPlaying).toBe(false);
            expect(api.tickPosition).toBe(1234);
            expect(api.player.loadBackingTrack).toHaveBeenCalledTimes(1);
        });

        it('play it on arrival after an earlier press, which allows its sound', async () => {
            const { api, store } = recording;
            api.tickPosition = 1234;
            store.playPause();
            expect(api.player.output.play).toHaveBeenCalledTimes(1);
            expect(api.player.output.pause).toHaveBeenCalledTimes(1);
            expect(api.play).not.toHaveBeenCalled();
            expect(store.getSnapshot()).toMatchObject({
                isPlaying: true,
                playback: { preparing: { kind: 'backingTrack' } }
            });

            await answer('finish');
            expect(api.playerState).toBe(PlayerState.Playing);
            expect(api.tickPosition).toBe(1234);
            expect(store.getSnapshot().playback).toMatchObject({ isStartPending: false, preparing: null });
        });

        it('play nothing on arrival when another one was started meanwhile', async () => {
            recording.store.playPause();
            players[0].store.playPause();
            await answer('finish');
            expect(recording.api.play).not.toHaveBeenCalled();
            expect(recording.store.getSnapshot().isPlaying).toBe(false);
        });

        it('wait with the synthesizer when it cannot be loaded, until a retry', async () => {
            const { api, store } = recording;
            api.tickPosition = 1234;
            await answer('fail');
            expect(api.tickPosition).toBe(1234);
            expect(store.getSnapshot()).toMatchObject({
                isPlaying: false,
                playback: { notice: failure('offline'), isReadyForPlayback: true, effective: 'synthesizer' }
            });
            expect(api.isSynthesizerEnabled).toBe(false);
            expect(fonts.downloads).toHaveLength(0);

            store.retryPlayback();
            expect(store.getSnapshot()).toMatchObject({ isPlaying: false, playback: { notice: null } });
            await answer('finish');
            expect(store.getSnapshot()).toMatchObject({
                isPlaying: false,
                playback: { effective: 'backingTrack', notice: null }
            });
            store.playPause();
            expect(api.playerState).toBe(PlayerState.Playing);
        });

        it('leave no status of it when the score is closed', async () => {
            const { store } = recording;
            expect(store.getSnapshot().playback.preparing).toMatchObject({ kind: 'backingTrack' });
            store.closeScore();
            expect(store.getSnapshot().playback).toMatchObject({ preparing: null, notice: null });
            await answer('fail');
            expect(store.getSnapshot().playback).toMatchObject({ preparing: null, notice: null });

            const failed = createRecordingPlayer();
            await answer('fail');
            expect(failed.store.getSnapshot().playback.notice).toBe(failure('offline'));
            failed.store.closeScore();
            expect(failed.store.getSnapshot().playback).toMatchObject({ preparing: null, notice: null });
        });

        it('drop the press when it cannot be loaded, and play the synthesizer after the next one', async () => {
            const { api, store } = recording;
            store.playPause();
            await answer('fail');
            expect(store.getSnapshot().isPlaying).toBe(false);
            store.playPause();
            expect(store.getSnapshot()).toMatchObject({ isPlaying: true, playback: { notice: failure('offline') } });
            expect(api.isSynthesizerEnabled).toBe(true);
            await deliverSoundFont(recording);
            expect(api.playerState).toBe(PlayerState.Playing);
        });

        it('offer the synthesizer when the browser refuses it', async () => {
            const { api, store } = recording;
            await answer('finish');
            api.error.trigger(refused());
            expect(store.getSnapshot().playback).toMatchObject({
                notice: failure('your browser cannot play it'),
                effective: 'synthesizer',
                isReadyForPlayback: true
            });
            store.playPause();
            await deliverSoundFont(recording);
            expect(api.playerState).toBe(PlayerState.Playing);
        });

        it('offer the synthesizer in a player which is alone on its page, too', async () => {
            const { api, store, finishLoading } = createRecordingPlayer(false);
            await answer('finish');
            expect(store.getSnapshot().playback).toMatchObject({ effective: 'backingTrack', isReadyForPlayback: true });
            api.error.trigger(refused());
            // the button waits for the SoundFont
            expect(store.getSnapshot().playback).toMatchObject({
                notice: failure('your browser cannot play it'),
                isReadyForPlayback: false
            });
            fonts.lastDownload.finish();
            await vi.advanceTimersByTimeAsync(0);
            finishLoading();
            expect(store.getSnapshot().playback).toMatchObject({ effective: 'synthesizer', isReadyForPlayback: true });
        });

        it('keep the position when another one starts while the source of the active one changes', async () => {
            const { api, store } = recording;
            await answer('finish');
            store.playPause();
            store.playPause();
            api.tickPosition = 1234;
            preferences.setSource('synthesizer');
            players[0].store.playPause();
            expect(api.tickPosition).toBe(1234);
            expect(api.customCursorHandler).toBeUndefined();
            store.seekToTick(960);
            expect(api.tickPosition).toBe(960);
        });

        it('play the source chosen after the press, whatever happens to the one before', async () => {
            const { api, store } = recording;
            store.playPause();
            preferences.setSource('synthesizer');
            expect(store.getSnapshot().isPlaying).toBe(true);
            await answer('fail');
            expect(store.getSnapshot()).toMatchObject({ isPlaying: true, playback: { notice: null } });
            await deliverSoundFont(recording);
            expect(store.getSnapshot().playback.effective).toBe('synthesizer');
            expect(api.playerState).toBe(PlayerState.Playing);
        });

        it('play it when it arrives after a retry during the press', async () => {
            const { api, store } = recording;
            await answer('fail');
            store.playPause();
            store.retryPlayback();
            expect(store.getSnapshot().isPlaying).toBe(true);
            await answer('finish');
            vi.runAllTimers();
            expect(store.getSnapshot().playback.effective).toBe('backingTrack');
            expect(api.playerState).toBe(PlayerState.Playing);
        });

        it('follow the preferred source at the position, waiting and active', async () => {
            const { api, store } = recording;
            await answer('finish');
            api.tickPosition = 1234;
            preferences.setSource('synthesizer');
            expect(store.getSnapshot().playback.effective).toBe('synthesizer');
            expect(api.isSynthesizerEnabled).toBe(false);
            expect(api.tickPosition).toBe(1234);
            expect(api.customCursorHandler).toBeUndefined();
            store.seekToTick(960);
            expect(api.tickPosition).toBe(960);

            store.playPause();
            await deliverSoundFont(recording);
            api.tickPosition = 1234;
            preferences.setSource('backingTrackWhenAvailable');
            await vi.advanceTimersByTimeAsync(0);
            expect(store.getSnapshot().playback.effective).toBe('backingTrack');
            expect(api.playerState).toBe(PlayerState.Playing);
            expect(api.tickPosition).toBe(1234);
        });
    });
});

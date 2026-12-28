import * as alphaTab from '@coderline/alphatab';
import { describe, expect, it } from 'vitest';
import { PlaybackController } from '../src/state/playback/playback-controller';
import { createMemoryPreferences, PlaybackPreferencesStore } from '../src/state/playback/preferences';
import { asApi, createFakeApi, scoreFromTex } from './fake-api';

const { PlayerMode } = alphaTab;

/** A page which leaves the choice of the player to alphaTab; the recording of the previous song still plays. */
function createAutomatic() {
    const api = createFakeApi();
    api.settings.player.playerMode = PlayerMode.EnabledAutomatic;
    api.actualPlayerMode = PlayerMode.EnabledBackingTrack;
    const controller = new PlaybackController(asApi(api), {
        fixedSource: true,
        ownSoundFont: true,
        onDemand: false,
        soundFonts: null,
        preferences: new PlaybackPreferencesStore(createMemoryPreferences(), null)
    });
    return { api, controller };
}

const settle = () => new Promise<void>(resolve => setTimeout(resolve, 0));

function withRecording(): alphaTab.model.Score {
    const score = scoreFromTex('3.3');
    score.backingTrack = new alphaTab.model.BackingTrack();
    score.backingTrack.rawAudioFile = new Uint8Array(1);
    return score;
}

describe('player mode set by the page', () => {
    it('waits for the player of alphaTab when the next song has no recording', async () => {
        const { api, controller } = createAutomatic();
        api.scoreLoaded.trigger(withRecording());
        await settle();
        expect(controller.getSnapshot().target).toBe('backingTrack');
        api.scoreLoaded.trigger(scoreFromTex('3.3'));
        await settle();
        expect(controller.getSnapshot()).toMatchObject({ target: null, notice: null });
        api.actualPlayerMode = PlayerMode.EnabledSynthesizer;
        api.player.ready.trigger();
        await settle();
        expect(controller.getSnapshot()).toMatchObject({ target: 'synthesizer', effective: 'synthesizer' });
        expect(api.settings.player.playerMode).toBe(PlayerMode.EnabledAutomatic);
    });

    it('keeps the mode when the player is rebuilt', () => {
        const { api, controller } = createAutomatic();
        controller.rebuildPlayer();
        expect(api.updateSettings).toHaveBeenCalledTimes(2);
        expect(api.settings.player.playerMode).toBe(PlayerMode.EnabledAutomatic);
    });
});

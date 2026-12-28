import type { AlphaTabApiBase } from '@coderline/alphatab/AlphaTabApiBase';
import { AlphaTabStateProperty } from '@coderline/alphatab/AlphaTabState';
import type { Score } from '@coderline/alphatab/model/Score';
import { PlayerMode } from '@coderline/alphatab/PlayerSettings';
import { Settings } from '@coderline/alphatab/Settings';
import { PlayerState } from '@coderline/alphatab/synth/PlayerState';
import { TestPlatformFacade } from 'test/TestPlatformFacade';
import { TestUiFacade } from 'test/visualTests/TestUiFacade';
import { describe, expect, it } from 'vitest';

describe('AlphaTabStateTests', () => {
    function createApi(): AlphaTabApiBase<unknown> {
        const settings = new Settings();
        settings.core.engine = 'svg';
        settings.player.playerMode = PlayerMode.Disabled;
        const facade = new TestPlatformFacade();
        facade.host.width = 800;
        return TestUiFacade.createTestApi(facade, settings);
    }

    it('starts-empty', () => {
        const api = createApi();
        const state = api.state;
        expect(state.score).toBe(null);
        expect(state.playerState).toBe(PlayerState.Paused);
        expect(state.isReadyForPlayback).toBe(false);
        expect(state.position.currentTime).toBe(0);
        expect(state.error).toBe(null);
        expect(state.tracks.length).toBe(0);
        expect(state.isRendering).toBe(false);
        expect(state.playbackRange).toBe(null);
        api.destroy();
    });

    it('follows-scores-and-errors', () => {
        const api = createApi();
        const state = api.state;
        const changed: AlphaTabStateProperty[] = [];
        state.changed.on(p => {
            if (p === AlphaTabStateProperty.Score || p === AlphaTabStateProperty.Error) {
                changed.push(p);
            }
        });

        api.load(new Uint8Array([1, 2, 3]));
        expect(state.error).not.toBe(null);

        api.tex('\\title "Tex" C4.4');
        expect(state.score).toBe(api.score);
        expect(state.error).toBe(null);
        expect(changed.length).toBe(3);
        expect(changed[0]).toBe(AlphaTabStateProperty.Error);
        expect(changed[1]).toBe(AlphaTabStateProperty.Score);
        expect(changed[2]).toBe(AlphaTabStateProperty.Error);

        api.tex('\\title "Second" C4.4');
        expect(changed.length).toBe(4);
        expect(changed[3]).toBe(AlphaTabStateProperty.Score);
        api.destroy();
    });

    it('handlers-of-the-app-read-the-state-of-the-event-they-handle', () => {
        const api = createApi();
        const state = api.state;
        const loadedScores: Score[] = [];
        const stateScores: (Score | null)[] = [];
        const raisedErrors: Error[] = [];
        const stateErrors: (Error | null)[] = [];
        api.scoreLoaded.on(score => {
            loadedScores.push(score);
            stateScores.push(state.score);
        });
        api.error.on(e => {
            raisedErrors.push(e);
            stateErrors.push(state.error);
        });

        api.tex('\\title "First" C4.4 D4.4');
        api.load(new Uint8Array([1, 2, 3]));
        api.tex('\\title "Second" C4.4 D4.4');

        expect(loadedScores.length).toBe(2);
        expect(stateScores[0]).toBe(loadedScores[0]);
        expect(stateScores[1]).toBe(loadedScores[1]);
        expect(raisedErrors.length).toBe(1);
        expect(stateErrors[0]).toBe(raisedErrors[0]);
        api.destroy();
    });

    it('follows-the-rendered-tracks-and-the-rendering', () => {
        const api = createApi();
        const state = api.state;
        const changed: AlphaTabStateProperty[] = [];
        const renderingAtStart: boolean[] = [];
        state.changed.on(p => {
            changed.push(p);
        });
        api.renderStarted.on(_ => {
            renderingAtStart.push(state.isRendering);
        });

        api.tex('\\track "A" C4.4 | \\track "B" D4.4', [0, 1]);
        expect(renderingAtStart).toEqual([true]);
        expect(state.isRendering).toBe(false);
        expect(state.tracks).toEqual(api.tracks);
        expect(state.tracks.length).toBe(2);
        expect(changed.filter(p => p === AlphaTabStateProperty.Tracks).length).toBe(1);
        expect(changed.filter(p => p === AlphaTabStateProperty.IsRendering).length).toBe(2);

        const tracks = state.tracks;
        api.renderTracks([api.score!.tracks[0], api.score!.tracks[1]]);
        expect(state.tracks).toBe(tracks);
        expect(changed.filter(p => p === AlphaTabStateProperty.Tracks).length).toBe(1);

        api.renderTracks([api.score!.tracks[1]]);
        expect(state.tracks.length).toBe(1);
        expect(state.tracks[0]).toBe(api.score!.tracks[1]);
        expect(changed.filter(p => p === AlphaTabStateProperty.Tracks).length).toBe(2);
        api.destroy();
    });
});

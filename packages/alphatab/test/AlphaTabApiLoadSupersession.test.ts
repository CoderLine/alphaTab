/**
 * Pins which request for the displayed score wins when loads complete late.
 */
import type { AlphaTabApiBase } from '@coderline/alphatab/AlphaTabApiBase';
import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import type { Score } from '@coderline/alphatab/model/Score';
import { PlayerMode } from '@coderline/alphatab/PlayerSettings';
import { Settings } from '@coderline/alphatab/Settings';
import { DeferredLoadPlatformFacade } from 'test/DeferredLoadPlatformFacade';
import { TestUiFacade } from 'test/visualTests/TestUiFacade';
import { describe, expect, it } from 'vitest';

/**
 * @internal
 */
class SupersessionFixture {
    public readonly facade: DeferredLoadPlatformFacade = new DeferredLoadPlatformFacade();
    public readonly api: AlphaTabApiBase<unknown>;
    public readonly settings: Settings;
    public scoresLoaded: number = 0;
    public readonly errors: Error[] = [];

    public constructor() {
        const settings = new Settings();
        settings.core.engine = 'svg';
        settings.player.playerMode = PlayerMode.Disabled;
        this.settings = settings;
        this.api = TestUiFacade.createTestApi(this.facade, settings);
        this.api.scoreLoaded.on(_ => {
            this.scoresLoaded++;
        });
        this.api.error.on(e => {
            this.errors.push(e);
        });
    }

    public score(title: string): Score {
        return ScoreLoader.loadAlphaTex(`\\title "${title}" \\track "A" C4.4 | \\track "B" D4.4`, this.settings);
    }
}

describe('AlphaTabApiLoadSupersessionTests', () => {
    it('later-load-wins', () => {
        const f = new SupersessionFixture();
        expect(f.api.load('deferred:first')).toBe(true);
        expect(f.api.load('deferred:second')).toBe(true);
        f.facade.loads[1].success(f.score('Second'));
        f.facade.loads[0].success(f.score('First'));
        expect(f.api.score!.title).toBe('Second');
        expect(f.scoresLoaded).toBe(1);
        expect(f.api.engine.isLoadPending).toBe(false);
        f.api.destroy();
    });

    it('rendering-another-score-supersedes-a-pending-load', () => {
        const f = new SupersessionFixture();
        f.api.load('deferred:late');
        expect(f.api.engine.isLoadPending).toBe(true);
        const other = f.score('Other');
        f.api.renderTracks([other.tracks[1]]);
        expect(f.api.engine.isLoadPending).toBe(false);

        f.facade.loads[0].success(f.score('Late'));
        expect(f.api.score).toBe(other);
        expect(f.api.tracks.length).toBe(1);
        expect(f.api.tracks[0].index).toBe(1);
        expect(f.scoresLoaded).toBe(1);
        f.api.destroy();
    });

    it('rendering-other-tracks-of-the-displayed-score-keeps-a-pending-load', () => {
        const f = new SupersessionFixture();
        const displayed = f.score('Displayed');
        f.api.renderScore(displayed);
        f.api.load('deferred:late', [1]);
        f.api.renderScore(displayed, [1]);
        expect(f.api.engine.isLoadPending).toBe(true);
        expect(f.api.tracks[0].index).toBe(1);

        f.facade.loads[0].success(f.score('Late'));
        expect(f.api.score!.title).toBe('Late');
        expect(f.api.tracks[0].index).toBe(1);
        expect(f.scoresLoaded).toBe(2);
        f.api.destroy();
    });

    it('tex-supersedes-a-pending-load', () => {
        const f = new SupersessionFixture();
        f.api.load('deferred:late');
        f.api.tex('\\title "Tex" C4.4');
        f.facade.loads[0].success(f.score('Late'));
        expect(f.api.score!.title).toBe('Tex');
        expect(f.scoresLoaded).toBe(1);
        f.api.destroy();
    });

    it('unsupported-data-keeps-a-pending-load', () => {
        const f = new SupersessionFixture();
        f.api.load('deferred:pending');
        expect(f.api.load('unsupported')).toBe(false);
        expect(f.api.engine.isLoadPending).toBe(true);

        f.facade.loads[0].success(f.score('Pending'));
        expect(f.api.score!.title).toBe('Pending');
        expect(f.errors.length).toBe(0);
        f.api.destroy();
    });

    it('scores-load-synchronously', () => {
        const f = new SupersessionFixture();
        f.api.load('deferred:late');
        const score = f.score('Score');
        expect(f.api.load(score)).toBe(true);
        expect(f.api.score).toBe(score);
        expect(f.api.engine.isLoadPending).toBe(false);

        f.facade.loads[0].success(f.score('Late'));
        expect(f.api.score).toBe(score);
        f.api.destroy();
    });

    it('stale-errors-are-dropped', () => {
        const f = new SupersessionFixture();
        f.api.load('deferred:failing');
        f.api.load('deferred:current');
        f.facade.loads[0].error(new Error('stale'));
        expect(f.errors.length).toBe(0);
        expect(f.api.engine.isLoadPending).toBe(true);

        f.facade.loads[1].error(new Error('current'));
        expect(f.errors.length).toBe(1);
        expect(f.errors[0].message).toBe('current');
        expect(f.api.engine.isLoadPending).toBe(false);
        f.api.destroy();
    });

    it('destroy-drops-a-pending-load', () => {
        const f = new SupersessionFixture();
        f.api.load('deferred:late');
        f.api.destroy();
        expect(f.api.engine.isLoadPending).toBe(false);

        f.facade.loads[0].success(f.score('Late'));
        expect(f.api.score).toBe(null);
        expect(f.scoresLoaded).toBe(0);
    });
});

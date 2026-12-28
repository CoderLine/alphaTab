import type { AlphaTabApiBase } from '@coderline/alphatab/AlphaTabApiBase';
import { AlphaTabSource } from '@coderline/alphatab/AlphaTabSource';
import { Gp7Exporter } from '@coderline/alphatab/exporter/Gp7Exporter';
import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { PlayerMode } from '@coderline/alphatab/PlayerSettings';
import { Settings } from '@coderline/alphatab/Settings';
import type { SourceApplier } from '@coderline/alphatab/SourceApplier';
import { TrackSelection } from '@coderline/alphatab/TrackSelection';
import { DeferredLoadPlatformFacade } from 'test/DeferredLoadPlatformFacade';
import { ManualDispatcher } from 'test/TestPlatformFacade';
import { TestUiFacade } from 'test/visualTests/TestUiFacade';
import { describe, expect, it } from 'vitest';

/**
 * @internal
 */
class ApplierFixture {
    public readonly facade: DeferredLoadPlatformFacade = new DeferredLoadPlatformFacade();
    public readonly api: AlphaTabApiBase<unknown>;
    public readonly applier: SourceApplier<unknown>;
    public readonly settings: Settings;
    public scoresLoaded: number = 0;
    public renders: number = 0;
    public readonly errors: Error[] = [];

    public constructor() {
        const settings = new Settings();
        settings.core.engine = 'svg';
        settings.player.playerMode = PlayerMode.Disabled;
        this.settings = settings;
        this.facade.dispatcher = new ManualDispatcher();
        this.api = TestUiFacade.createTestApi(this.facade, settings);
        this.applier = this.api.sources;
        this.api.scoreLoaded.on(_ => {
            this.scoresLoaded++;
        });
        this.api.renderStarted.on(_ => {
            this.renders++;
        });
        this.api.error.on(e => {
            this.errors.push(e);
        });
    }

    /** Runs the deferred UI work, the pending apply included. */
    public async turn(): Promise<void> {
        this.facade.dispatcher!.runAll();
    }

    public async apply(source: AlphaTabSource | null, tracks: TrackSelection): Promise<void> {
        this.applier.apply(source, tracks);
        await this.turn();
    }

    public trackIndexes(): number[] {
        const indexes: number[] = [];
        for (const track of this.api.tracks) {
            indexes.push(track.index);
        }
        return indexes;
    }
}

describe('SourceApplierTests', () => {
    it('the-api-object-keeps-one-applier', () => {
        const f = new ApplierFixture();
        expect(f.api.sources).toBe(f.applier);
    });

    const multiTrackTex = '\\track "A" C4.4 | \\track "B" D4.4 | \\track "C" E4.4';

    it('source-and-tracks-apply-like-the-controls', async () => {
        const f = new ApplierFixture();
        const source = AlphaTabSource.tex(multiTrackTex);
        await f.apply(source, TrackSelection.first);
        expect(f.scoresLoaded).toBe(1);
        expect(f.trackIndexes()).toEqual([0]);

        await f.apply(AlphaTabSource.tex(multiTrackTex), TrackSelection.first);
        expect(f.scoresLoaded).toBe(1);

        const renders = f.renders;
        await f.apply(source, TrackSelection.indexes([2, 0, 7]));
        expect(f.scoresLoaded).toBe(1);
        expect(f.renders).toBe(renders + 1);
        expect(f.trackIndexes()).toEqual([2, 0]);

        await f.apply(null, TrackSelection.all);
        expect(f.trackIndexes()).toEqual([0, 1, 2]);
        await f.apply(null, TrackSelection.first);
        expect(f.trackIndexes()).toEqual([0]);

        await f.apply(source, TrackSelection.first);
        expect(f.scoresLoaded).toBe(1);
        expect(f.applier.source).toBe(source);
        expect(f.errors.length).toBe(0);
        f.api.destroy();
    });

    it('a-new-source-loads-and-null-keeps-the-score-and-the-source', async () => {
        const f = new ApplierFixture();
        const first = AlphaTabSource.tex('\\title "First" C4.4');
        const other = AlphaTabSource.tex('\\title "Other" C4.4');
        await f.apply(first, TrackSelection.first);
        await f.apply(other, TrackSelection.all);
        expect(f.api.score!.title).toBe('Other');
        await f.apply(null, TrackSelection.all);
        expect(f.applier.source).toBe(other);
        await f.apply(other, TrackSelection.all);
        expect(f.scoresLoaded).toBe(2);
        await f.apply(first, TrackSelection.all);
        expect(f.scoresLoaded).toBe(3);
        expect(f.api.score!.title).toBe('First');
        f.api.destroy();
    });

    it('the-displayed-source-is-the-applied-one-until-the-app-shows-another-score', async () => {
        const f = new ApplierFixture();
        expect(f.applier.displayedSource).toBeNull();
        const source = AlphaTabSource.tex(multiTrackTex);
        await f.apply(source, TrackSelection.first);
        expect(f.applier.displayedSource).toBe(source);

        // other tracks of the same score keep it
        await f.apply(null, TrackSelection.all);
        expect(f.applier.displayedSource).toBe(source);

        f.api.tex('\\title "App" C4.4');
        expect(f.applier.displayedSource).toBeNull();
        expect(f.applier.source).toBe(source);

        await f.apply(source, TrackSelection.first);
        expect(f.applier.displayedSource).toBe(source);
        f.api.destroy();
    });

    it('tracks-apply-to-scores-loaded-through-the-api', async () => {
        const f = new ApplierFixture();
        await f.apply(null, TrackSelection.first);
        expect(f.scoresLoaded).toBe(0);
        f.api.tex(multiTrackTex);
        await f.apply(null, TrackSelection.all);
        expect(f.trackIndexes()).toEqual([0, 1, 2]);
        expect(f.scoresLoaded).toBe(1);
        f.api.destroy();
    });

    it('calls-of-one-turn-apply-as-one-combination', async () => {
        const f = new ApplierFixture();
        const source = AlphaTabSource.tex(multiTrackTex);
        await f.apply(source, TrackSelection.all);
        const renders = f.renders;

        f.applier.apply(null, TrackSelection.first);
        f.applier.apply(source, TrackSelection.first);
        f.applier.apply(source, TrackSelection.all);
        expect(f.renders).toBe(renders);
        await f.turn();
        expect(f.scoresLoaded).toBe(1);
        expect(f.renders).toBe(renders);

        const other = AlphaTabSource.tex('\\title "Other" C4.4');
        f.applier.apply(other, TrackSelection.first);
        f.applier.apply(null, TrackSelection.first);
        await f.turn();
        expect(f.scoresLoaded).toBe(2);
        expect(f.api.score!.title).toBe('Other');
        expect(f.errors.length).toBe(0);
        f.api.destroy();
    });

    it('tracks-changed-during-its-pending-load-apply-when-it-completes', async () => {
        const f = new ApplierFixture();
        f.api.tex('\\title "Old" C4.4');
        const renders = f.renders;
        const source = AlphaTabSource.url('deferred:song');
        await f.apply(source, TrackSelection.first);
        await f.apply(source, TrackSelection.all);
        expect(f.renders).toBe(renders);
        expect(f.facade.loads.length).toBe(1);

        f.facade.loads[0].success(ScoreLoader.loadAlphaTex(multiTrackTex, f.settings));
        expect(f.scoresLoaded).toBe(2);
        expect(f.trackIndexes()).toEqual([0, 1, 2]);
        f.api.destroy();
    });

    it('a-load-of-the-app-supersedes-the-pending-load-of-the-applier', async () => {
        const f = new ApplierFixture();
        f.api.tex(multiTrackTex);
        const displayed = f.api.score;
        const source = AlphaTabSource.url('deferred:applier');
        await f.apply(source, TrackSelection.first);
        f.api.load('deferred:app', [0]);
        f.facade.loads[0].success(ScoreLoader.loadAlphaTex('\\title "Applier" C4.4', f.settings));
        expect(f.api.score).toBe(displayed);

        f.facade.loads[1].success(ScoreLoader.loadAlphaTex('\\title "App" C4.4', f.settings));
        expect(f.api.score!.title).toBe('App');

        // the applier's load is gone: applying its source again loads it
        await f.apply(source, TrackSelection.all);
        expect(f.facade.loads.length).toBe(3);
        f.facade.loads[2].success(ScoreLoader.loadAlphaTex(multiTrackTex, f.settings));
        expect(f.trackIndexes()).toEqual([0, 1, 2]);
        expect(f.applier.displayedSource).toBe(source);
        expect(f.errors.length).toBe(0);
        f.api.destroy();
    });

    it('a-source-loads-again-after-the-app-showed-another-score', async () => {
        const f = new ApplierFixture();
        const source = AlphaTabSource.tex('\\title "Source" C4.4');
        await f.apply(source, TrackSelection.first);
        f.api.tex('\\title "App" C4.4');
        expect(f.scoresLoaded).toBe(2);

        await f.apply(AlphaTabSource.tex('\\title "Source" C4.4'), TrackSelection.first);
        expect(f.scoresLoaded).toBe(3);
        expect(f.api.score!.title).toBe('Source');

        // the displayed score is the source's again: an equal source is a no-op
        await f.apply(source, TrackSelection.first);
        expect(f.scoresLoaded).toBe(3);
        f.api.destroy();
    });

    it('an-equal-source-during-its-own-pending-load-loads-once', async () => {
        const f = new ApplierFixture();
        f.api.tex('\\title "Old" C4.4');
        const source = AlphaTabSource.url('deferred:song');
        await f.apply(source, TrackSelection.first);
        await f.apply(AlphaTabSource.url('deferred:song'), TrackSelection.first);
        expect(f.facade.loads.length).toBe(1);
        expect(f.applier.displayedSource).toBeNull();
        f.api.destroy();
    });

    it('a-failed-load-does-not-count-as-displayed', async () => {
        const f = new ApplierFixture();
        const first = AlphaTabSource.tex('\\title "First" C4.4');
        await f.apply(first, TrackSelection.first);
        const broken = AlphaTabSource.url('deferred:broken');
        await f.apply(broken, TrackSelection.first);
        f.facade.loads[0].error(new Error('broken'));
        expect(f.applier.displayedSource).toBe(first);

        await f.apply(broken, TrackSelection.first);
        expect(f.facade.loads.length).toBe(2);
        f.api.destroy();
    });

    it('unsupported-and-broken-sources-reach-the-error-event', async () => {
        const f = new ApplierFixture();
        await f.apply(AlphaTabSource.asset('song.gp'), TrackSelection.first);
        expect(f.errors.length).toBe(1);
        await f.apply(AlphaTabSource.bytes(new Uint8Array([1, 2, 3])), TrackSelection.first);
        expect(f.errors.length).toBe(2);
        expect(f.scoresLoaded).toBe(0);
        f.api.destroy();
    });

    it('equal-bytes-and-the-same-score-load-once', async () => {
        const f = new ApplierFixture();
        const data = new Gp7Exporter().export(ScoreLoader.loadAlphaTex('C4.4', f.settings), f.settings);
        await f.apply(AlphaTabSource.bytes(data), TrackSelection.first);
        expect(f.scoresLoaded).toBe(1);
        await f.apply(AlphaTabSource.bytes(data.slice()), TrackSelection.first);
        expect(f.scoresLoaded).toBe(1);

        const score = ScoreLoader.loadAlphaTex('D4.4', f.settings);
        await f.apply(AlphaTabSource.score(score), TrackSelection.first);
        expect(f.scoresLoaded).toBe(2);
        await f.apply(AlphaTabSource.score(score), TrackSelection.first);
        expect(f.scoresLoaded).toBe(2);
        f.api.destroy();
    });

    it('applies-nothing-after-destroy', async () => {
        const f = new ApplierFixture();
        f.applier.apply(AlphaTabSource.tex('C4.4'), TrackSelection.first);
        f.api.destroy();
        await f.turn();
        expect(f.scoresLoaded).toBe(0);
        expect(f.api.score).toBe(null);
        expect(f.errors.length).toBe(0);
    });
});

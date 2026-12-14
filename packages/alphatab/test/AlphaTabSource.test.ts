import { AlphaTabSource, AlphaTabSourceKind } from '@coderline/alphatab/AlphaTabSource';
import { ControlDefaults } from '@coderline/alphatab/ControlDefaults';
import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { Score } from '@coderline/alphatab/model/Score';
import { PlayerMode } from '@coderline/alphatab/PlayerSettings';
import { TrackSelection } from '@coderline/alphatab/TrackSelection';
import { describe, expect, it } from 'vitest';

describe('AlphaTabSourceTests', () => {
    it('sources-compare-by-value', () => {
        expect(
            AlphaTabSource.bytes(new Uint8Array([1, 2])).isSameAs(AlphaTabSource.bytes(new Uint8Array([1, 2])))
        ).toBe(true);
        expect(AlphaTabSource.bytes(new Uint8Array([1])).isSameAs(AlphaTabSource.bytes(new Uint8Array([2])))).toBe(
            false
        );
        expect(AlphaTabSource.bytes(new Uint8Array([1])).isSameAs(AlphaTabSource.bytes(new Uint8Array([1, 2])))).toBe(
            false
        );
        expect(AlphaTabSource.tex('C4').isSameAs(AlphaTabSource.tex('C4'))).toBe(true);
        expect(AlphaTabSource.url('file:///a.gp').isSameAs(AlphaTabSource.url('file:///a.gp'))).toBe(true);
        expect(AlphaTabSource.url('file:///a.gp').isSameAs(AlphaTabSource.url('file:///b.gp'))).toBe(false);
        expect(AlphaTabSource.asset('a.gp').isSameAs(AlphaTabSource.asset('a.gp'))).toBe(true);
        expect(AlphaTabSource.tex('a').isSameAs(AlphaTabSource.asset('a'))).toBe(false);
        expect(AlphaTabSource.tex('a').isSameAs(null)).toBe(false);

        const score = new Score();
        expect(AlphaTabSource.score(score).isSameAs(AlphaTabSource.score(score))).toBe(true);
        expect(AlphaTabSource.score(score).isSameAs(AlphaTabSource.score(new Score()))).toBe(false);

        const value = new Score();
        expect(AlphaTabSource.platform(value).isSameAs(AlphaTabSource.platform(value))).toBe(true);
        expect(AlphaTabSource.platform(value).isSameAs(AlphaTabSource.platform(new Score()))).toBe(false);
        expect(AlphaTabSource.platform(value).kind).toBe(AlphaTabSourceKind.Platform);
        expect(AlphaTabSource.platform(value).value).toBe(value);
    });

    it('track-selections-compare-by-value', () => {
        expect(TrackSelection.indexes([1, 2]).isSameAs(TrackSelection.indexes([1, 2]))).toBe(true);
        expect(TrackSelection.indexes([1, 2]).isSameAs(TrackSelection.indexes([2, 1]))).toBe(false);
        expect(TrackSelection.indexes([]).isSameAs(TrackSelection.first)).toBe(true);
        expect(TrackSelection.indexes([]) === TrackSelection.first).toBe(true);
        expect(TrackSelection.all.isSameAs(TrackSelection.first)).toBe(false);
        expect(TrackSelection.all.isSameAs(TrackSelection.all)).toBe(true);
        expect(TrackSelection.first.isSameAs(null)).toBe(false);
    });

    it('track-selections-resolve-against-the-score', () => {
        const score = ScoreLoader.loadAlphaTex('\\track "A" C4.4 | \\track "B" D4.4');
        expect(TrackSelection.first.resolve(score)).toEqual([0]);
        expect(TrackSelection.all.resolve(score)).toEqual([0, 1]);
        expect(TrackSelection.indexes([1, 5, -1, 0]).resolve(score)).toEqual([1, 0]);
        expect(TrackSelection.indexes([5]).resolve(score)).toEqual([0]);
        expect(TrackSelection.all.resolve(new Score()).length).toBe(0);
        expect(TrackSelection.first.resolve(new Score()).length).toBe(0);
    });

    it('track-selections-of-tracks-select-their-indexes', () => {
        const score = ScoreLoader.loadAlphaTex('\\track "A" C4.4 | \\track "B" D4.4 | \\track "C" E4.4');
        expect(TrackSelection.tracks([score.tracks[2], score.tracks[0]]).isSameAs(TrackSelection.indexes([2, 0]))).toBe(
            true
        );
        expect(TrackSelection.tracks(score.tracks).isSameAs(TrackSelection.indexes([0, 1, 2]))).toBe(true);
        expect(TrackSelection.tracks([]) === TrackSelection.first).toBe(true);
        expect(TrackSelection.indexes([0, 2]).toString()).toBe('0,2');
        expect(TrackSelection.all.toString()).toBe('all');
        expect(TrackSelection.first.toString()).toBe('first');
    });

    it('control-defaults', () => {
        const settings = ControlDefaults.createSettings();
        expect(settings.player.playerMode).toBe(PlayerMode.EnabledAutomatic);
        expect(settings.player.enableCursor).toBe(true);
        expect(settings.player.enableSeekToClick).toBe(true);
        expect(settings.player.enablePlaybackRangeSelection).toBe(true);
        expect(settings.player.resetPlaybackRangeOnClick).toBe(true);
        expect(ControlDefaults.createSettings() === settings).toBe(false);
    });
});

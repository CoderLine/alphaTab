import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import type { Score } from '@coderline/alphatab/model/Score';
import { ScoreRenderer } from '@coderline/alphatab/rendering/ScoreRenderer';
import type { BeatBounds } from '@coderline/alphatab/rendering/utils/BeatBounds';
import { Settings } from '@coderline/alphatab/Settings';
import { describe, expect, it } from 'vitest';
import { VisualTestHelper } from '../visualTests/VisualTestHelper';

// The note bounds cover the visible note on every staff kind, so a click on the note finds it.
describe('BoundsLookupNotes', () => {
    function createSettings(): Settings {
        const settings = new Settings();
        VisualTestHelper.prepareSettingsForTest(settings);
        settings.core.includeNoteBounds = true;
        return settings;
    }

    async function render(score: Score, settings: Settings): Promise<ScoreRenderer> {
        await VisualTestHelper.prepareAlphaSkia();
        const renderer = new ScoreRenderer(settings);
        renderer.width = 1300;
        renderer.renderScore(score, [0]);
        return renderer;
    }

    function beatBounds(score: Score, renderer: ScoreRenderer, staffId: string): BeatBounds[] {
        const lookup = renderer.boundsLookup!;
        const all: BeatBounds[] = [];
        for (const beat of score.tracks[0].staves[0].bars[0].voices[0].beats) {
            const onStaff = (lookup.findBeats(beat) ?? []).filter(b => b.barBounds.staffId === staffId);
            expect(onStaff.length).toBe(1);
            all.push(onStaff[0]);
        }
        return all;
    }

    it('finds single notes at the center of their bounds', async () => {
        const settings = createSettings();
        const score = ScoreLoader.loadAlphaTex(
            `
            \\track "Voice" \\staff {score slash numbered} \\tuning piano
            \\ts (4 4) \\ks G
            g3.4 a3.4 b3.4 c4.4
            `,
            settings
        );
        const renderer = await render(score, settings);
        const lookup = renderer.boundsLookup!;
        for (const staffId of ['score', 'slash', 'numbered']) {
            for (const beat of beatBounds(score, renderer, staffId)) {
                expect(beat.notes).not.toBeNull();
                expect(beat.notes!.length).toBe(1);
                const note = beat.notes![0];
                const head = note.noteHeadBounds;
                expect(head.w, staffId).toBeGreaterThan(0);
                expect(head.h, staffId).toBeGreaterThan(0);
                expect(lookup.getNoteAtPos(beat.beat, head.x + head.w / 2, head.y + head.h / 2), staffId).toBe(
                    note.note
                );
            }
        }
    });

    it('excludes the augmentation dots of single numbers', async () => {
        const settings = createSettings();
        const score = ScoreLoader.loadAlphaTex(
            `
            \\track "Voice" \\staff {numbered} \\tuning piano
            \\ts (4 4)
            c4.4 c4.4{d} c4.8
            `,
            settings
        );
        const renderer = await render(score, settings);
        const beats = beatBounds(score, renderer, 'numbered');
        const plain = beats[0].notes![0].noteHeadBounds;
        const dotted = beats[1].notes![0].noteHeadBounds;
        expect(dotted.w).toBeCloseTo(plain.w, 3);
        expect(dotted.h).toBeCloseTo(plain.h, 3);
    });
});

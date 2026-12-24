/**
 * Generates `static/files/iron-waltz-band.gp`, the score of the page "Synthesizer with a recording": bars 17 to 65
 * of `iron-waltz.gp` and two bars of rests, in which the last chord of the recording rings out.
 *
 *     npx tsx scripts/generate-iron-waltz-band.mts
 *
 * Run it in `website/` after `npm run build-web`.
 *
 * The recording for it is `static/files/iron-waltz-band.ogg`: rhythm guitar, bass and drums of the same bars at the
 * tempo of the score, without lead guitar and synth lead. Bar 17 starts at 0 ms.
 */
import fs from 'node:fs';
import path from 'node:path';
import * as alphaTab from '@coderline/alphatab';

const FILES = path.resolve(import.meta.dirname, '../static/files');
const FIRST_BAR = 16;
const FIRST_REST = 65;
const END = 67;

function createRest(): alphaTab.model.Beat {
    const rest = new alphaTab.model.Beat();
    rest.duration = alphaTab.model.Duration.Whole;
    return rest;
}

const settings = new alphaTab.Settings();
const song = new Uint8Array(fs.readFileSync(path.join(FILES, 'iron-waltz.gp')));
const score = alphaTab.importer.ScoreLoader.loadScoreFromBytes(song, settings);

// The credits of the notation stay, the ones of the original recording do not apply.
score.notices = score.notices.replace(/Audio generated with[\s\S]*?(?=Notation transcribed)/, '');

const { tempoAutomations } = score.masterBars[0];
score.masterBars[FIRST_REST - 1].section = null;
score.masterBars = score.masterBars.slice(FIRST_BAR, END);
score.masterBars[0].tempoAutomations = tempoAutomations;
for (const [index, masterBar] of score.masterBars.entries()) {
    masterBar.index = index;
}

for (const staff of score.tracks.flatMap(track => track.staves)) {
    for (const voice of staff.bars.slice(FIRST_REST, END).flatMap(bar => bar.voices.slice(0, 1))) {
        voice.beats = [];
        voice.addBeat(createRest());
    }
    staff.bars = staff.bars.slice(FIRST_BAR, END);
    for (const [index, bar] of staff.bars.entries()) {
        bar.index = index;
    }
}

fs.writeFileSync(path.join(FILES, 'iron-waltz-band.gp'), new alphaTab.exporter.Gp7Exporter().export(score, settings));

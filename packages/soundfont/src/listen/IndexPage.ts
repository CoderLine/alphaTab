import type { Normalization } from 'src/listen/Normalize';

/** One rendered song × bank, as listed in the index. */
export interface ListeningRender {
    song: string;
    bank: string;
    /** Path of the Ogg file relative to the index. */
    file: string;
    seconds: number;
    rawLufs: number;
    rawTruePeak: number;
    normalization: Normalization;
    /** Loudness and true peak measured on the encoded Ogg file. */
    lufs: number;
    truePeak: number;
    nanSamples: number;
}

function escapeHtml(s: string): string {
    return s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
}

function db(v: number): string {
    return Number.isFinite(v) ? v.toFixed(1) : String(v);
}

/** Pauses the other players of a row on play and continues at the row's last position, for A/B switching. */
const Script = `document.querySelectorAll('tr[data-song]').forEach(row => {
  const players = [...row.querySelectorAll('audio')];
  let position = 0;
  players.forEach(a => {
    a.addEventListener('play', () => {
      players.forEach(o => { if (o !== a && !o.paused) { position = o.currentTime; o.pause(); } });
      if (Math.abs(a.currentTime - position) > 0.25) a.currentTime = position;
    });
    a.addEventListener('timeupdate', () => { if (!a.paused) position = a.currentTime; });
    a.addEventListener('seeked', () => { position = a.currentTime; });
  });
});`;

/** One bank column of the index. */
export interface IndexColumn {
    label: string;
    /** File names of a bank stack, the winning bank first; omitted for a single bank. */
    layers?: Array<string>;
}

/** A recording of a song shown beside its renders, copied unchanged. */
export interface OriginalRecording {
    song: string;
    /** Path relative to the index. */
    file: string;
    lufs: number;
    truePeak: number;
}

/**
 * A static page with one row per song and one `<audio>` player per bank, in the order of `songs` and
 * `banks`, each with its loudness and normalization, plus an `original` column when any song has an
 * original recording; it needs no server.
 */
export function indexHtml(
    title: string,
    songs: Array<string>,
    banks: Array<IndexColumn>,
    renders: Array<ListeningRender>,
    originals: Array<OriginalRecording> = []
): string {
    const byKey = new Map(renders.map(r => [`${r.song}\u0000${r.bank}`, r]));
    const original = new Map(originals.map(o => [o.song, o]));
    const head =
        banks
            .map(b => {
                const stack =
                    b.layers === undefined
                        ? ''
                        : `<div class="meta">${b.layers.map(escapeHtml).join(' over ')}: programs a bank lacks play from the one below</div>`;
                return `<th>${escapeHtml(b.label)}${stack}</th>`;
            })
            .join('') + (originals.length > 0 ? '<th>original recording</th>' : '');
    const originalCell = (song: string): string => {
        if (originals.length === 0) {
            return '';
        }
        const o = original.get(song);
        return o === undefined
            ? '<td class="missing">none</td>'
            : `<td><audio controls preload="none" src="${escapeHtml(o.file)}"></audio><div class="meta">${db(o.lufs)} LUFS, ${db(o.truePeak)} dBTP, unchanged (not normalized)</div></td>`;
    };
    const rows = songs.map(song => {
        const cells = banks.map(({ label }) => {
            const r = byKey.get(`${song}\u0000${label}`);
            if (r === undefined) {
                return '<td class="missing">not rendered</td>';
            }
            if (r.normalization.boundBy === 'silent') {
                return '<td class="missing">silent: no preset of this bank plays this song</td>';
            }
            const bound = r.normalization.boundBy === 'truePeak' ? ' <span class="bound">true-peak bound</span>' : '';
            const nan = r.nanSamples > 0 ? ` <span class="bound">NaN x${r.nanSamples}</span>` : '';
            return `<td><audio controls preload="none" src="${escapeHtml(r.file)}"></audio><div class="meta">${db(r.lufs)} LUFS, ${db(r.truePeak)} dBTP, gain ${r.normalization.gainDb > 0 ? '+' : ''}${r.normalization.gainDb.toFixed(1)} dB (raw ${db(r.rawLufs)} LUFS)${bound}${nan}</div></td>`;
        });
        return `<tr data-song="${escapeHtml(song)}"><th>${escapeHtml(song)}</th>${cells.join('')}${originalCell(song)}</tr>`;
    });
    return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
:root { color-scheme: light dark; --fg: #1b1b1f; --bg: #fafafa; --muted: #5f6368; --line: #d0d4da; --warn: #a14b00; }
@media (prefers-color-scheme: dark) { :root { --fg: #e6e6e9; --bg: #17181b; --muted: #a0a4ab; --line: #34373d; --warn: #f0a35e; } }
body { font: 14px/1.4 system-ui, sans-serif; color: var(--fg); background: var(--bg); margin: 16px; }
.wrap { overflow-x: auto; }
table { border-collapse: collapse; }
th, td { border: 1px solid var(--line); padding: 6px 8px; vertical-align: top; text-align: left; }
audio { width: 220px; display: block; }
.meta { color: var(--muted); font-size: 12px; margin-top: 4px; max-width: 220px; }
.bound { color: var(--warn); }
.missing { color: var(--muted); }
</style>
</head>
<body>
<h1>${escapeHtml(title)}</h1>
<p>Every render is normalized to −16 LUFS by one gain; where that would push the true peak above −1 dBTP the gain stops there (marked true-peak bound). Original recordings are played as they are. Starting a player pauses the others in its row and continues at the same position.</p>
<div class="wrap"><table>
<thead><tr><th>song</th>${head}</tr></thead>
<tbody>
${rows.join('\n')}
</tbody>
</table></div>
<script>
${Script}
</script>
</body>
</html>
`;
}

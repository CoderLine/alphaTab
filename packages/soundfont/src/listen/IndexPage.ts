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

/** One bank of the index. */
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

/** What the page offers for one song and bank: a playable file, or in `note` why there is none. */
export interface PageSource {
    label: string;
    file: string | null;
    note: string;
    /** Loudness line shown on the bank button. */
    short: string;
    meta: string;
    original: boolean;
}

/** One song of the page with its sources in button order; `seconds` is the length of its renders. */
export interface PageSong {
    name: string;
    seconds: number;
    sources: Array<PageSource>;
}

export const OriginalLabel: string = 'original recording';

function escapeHtml(s: string): string {
    return s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
}

/** JSON that can sit inside a `<script>` element: no `<` can open a closing tag or a comment. */
function scriptJson(value: unknown): string {
    return JSON.stringify(value).replace(
        /[<\u2028\u2029]/g,
        c => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`
    );
}

function db(v: number): string {
    return Number.isFinite(v) ? v.toFixed(1) : String(v);
}

function signed(v: number): string {
    return `${v > 0 ? '+' : ''}${v.toFixed(1)}`;
}

function renderSource(bank: IndexColumn, r: ListeningRender | undefined): PageSource {
    const stack = bank.layers === undefined ? '' : `stack ${bank.layers.join(' over ')}`;
    const base = { label: bank.label, original: false, short: '' };
    if (r === undefined) {
        return { ...base, file: null, note: 'not rendered', meta: stack };
    }
    if (r.normalization.boundBy === 'silent') {
        return { ...base, file: null, note: 'silent: no preset of this bank plays this song', meta: stack };
    }
    const parts = [
        `${db(r.lufs)} LUFS`,
        `${db(r.truePeak)} dBTP`,
        `gain ${signed(r.normalization.gainDb)} dB (raw ${db(r.rawLufs)} LUFS)`
    ];
    if (r.normalization.boundBy === 'truePeak') {
        parts.push('true-peak bounded (quieter than the target)');
    }
    if (r.nanSamples > 0) {
        parts.push(`NaN ×${r.nanSamples}`);
    }
    if (stack) {
        parts.push(stack);
    }
    const short = `${db(r.lufs)} LUFS${r.normalization.boundBy === 'truePeak' ? ' · true-peak bounded' : ''}`;
    return { ...base, file: r.file, note: '', short, meta: parts.join(' · ') };
}

/** The songs as the page lists them: per song one source per bank, then its original recording if any. */
export function pageSongs(
    songs: Array<string>,
    banks: Array<IndexColumn>,
    renders: Array<ListeningRender>,
    originals: Array<OriginalRecording> = []
): Array<PageSong> {
    const byKey = new Map(renders.map(r => [`${r.song}\u0000${r.bank}`, r]));
    const original = new Map(originals.map(o => [o.song, o]));
    return songs.map(name => {
        const sources = banks.map(b => renderSource(b, byKey.get(`${name}\u0000${b.label}`)));
        const o = original.get(name);
        if (o !== undefined) {
            sources.push({
                label: OriginalLabel,
                file: o.file,
                note: '',
                short: `${db(o.lufs)} LUFS · own timeline`,
                meta: `${db(o.lufs)} LUFS · ${db(o.truePeak)} dBTP · unchanged, not normalized · own timeline`,
                original: true
            });
        }
        const seconds = Math.max(0, ...renders.filter(r => r.song === name).map(r => r.seconds));
        return { name, seconds, sources };
    });
}

function fallbackList(song: PageSong, index: number): string {
    const rows = song.sources.map(s => {
        const player =
            s.file === null
                ? `<p class="missing">${escapeHtml(s.note)}</p>`
                : `<audio controls preload="none" src="${escapeHtml(s.file)}"></audio>`;
        return `<li><div class="row-head"><span class="row-label">${escapeHtml(s.label)}</span><span class="meta">${escapeHtml(s.meta)}</span></div>${player}</li>`;
    });
    return `<section class="fallback" data-song-index="${index}"><h3>${escapeHtml(song.name)}</h3><ol class="players">${rows.join('')}</ol></section>`;
}

/**
 * The synced transport over `#ab-data`: every source of the selected song is preloaded and plays on
 * one clock, all but the selected bank muted, so switching is instant and keeps the position.
 */
const Script = `(function () {
  var data = JSON.parse(document.getElementById('ab-data').textContent);
  var songSelect = document.getElementById('song');
  var playButton = document.getElementById('play');
  var seek = document.getElementById('seek');
  var timeLabel = document.getElementById('time');
  var volume = document.getElementById('volume');
  var volumeLabel = document.getElementById('volume-label');
  var bankRow = document.getElementById('banks');
  var activeMeta = document.getElementById('active-meta');
  var stash = {};
  try { stash = JSON.parse(localStorage.getItem('ab-page') || '{}') || {}; } catch (e) { stash = {}; }
  function save() { try { localStorage.setItem('ab-page', JSON.stringify(stash)); } catch (e) {} }

  var song = null;
  var players = [];
  var active = -1;
  var playing = false;
  var seeking = false;

  function fmt(t) {
    if (!isFinite(t) || t < 0) t = 0;
    var m = Math.floor(t / 60);
    var s = t - m * 60;
    return m + ':' + (s < 10 ? '0' : '') + s.toFixed(1);
  }
  function gain() { return Math.pow(Number(volume.value) / 100, 2); }
  var extent = 0.01;
  function endOf(a, t) { return isFinite(a.duration) ? a.duration : t; }
  function lead() {
    var a = players[active];
    if (a && !(playing && a.ended)) return a;
    var running = players.filter(function (p) { return p && !p.paused && !p.ended; });
    return running.length > 0 ? running[0] : a;
  }
  function clock() { var a = active >= 0 ? lead() : null; return a ? a.currentTime : Number(seek.value); }
  function duration() { return extent; }

  function showTime(t) {
    if (!seeking) seek.value = String(Math.min(t, duration()));
    timeLabel.textContent = fmt(t) + ' / ' + fmt(duration());
  }

  function setTime(t) {
    t = Math.max(0, Math.min(t, duration()));
    players.forEach(function (a) {
      if (!a) return;
      a.currentTime = Math.min(t, endOf(a, t));
      if (playing && a.paused && t < endOf(a, t)) a.play().catch(function () {});
    });
    showTime(t);
  }

  function applyVolume() {
    players.forEach(function (a, i) {
      if (!a) return;
      a.volume = gain();
      a.muted = i !== active;
    });
    var v = Number(volume.value);
    volumeLabel.textContent = v === 0 ? 'muted' : (40 * Math.log10(v / 100)).toFixed(0) + ' dB';
  }

  function select(i) {
    if (!song || !players[i]) return;
    var t = clock();
    var a = players[i];
    active = i;
    var target = Math.min(t, endOf(a, t));
    if (Math.abs(a.currentTime - target) > 0.05) a.currentTime = target;
    if (playing && a.paused && target < endOf(a, t)) a.play().catch(function () {});
    applyVolume();
    Array.prototype.forEach.call(bankRow.children, function (b, j) {
      b.setAttribute('aria-pressed', j === i ? 'true' : 'false');
    });
    activeMeta.textContent = song.sources[i].meta;
    stash.bank = song.sources[i].label;
    save();
  }

  function play() {
    if (!song || active < 0) return;
    playing = true;
    var t = clock();
    players.forEach(function (a) {
      if (a && t < endOf(a, t)) a.play().catch(function () {});
    });
    playButton.textContent = 'Pause';
    playButton.setAttribute('aria-label', 'Pause');
  }

  function pause() {
    playing = false;
    players.forEach(function (a) { if (a) a.pause(); });
    playButton.textContent = 'Play';
    playButton.setAttribute('aria-label', 'Play');
  }

  function tick() {
    if (playing && active >= 0) {
      var clockPlayer = lead();
      var t = clockPlayer.currentTime;
      players.forEach(function (a) {
        if (!a || a === clockPlayer || a.paused) return;
        if (t < endOf(a, t) && Math.abs(a.currentTime - t) > 0.12) a.currentTime = t;
      });
      showTime(t);
      if (players.every(function (a) { return !a || a.paused || a.ended; })) pause();
    }
    requestAnimationFrame(tick);
  }

  function load(index) {
    pause();
    players.forEach(function (a) { if (a) { a.removeAttribute('src'); a.load(); } });
    song = data.songs[index];
    extent = Math.max(song.seconds, 0.01);
    stash.song = song.name;
    save();
    seek.max = String(duration());
    bankRow.textContent = '';
    players = song.sources.map(function (s, i) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'bank';
      b.innerHTML = '<span class="bank-head">' + (i < 9 ? '<kbd>' + (i + 1) + '</kbd>' : '') + '<span class="bank-label"></span></span><span class="bank-note"></span>';
      b.querySelector('.bank-label').textContent = s.label;
      b.querySelector('.bank-note').textContent = s.file ? s.short : s.note;
      b.setAttribute('aria-pressed', 'false');
      b.title = s.meta;
      bankRow.appendChild(b);
      if (!s.file) { b.disabled = true; return null; }
      b.addEventListener('click', function () { select(i); });
      var a = new Audio();
      a.preload = 'auto';
      a.src = s.file;
      a.muted = true;
      a.addEventListener('loadedmetadata', function () {
        if (isFinite(a.duration) && a.duration > extent) {
          extent = a.duration;
          seek.max = String(extent);
          showTime(clock());
        }
      });
      return a;
    });
    document.querySelectorAll('.fallback').forEach(function (sec) {
      sec.hidden = Number(sec.getAttribute('data-song-index')) !== index;
    });
    active = -1;
    var wanted = song.sources.findIndex(function (s, i) { return players[i] && s.label === stash.bank; });
    var first = players.findIndex(function (a) { return a; });
    setTime(0);
    if (first >= 0) select(wanted >= 0 ? wanted : first);
    else activeMeta.textContent = 'No render of this song can be played.';
  }

  data.songs.forEach(function (s, i) {
    var o = document.createElement('option');
    o.value = String(i);
    o.textContent = s.name;
    songSelect.appendChild(o);
  });
  songSelect.addEventListener('change', function () { load(Number(songSelect.value)); });
  playButton.addEventListener('click', function () { if (playing) pause(); else play(); });
  seek.addEventListener('input', function () { seeking = true; timeLabel.textContent = fmt(Number(seek.value)) + ' / ' + fmt(duration()); });
  seek.addEventListener('change', function () { seeking = false; setTime(Number(seek.value)); });
  volume.addEventListener('input', function () { stash.volume = volume.value; save(); applyVolume(); });
  document.addEventListener('keydown', function (e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    var tag = e.target && e.target.tagName;
    if (tag === 'SELECT' || tag === 'AUDIO' || tag === 'TEXTAREA') return;
    if (e.key === ' ') {
      e.preventDefault();
      if (playing) pause(); else play();
    } else if (/^[1-9]$/.test(e.key)) {
      select(Number(e.key) - 1);
    } else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !(tag === 'INPUT' && e.target !== seek)) {
      e.preventDefault();
      setTime(clock() + (e.key === 'ArrowLeft' ? -5 : 5));
    }
  });
  document.querySelectorAll('.fallback audio').forEach(function (a) {
    a.addEventListener('play', function () {
      pause();
      document.querySelectorAll('.fallback audio').forEach(function (o) { if (o !== a) o.pause(); });
    });
  });

  if (stash.volume !== undefined) volume.value = stash.volume;
  var start = data.songs.findIndex(function (s) { return s.name === stash.song; });
  if (start < 0) start = 0;
  songSelect.value = String(start);
  applyVolume();
  if (data.songs.length > 0) load(start);
  requestAnimationFrame(tick);
})();`;

const Style = `:root { color-scheme: light dark; --fg: #1b1c20; --bg: #f7f7f8; --panel: #ffffff; --muted: #5d6169; --line: #d5d8de; --accent: #2457c5; --accent-fg: #ffffff; --warn: #9a4a00; }
@media (prefers-color-scheme: dark) { :root { --fg: #e7e8eb; --bg: #15161a; --panel: #1e2026; --muted: #a2a6ae; --line: #343841; --accent: #7aa2ff; --accent-fg: #0d1426; --warn: #f2a65e; } }
* { box-sizing: border-box; }
body { font: 16px/1.5 system-ui, sans-serif; color: var(--fg); background: var(--bg); margin: 0; padding: 24px 16px 48px; }
main { max-width: 1100px; margin: 0 auto; }
h1 { font-size: 1.5rem; margin: 0 0 4px; }
h2 { font-size: 1.1rem; margin: 40px 0 8px; }
h3 { font-size: 1rem; margin: 0 0 12px; }
.intro, .note { color: var(--muted); font-size: 0.9rem; margin: 4px 0 16px; max-width: 75ch; }
.panel { background: var(--panel); border: 1px solid var(--line); border-radius: 12px; padding: 20px; }
.picker { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; margin-bottom: 20px; }
.picker label { font-weight: 600; }
select { font: inherit; padding: 8px 12px; min-width: min(28rem, 100%); border-radius: 8px; border: 1px solid var(--line); background: var(--bg); color: var(--fg); }
.transport { display: grid; grid-template-columns: auto 1fr auto; align-items: center; gap: 16px; }
#play { font: inherit; font-size: 1.1rem; font-weight: 600; min-width: 112px; height: 56px; border-radius: 28px; border: 0; background: var(--accent); color: var(--accent-fg); cursor: pointer; }
#seek { width: 100%; height: 32px; accent-color: var(--accent); }
#time { font-variant-numeric: tabular-nums; min-width: 9.5em; text-align: right; }
.volume { display: flex; align-items: center; gap: 12px; margin-top: 12px; }
#volume { width: min(320px, 60%); accent-color: var(--accent); }
#volume-label { font-variant-numeric: tabular-nums; color: var(--muted); min-width: 5em; }
#banks { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 20px; }
.bank { font: inherit; display: flex; flex-direction: column; align-items: flex-start; gap: 4px; padding: 10px 16px; min-width: 170px; min-height: 64px; border-radius: 10px; border: 2px solid var(--line); background: var(--bg); color: var(--fg); cursor: pointer; text-align: left; }
.bank[aria-pressed="true"] { border-color: var(--accent); box-shadow: inset 0 0 0 1px var(--accent); }
.bank:disabled { cursor: not-allowed; opacity: 0.55; }
.bank-head { display: flex; align-items: center; gap: 8px; }
.bank-label { font-weight: 600; }
.bank-note { font-size: 0.8rem; color: var(--muted); }
kbd { font: 0.75rem ui-monospace, monospace; border: 1px solid var(--line); border-radius: 4px; padding: 0 5px; color: var(--muted); }
#active-meta { margin-top: 12px; font-size: 0.85rem; color: var(--muted); min-height: 1.5em; }
.players { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 20px; }
.row-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 12px; margin-bottom: 6px; }
.row-label { font-weight: 600; }
.meta { font-size: 0.8rem; color: var(--muted); }
.fallback audio { width: 100%; display: block; }
.fallback + .fallback { margin-top: 24px; }
.missing { color: var(--warn); font-size: 0.9rem; margin: 0; }
@media (max-width: 640px) { .transport { grid-template-columns: 1fr; } #time { text-align: left; } }`;

/**
 * A static page (no server, no network, works from `file://`) for A/B listening: a selector shows one
 * song at a time with one transport (play/pause, seek bar, volume) over all its renders, a button per
 * bank (keys 1-9; space plays, arrow keys seek 5 s) that switches without losing the position, and a
 * list of one native player per bank. Songs and banks keep the order of `songs` and `banks`; an
 * original recording follows the banks and keeps the absolute time when switched to.
 */
export function indexHtml(
    title: string,
    songs: Array<string>,
    banks: Array<IndexColumn>,
    renders: Array<ListeningRender>,
    originals: Array<OriginalRecording> = []
): string {
    const page = pageSongs(songs, banks, renders, originals);
    const kind = songs.length > 0 && songs.every(s => /^\d+$/.test(s)) ? 'Program' : 'Song';
    const fallbacks = page.map((s, i) => fallbackList(s, i)).join('\n');
    return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
${Style}
</style>
</head>
<body>
<main>
<h1>${escapeHtml(title)}</h1>
<p class="intro">Every render is normalized to −16 LUFS by one gain; where that would push the true peak above −1 dBTP the gain stops there (true-peak bounded). Original recordings are played as they are. All renders of a song share one timeline, so switching banks keeps the position. An original recording has its own timeline: switching to it keeps the absolute time, so the same moment of the music is usually elsewhere.</p>
<div class="panel">
<div class="picker"><label for="song">${kind}</label><select id="song"></select></div>
<div class="transport">
<button type="button" id="play" aria-label="Play">Play</button>
<input type="range" id="seek" min="0" max="1" step="0.01" value="0" aria-label="Position">
<span id="time">0:00.0 / 0:00.0</span>
</div>
<div class="volume"><label for="volume">Volume</label><input type="range" id="volume" min="0" max="100" step="1" value="80"><span id="volume-label"></span></div>
<div id="banks" role="group" aria-label="Bank"></div>
<div id="active-meta"></div>
<p class="note">Keys: 1–9 switch bank, space plays or pauses, ← and → seek 5 s.</p>
</div>
<h2>All players</h2>
<p class="note">One native player per bank for direct use; starting one pauses the others and the transport above.</p>
${fallbacks}
</main>
<script type="application/json" id="ab-data">${scriptJson({ songs: page })}</script>
<script>
${Script}
</script>
</body>
</html>
`;
}

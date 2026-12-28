import * as alphaTab from '@coderline/alphatab';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BackingTrackWaveform } from '../src/player/controls/waveform';
import { asApi, createFakeApi, type FakeApi } from './fake-api';

let currentApi: alphaTab.AlphaTabApi | null = null;

vi.mock('@coderline/alphatab-react', async importOriginal => {
    const actual = await importOriginal<typeof import('@coderline/alphatab-react')>();
    return { ...actual, useAlphaTabApi: () => currentApi };
});

/** A backing track of 10 s. */
vi.mock('../src/state/peaks', () => ({
    decodeAudioPeaks: () => Promise.resolve({ durationMs: 10000, sampleRate: 22050, peaks: [new Float32Array(1)] }),
    peaksForWidth: () => new Float32Array(1)
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

class FakeResizeObserver {
    public observe() {}
    public disconnect() {}
}

const width = 1000;
let root: Root | null = null;
let host: HTMLDivElement;

beforeEach(() => {
    vi.stubGlobal('ResizeObserver', FakeResizeObserver);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null);
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
        () => ({ left: 0, top: 0, width, height: 40, right: width, bottom: 40, x: 0, y: 0 }) as DOMRect
    );
    host = document.createElement('div');
});

afterEach(() => {
    act(() => root?.unmount());
    root = null;
    currentApi = null;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

/**
 * Four bars at 120 BPM (3840 ticks, 2000 ms each); the backing track starts bar 0 at 1000 ms and
 * plays bar 1 at half tempo.
 */
function createBackingTrackApi(): { api: FakeApi; tickCache: alphaTab.midi.MidiTickLookup } {
    const score = alphaTab.importer.ScoreLoader.loadAlphaTex(
        '\\tempo 120 . C4.4*4 | C4.4*4 | C4.4*4 | C4.4*4 . \\sync 0 0 1000 \\sync 1 0 3000 \\sync 2 0 7000'
    );
    const backingTrack = new alphaTab.model.BackingTrack();
    backingTrack.rawAudioFile = new Uint8Array(4);
    score.backingTrack = backingTrack;
    const generator = new alphaTab.midi.MidiFileGenerator(
        score,
        null,
        new alphaTab.midi.AlphaSynthMidiFileHandler(new alphaTab.midi.MidiFile())
    );
    generator.generate();

    const api = createFakeApi();
    api.score = score;
    api.actualPlayerMode = alphaTab.PlayerMode.EnabledBackingTrack;
    (api as { tickCache: unknown }).tickCache = generator.tickLookup;
    return { api, tickCache: generator.tickLookup };
}

async function mount(api: FakeApi): Promise<HTMLDivElement> {
    currentApi = asApi(api);
    root = createRoot(host);
    await act(async () => {
        root!.render(<BackingTrackWaveform />);
    });
    return host.firstElementChild as HTMLDivElement;
}

describe('BackingTrackWaveform', () => {
    it('shows the backing track time of the played tick', async () => {
        const { api, tickCache } = createBackingTrackApi();
        const waveform = await mount(api);
        const cursor = waveform.lastElementChild as HTMLDivElement;

        // bar 1.5 at half tempo: backing track 3000 + 0.5 * 4000, while the song time is 3000 ms
        act(() => api.playerPositionChanged.trigger({ currentTick: 5760, currentTime: 3000, endTime: 8000 }));
        expect(tickCache.tickToTime(5760, true)).toBeCloseTo(5000, 9);
        expect(cursor.style.left).toBe('50%');
    });

    it('seeks to the tick at the backing track time of a click', async () => {
        const { api, tickCache } = createBackingTrackApi();
        const waveform = await mount(api);

        act(() => waveform.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 500 })));
        expect(api.tickPosition).toBe(tickCache.timeToTick(5000, true));
        expect(api.tickPosition).toBe(5760);
    });
});

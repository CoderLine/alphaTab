import type * as alphaTab from '@coderline/alphatab';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Scrubber } from '../src/player/controls/scrubber';
import { initialPlayerStoreState, type PlayerStoreState } from '../src/state/store';
import { scoreFromTex, tickCacheFor } from './fake-api';

const seekToTick = vi.fn<(tick: number) => void>();
let state: PlayerStoreState;

vi.mock('../src/player/PlayerProvider', () => ({
    usePlayerState: () => state,
    usePlayerControls: () => ({ seekToTick })
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** Ticks of a 4/4 bar, 2 s at the 120 bpm of the songs here. */
const BAR = 3840;
/** Four bars, 1 to 3 repeated: 14 s played as 1 2 3 1 2 3 4. */
const REPEAT = '\\tempo 120 \\ro C4.1 | C4.1 | \\rc 2 C4.1 | C4.1';
/** The scrubber is 1400 px wide: 100 px per second of the song with the repeat. */
const WIDTH = 1400;

let root: Root;
let host: HTMLDivElement;

beforeEach(() => {
    seekToTick.mockClear();
    HTMLElement.prototype.setPointerCapture = () => {};
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
        () => ({ left: 0, top: 0, width: WIDTH, height: 30, right: WIDTH, bottom: 30, x: 0, y: 0 }) as DOMRect
    );
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
});

afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.restoreAllMocks();
});

function show(next: Partial<PlayerStoreState>): HTMLElement {
    state = { ...state, ...next };
    act(() => root.render(<Scrubber />));
    return host.querySelector<HTMLElement>('[role=slider]')!;
}

function open(tex: string, next: Partial<PlayerStoreState> = {}): HTMLElement {
    const tickCache: alphaTab.midi.MidiTickLookup = tickCacheFor(scoreFromTex(tex));
    const bars = tickCache.masterBars;
    state = initialPlayerStoreState;
    return show({ tickCache, endTime: bars[bars.length - 1].endTime, ...next });
}

function pointer(type: string, clientX: number, clientY = 15, pointerType = 'mouse'): void {
    const target = host.querySelector('[role=slider]')!;
    act(() => {
        target.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX, clientY, pointerType, pointerId: 1 }));
    });
}

function press(key: string, modifiers: KeyboardEventInit = {}): void {
    const target = host.querySelector('[role=slider]')!;
    act(() => {
        target.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key, ...modifiers }));
    });
}

const position = () => host.querySelector<HTMLElement>('[role=slider]')!.style.getPropertyValue('--position');
const isGliding = () => /gliding/.test(host.querySelector('[role=slider]')!.className);
const tooltip = () => host.querySelector('[class*=tooltip]')?.textContent;

describe('Scrubber', () => {
    it('stands at the share of the playing time', () => {
        open(REPEAT, { currentTime: 7000 });
        expect(position()).toBe('50%');
        // half speed doubles both times
        show({ currentTime: 14000, endTime: 28000 });
        expect(position()).toBe('50%');
    });

    it('glides over the small steps of the playback only', () => {
        open(REPEAT, { currentTime: 1000, isPlaying: true });
        expect(isGliding()).toBe(false);
        show({ currentTime: 1060 });
        expect(isGliding()).toBe(true);
        show({ currentTime: 9000 });
        expect(isGliding()).toBe(false);
        show({ currentTime: 8990 });
        expect(isGliding()).toBe(false);
    });

    it('names and seeks the place in the repeat', () => {
        open(REPEAT);
        pointer('pointermove', 700);
        expect(tooltip()).toBe('00:07 · Bar 1');
        expect(seekToTick).not.toHaveBeenCalled();
        pointer('pointerdown', 700);
        pointer('pointerup', 700);
        expect(seekToTick.mock.calls).toEqual([[3.5 * BAR]]);
        pointer('pointermove', 850);
        expect(tooltip()).toBe('00:08 · Bar 2');
        pointer('pointerout', 850);
        expect(tooltip()).toBeUndefined();
    });

    it('shows the time at the playback speed', () => {
        open(REPEAT, { endTime: 28000 });
        pointer('pointerdown', 700);
        expect(tooltip()).toBe('00:14 · Bar 1');
        expect(seekToTick).toHaveBeenLastCalledWith(3.5 * BAR);
    });

    it('names a bar without a number by its time only', () => {
        open('\\tempo 120 \\ac C4.4 | C4.1 | C4.1');
        pointer('pointermove', 10);
        expect(tooltip()).toBe('00:00');
        pointer('pointermove', 1390);
        expect(tooltip()).toBe('00:04 · Bar 2');
    });

    it('stays inside the loop range', () => {
        open(REPEAT, { loopRangeBars: { bars: '2–3', startTick: BAR, endTick: 3 * BAR - 50 } });
        pointer('pointerdown', 50);
        expect(tooltip()).toBe('00:02 · Bar 2');
        expect(seekToTick).toHaveBeenLastCalledWith(BAR);
        pointer('pointermove', 1300);
        expect(tooltip()).toBe('00:05 · Bar 3');
        expect(seekToTick).toHaveBeenLastCalledWith(3 * BAR - 50);

        show({ loopRangeBars: { bars: '2', startTick: BAR, endTick: 2 * BAR } });
        pointer('pointermove', 1300);
        expect(tooltip()).toBe('00:04 · Bar 2');
        expect(seekToTick).toHaveBeenLastCalledWith(2 * BAR);
    });

    it('ends a drag when the browser cancels the pointer', () => {
        open(REPEAT);
        const isDragging = () => /dragging/.test(host.querySelector('[role=slider]')!.className);
        pointer('pointerdown', 700, 15, 'touch');
        pointer('pointermove', 800, 20, 'touch');
        expect(isDragging()).toBe(true);
        pointer('pointercancel', 800, 20, 'touch');
        pointer('pointerout', 800, 20, 'touch');
        expect(isDragging()).toBe(false);
        expect(tooltip()).toBeUndefined();
        pointer('pointermove', 900, 20, 'touch');
        pointer('pointerup', 900, 20, 'touch');
        expect(seekToTick.mock.calls).toEqual([[4 * BAR]]);
    });

    it('seeks with a finger on a tap or a sideways move, not on a vertical swipe', () => {
        open(REPEAT);
        pointer('pointerdown', 700, 15, 'touch');
        pointer('pointermove', 702, 40, 'touch');
        pointer('pointercancel', 702, 40, 'touch');
        pointer('pointerdown', 700, 15, 'touch');
        pointer('pointermove', 702, 40, 'touch');
        pointer('pointerup', 702, 90, 'touch');
        expect(seekToTick).not.toHaveBeenCalled();

        pointer('pointerdown', 700, 15, 'touch');
        expect(seekToTick).not.toHaveBeenCalled();
        pointer('pointerup', 700, 15, 'touch');
        expect(seekToTick.mock.calls).toEqual([[3.5 * BAR]]);

        pointer('pointerdown', 700, 15, 'touch');
        pointer('pointermove', 800, 20, 'touch');
        expect(seekToTick).toHaveBeenLastCalledWith(4 * BAR);
        expect(tooltip()).toBe('00:08 · Bar 2');
        pointer('pointerup', 800, 20, 'touch');
        expect(seekToTick).toHaveBeenCalledTimes(2);
    });

    it('moves by 5 s with the arrow keys, and by a tenth of a short song', () => {
        const long = `\\tempo 120 ${Array.from({ length: 50 }, () => 'C4.1').join(' | ')}`;
        open(long, { currentTime: 50000 });
        const steps: [string, number][] = [
            ['ArrowRight', 55000],
            ['ArrowLeft', 45000],
            ['PageUp', 70000],
            ['PageDown', 30000],
            ['Home', 0],
            ['End', 95000]
        ];
        for (const [key, time] of steps) {
            press(key);
            expect(seekToTick, key).toHaveBeenLastCalledWith((time / 2000) * BAR);
        }

        open(REPEAT, { currentTime: 7000 });
        press('ArrowRight');
        expect(seekToTick).toHaveBeenLastCalledWith(4.2 * BAR);
        show({ currentTime: 13500 });
        press('ArrowRight');
        expect(seekToTick).toHaveBeenLastCalledWith(6.75 * BAR);
    });

    it('leaves keys with a modifier to the browser', () => {
        open(REPEAT, { currentTime: 7000 });
        press('ArrowLeft', { altKey: true });
        press('ArrowLeft', { metaKey: true });
        press('Home', { ctrlKey: true });
        expect(seekToTick).not.toHaveBeenCalled();
    });

    it('announces only seeks while the song plays with the slider focused', () => {
        const slider = open(REPEAT, { currentTime: 1000 });
        expect(slider.getAttribute('aria-valuetext')).toBe('00:01 of 00:14');
        slider.focus();
        show({ isPlaying: true });
        show({ currentTime: 4000 });
        expect(slider.getAttribute('aria-valuetext')).toBe('00:01 of 00:14');
        press('Home');
        show({ currentTime: 60 });
        expect(slider.getAttribute('aria-valuetext')).toBe('00:00 of 00:14');
        show({ currentTime: 3000, isPlaying: false });
        expect(slider.getAttribute('aria-valuetext')).toBe('00:03 of 00:14');
    });

    it('is inactive without a song to play', () => {
        const slider = open(REPEAT, { tickCache: null });
        pointer('pointermove', 700);
        pointer('pointerdown', 700);
        expect(seekToTick).not.toHaveBeenCalled();
        expect(tooltip()).toBeUndefined();
        expect(host.querySelector('[class*=knob]')).toBeNull();
        expect(slider.getAttribute('aria-disabled')).toBe('true');
    });
});

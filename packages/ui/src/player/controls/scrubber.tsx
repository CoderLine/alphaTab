import clsx from 'clsx';
import React from 'react';
import { formatTime } from '../../state/format';
import { usePlayerControls, usePlayerState } from '../PlayerProvider';
import styles from './scrubber.module.scss';

/** The longest step between two position reports of running playback, in milliseconds. */
const MAX_REPORT_STEP_MS = 250;
/** Finger movement in CSS pixels that decides between seeking and scrolling. */
const TOUCH_SLOP = 4;
const KEY_STEP_MS = 5000;

/**
 * The timeline of the song as played, repeats included: played part, loop range and a knob. A click
 * or a drag seeks, a tooltip names the time and bar below the pointer. As slider, the arrow keys
 * move by 5 seconds or a tenth of a short song, Page Up and Page Down by four of these steps.
 * Must be rendered inside `<PlayerProvider>`.
 */
export const Scrubber: React.FC = () => {
    const { tickCache, currentTime, endTime, loopRangeBars, isPlaying } = usePlayerState();
    const controls = usePlayerControls();
    const rootRef = React.useRef<HTMLDivElement>(null);
    const touchStart = React.useRef<{ x: number; y: number } | null>(null);
    const [dragging, setDragging] = React.useState(false);
    /** Fraction of the song below the pointer. */
    const [pointer, setPointer] = React.useState<number | null>(null);

    const bars = tickCache?.masterBars ?? [];
    // At the notated tempo, while the reported times include the playback speed.
    const duration = bars.length > 0 ? bars[bars.length - 1].endTime : 0;
    const active = duration > 0 && endTime > 0;
    const fractionOf = (tick: number) => (tickCache && active ? tickCache.tickToTime(tick) / duration : 0);
    const percent = (fraction: number) => `${Math.min(Math.max(fraction, 0), 1) * 100}%`;

    /** Where the player goes for a fraction of the song: it stays inside the loop range. */
    const placeAt = (fraction: number) => {
        let tick = tickCache!.timeToTick(fraction * duration);
        if (loopRangeBars) {
            tick = Math.min(Math.max(tick, loopRangeBars.startTick), loopRangeBars.endTick);
        }
        // The end of the range still belongs to its last bar.
        const isRangeEnd = tick === loopRangeBars?.endTick;
        const playedBar = bars.find((b) => tick < b.end || (isRangeEnd && tick === b.end)) ?? bars[bars.length - 1];
        const bar = playedBar.masterBar.barNumberText;
        const time = fractionOf(tick) * endTime;
        return { tick, time, label: bar ? `${formatTime(time)} · Bar ${bar}` : formatTime(time) };
    };

    const lastTime = React.useRef(0);
    const spokenTime = React.useRef(0);
    const step = currentTime - lastTime.current;
    // Every announced change would interrupt the music, so a focused slider reports only seeks.
    const isSilent = isPlaying && document.activeElement === rootRef.current;
    React.useLayoutEffect(() => {
        lastTime.current = currentTime;
        if (!isSilent) { spokenTime.current = currentTime; }
    });
    const valueTime = isSilent ? spokenTime.current : currentTime;

    const seek = (fraction: number) => {
        const { tick, time } = placeAt(fraction);
        spokenTime.current = time;
        controls?.seekToTick(tick);
    };

    const fractionAt = (e: React.PointerEvent) => {
        const { left, width } = rootRef.current!.getBoundingClientRect();
        return Math.min(Math.max((e.clientX - left) / width, 0), 1);
    };
    const drag = (e: React.PointerEvent) => {
        setDragging(true);
        setPointer(fractionAt(e));
        seek(fractionAt(e));
    };
    const release = () => {
        touchStart.current = null;
        setDragging(false);
    };

    const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
        if (e.button !== 0) { return; }
        e.currentTarget.setPointerCapture(e.pointerId);
        if (e.pointerType === 'touch') {
            touchStart.current = { x: e.clientX, y: e.clientY };
        } else {
            drag(e);
        }
    };
    const onPointerMove = (e: React.PointerEvent) => {
        if (dragging) {
            drag(e);
        } else if (touchStart.current) {
            const x = Math.abs(e.clientX - touchStart.current.x);
            const y = Math.abs(e.clientY - touchStart.current.y);
            if (Math.max(x, y) < TOUCH_SLOP) { return; }
            if (x > y) { drag(e); }
            else { touchStart.current = null; }
        } else if (e.pointerType !== 'touch') {
            setPointer(fractionAt(e));
        }
    };
    const onPointerUp = (e: React.PointerEvent) => {
        if (touchStart.current && !dragging) { seek(fractionAt(e)); }
        release();
    };

    const onKeyDown = (e: React.KeyboardEvent) => {
        if (e.altKey || e.ctrlKey || e.metaKey) { return; }
        const keyStep = Math.min(KEY_STEP_MS, endTime / 10);
        const last = endTime - keyStep;
        const forward = (time: number) => Math.max(currentTime, Math.min(currentTime + time, last));
        const target =
            e.key === 'ArrowRight' || e.key === 'ArrowUp' ? forward(keyStep) :
            e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? currentTime - keyStep :
            e.key === 'PageUp' ? forward(4 * keyStep) :
            e.key === 'PageDown' ? currentTime - 4 * keyStep :
            e.key === 'Home' ? 0 :
            e.key === 'End' ? last :
            null;
        if (target === null) { return; }
        e.preventDefault();
        seek(Math.max(target, 0) / endTime);
    };

    return (
        <div
            ref={rootRef}
            className={clsx(
                styles.scrubber,
                dragging && styles.dragging,
                !dragging && step >= 0 && step <= MAX_REPORT_STEP_MS && styles.gliding,
            )}
            style={{ '--position': percent(active ? currentTime / endTime : 0) } as React.CSSProperties}
            role="slider"
            aria-label="Playback position"
            aria-valuemin={0}
            aria-valuemax={Math.round(endTime / 1000)}
            aria-valuenow={Math.round(valueTime / 1000)}
            aria-valuetext={`${formatTime(valueTime)} of ${formatTime(endTime)}`}
            aria-disabled={!active}
            tabIndex={active ? 0 : -1}
            {...(active && {
                onKeyDown,
                onPointerDown,
                onPointerMove,
                onPointerUp,
                onPointerCancel: release,
                onPointerLeave: () => setPointer(null),
            })}
        >
            {active && loopRangeBars && (
                <div
                    className={styles.loop}
                    style={{
                        '--loop-start': percent(fractionOf(loopRangeBars.startTick)),
                        '--loop-end': percent(fractionOf(loopRangeBars.endTick)),
                    } as React.CSSProperties}
                />
            )}
            <div className={styles.rail} />
            {active && <div className={styles.played} />}
            {active && <div className={styles.knob} />}
            {active && pointer !== null && (
                <div className={styles.tooltip} style={{ '--pointer': percent(pointer) } as React.CSSProperties}>
                    {placeAt(pointer).label}
                </div>
            )}
        </div>
    );
};

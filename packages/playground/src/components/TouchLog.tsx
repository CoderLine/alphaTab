import type { AlphaTabApi } from '@coderline/alphatab';
import { useAlphaTabApi } from '@coderline/alphatab-react';
import { useEffect, useState } from 'react';

const MAX_LINES = 14;

/** Subscribes to the events a touch can cause; the browser events show whether the browser took the touch over. */
function subscribe(api: AlphaTabApi, log: (line: string) => void): () => void {
    const beats = [
        api.beatMouseDown.on(b => log(`beat down ${b.voice.bar.index + 1}/${b.index + 1}`)),
        api.beatMouseMove.on(b => log(`beat move ${b.voice.bar.index + 1}/${b.index + 1}`)),
        api.beatMouseUp.on(b => log(b ? `beat up ${b.voice.bar.index + 1}/${b.index + 1}` : 'beat up outside')),
        api.playbackRangeChanged.on(e =>
            log(e.playbackRange ? `range ${e.playbackRange.startTick}-${e.playbackRange.endTick}` : 'range none')
        )
    ];
    const types = ['pointerdown', 'pointerup', 'pointercancel', 'contextmenu', 'mousedown', 'selectstart'];
    const onEvent = (e: Event) => log(`· ${e.type} ${(e as PointerEvent).pointerType ?? ''}`);
    for (const type of types) {
        document.addEventListener(type, onEvent, true);
    }
    return () => {
        for (const off of beats) {
            off();
        }
        for (const type of types) {
            document.removeEventListener(type, onEvent, true);
        }
    };
}

/** Sets the hold time of the touch selection and lists the beat, range and browser events, newest first. */
export function TouchLog() {
    const api = useAlphaTabApi();
    const [holdTime, setHoldTime] = useState('');
    const [lines, setLines] = useState<{ id: number; text: string }[]>([]);

    useEffect(() => {
        if (!api) {
            return;
        }
        let id = 0;
        return subscribe(api, line => {
            id++;
            const entry = { id, text: `${(performance.now() / 1000).toFixed(2)} ${line}` };
            setLines(l => [entry, ...l].slice(0, MAX_LINES));
        });
    }, [api]);

    useEffect(() => {
        if (api) {
            api.settings.player.touchHoldTimeInMilliseconds = holdTime === '' ? null : Number(holdTime);
        }
    }, [api, holdTime]);

    return (
        <div
            style={{
                position: 'fixed',
                right: 8,
                top: 56,
                zIndex: 10000,
                width: 190,
                padding: 6,
                font: '11px monospace',
                color: '#000',
                background: '#ffffffd0',
                border: '1px solid #888',
                pointerEvents: 'none'
            }}>
            <label style={{ pointerEvents: 'auto' }}>
                hold ms{' '}
                <input
                    type="number"
                    min={0}
                    step={50}
                    placeholder="default"
                    value={holdTime}
                    onChange={e => setHoldTime(e.target.value)}
                    style={{ width: 80, fontSize: 16 }}
                />
            </label>
            {lines.map(l => (
                <div key={l.id}>{l.text}</div>
            ))}
        </div>
    );
}

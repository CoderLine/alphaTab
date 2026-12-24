'use client';

import type React from 'react';
import { useMemo, useState } from 'react';
import { AlphaTabHost, AlphaTabProvider, useAlphaTabEventValue } from '@coderline/alphatab-react';
import { useSiteAlphaTabSettings } from '@site/src/alphatab-settings';
import styles from './styles.module.scss';

const BARS_PER_PAGE = 8;

interface PagerProps {
    startBar: number;
    onStartBarChange: (startBar: number) => void;
}

const Pager: React.FC<PagerProps> = ({ startBar, onStartBarChange }) => {
    const total = useAlphaTabEventValue('scoreLoaded', s => s.masterBars.length, a => a.score?.masterBars.length ?? 0) ?? 0;
    const endBar = Math.min(startBar + BARS_PER_PAGE - 1, total);
    return (
        <div className={styles.pager}>
            <button
                type="button"
                className="button button--secondary button--sm"
                disabled={startBar === 1}
                onClick={() => onStartBarChange(startBar - BARS_PER_PAGE)}
            >
                Previous bars
            </button>
            <button
                type="button"
                className="button button--secondary button--sm"
                disabled={endBar >= total}
                onClick={() => onStartBarChange(startBar + BARS_PER_PAGE)}
            >
                Next bars
            </button>
            {total > 0 && (
                <output>
                    Bars {startBar} to {endBar} of {total}
                </output>
            )}
        </div>
    );
};

/** A long song, shown a few bars at a time. */
export const BarRangeDemo: React.FC = () => {
    const [startBar, setStartBar] = useState(1);
    const settings = useMemo(() => ({ display: { startBar, barCount: BARS_PER_PAGE, scale: 0.9 } }), [startBar]);
    const site = useSiteAlphaTabSettings({ settings });

    return (
        <AlphaTabProvider
            file="/files/iron-waltz.gp"
            configureSettings={site.configureSettings}
            settings={site.settings}
        >
            <Pager startBar={startBar} onStartBarChange={setStartBar} />
            <AlphaTabHost />
        </AlphaTabProvider>
    );
};

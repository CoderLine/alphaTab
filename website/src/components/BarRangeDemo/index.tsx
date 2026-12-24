'use client';

import type React from 'react';
import { useMemo, useState } from 'react';
import * as alphaTab from '@coderline/alphatab';
import { AlphaTabHost, AlphaTabProvider, useAlphaTabEventValue } from '@coderline/alphatab-react';
import { useSiteAlphaTabSettings } from '@site/src/alphatab-settings';
import styles from './styles.module.scss';

const BARS_PER_PAGE = 8;

const { NotationElement } = alphaTab;
const FIRST_PAGE_ONLY = [
    NotationElement.ScoreTitle,
    NotationElement.ScoreSubTitle,
    NotationElement.ScoreArtist,
    NotationElement.ScoreWords,
    NotationElement.ScoreMusic,
    NotationElement.ScoreWordsAndMusic,
    NotationElement.GuitarTuning,
    NotationElement.EffectTempo
];

/** The settings of the page that starts with the given bar. */
function pageSettings(startBar: number): alphaTab.json.SettingsJson {
    return {
        display: { startBar, barCount: BARS_PER_PAGE, scale: 0.9 },
        notation: { elements: new Map(FIRST_PAGE_ONLY.map(element => [element, startBar === 1])) }
    };
}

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

/** A long song, shown a few bars at a time, with the song information on the first page only. */
export const BarRangeDemo: React.FC = () => {
    const [startBar, setStartBar] = useState(1);
    const settings = useMemo(() => pageSettings(startBar), [startBar]);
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

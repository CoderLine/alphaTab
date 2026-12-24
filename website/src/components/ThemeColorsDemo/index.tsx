'use client';

import type React from 'react';
import { useState } from 'react';
import * as alphaTab from '@coderline/alphatab';
import { AlphaTabHost, AlphaTabProvider } from '@coderline/alphatab-react';
import { useUiEnvironment } from '@coderline/alphatab-ui';
import { useSiteAlphaTabSettings } from '@site/src/alphatab-settings';
import { GREENSLEEVES } from '@site/src/tex-riffs';
import styles from './styles.module.scss';

type Theme = 'light' | 'dark' | 'paper';

const THEMES: [Theme, string][] = [
    ['light', 'Light'],
    ['dark', 'Dark'],
    ['paper', 'Old paper']
];

const SETTINGS: alphaTab.json.SettingsJson = {
    // too long for a phone
    notation: { elements: new Map([[alphaTab.NotationElement.ScoreSubTitle, false]]) },
    display: {
        resources: {
            mainGlyphColor: 'var(--ink, #000)',
            secondaryGlyphColor: 'color-mix(in srgb, var(--ink, #000) 40%, transparent)',
            scoreInfoColor: 'var(--ink, #000)',
            barSeparatorColor: 'var(--ink, #000)',
            staffLineColor: 'var(--staff-line, #a5a5a5)',
            barNumberColor: 'var(--accent, #b3261e)'
        }
    }
};

/** A piece of a page with a theme switch: only the class of the page changes, the score takes its colors from CSS. */
export const ThemeColorsDemo: React.FC = () => {
    const siteTheme = useUiEnvironment().theme;
    const [picked, setPicked] = useState<Theme | null>(null);
    const theme = picked ?? siteTheme;
    const site = useSiteAlphaTabSettings({ settings: SETTINGS });

    return (
        <div>
            <fieldset className={styles.themes}>
                <legend>Theme of the page</legend>
                {THEMES.map(([value, label]) => (
                    <label key={value}>
                        <input
                            type="radio"
                            name="theme-colors-demo"
                            checked={theme === value}
                            onChange={() => setPicked(value)}
                        />
                        {label}
                    </label>
                ))}
            </fieldset>
            <div className={`${styles.page} ${styles[theme]}`}>
                <p>Lesson 4: play the melody slowly, then with the metronome.</p>
                <AlphaTabProvider
                    tex={GREENSLEEVES}
                    configureSettings={site.configureSettings}
                    settings={site.settings}
                >
                    <AlphaTabHost />
                </AlphaTabProvider>
            </div>
        </div>
    );
};

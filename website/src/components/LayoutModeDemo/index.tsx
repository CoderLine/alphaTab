'use client';

import type React from 'react';
import { useMemo, useState } from 'react';
import * as alphaTab from '@coderline/alphatab';
import { AlphaTabHost, AlphaTabProvider } from '@coderline/alphatab-react';
import { useSiteAlphaTabSettings } from '@site/src/alphatab-settings';
import styles from './styles.module.scss';

// Two bars are one line of the verse, which `defaultSystemsLayout` keeps on one row.
const VERSE = `\\title "Twinkle, Twinkle, Little Star"
\\subtitle "Melody: traditional, words: Jane Taylor (1806)"
\\tempo 100
.
\\track "Voice" { defaultSystemsLayout 2 }
\\staff { score }
\\lyrics "Twin-kle, twin-kle, lit-tle star, How I won-der what you are! Up a-bove the world so high, Like a dia-mond in the sky. Twin-kle, twin-kle, lit-tle star, How I won-der what you are!"
C4.4 { ch "C" } C4 G4 G4 | A4 { ch "F" } A4 G4.2 { ch "C" } |
F4.4 { ch "F" } F4 E4 { ch "C" } E4 | D4 { ch "G" } D4 C4.2 { ch "C" } |
G4.4 { ch "C" } G4 F4 { ch "F" } F4 | E4 { ch "C" } E4 D4.2 { ch "G" } |
G4.4 { ch "C" } G4 F4 { ch "F" } F4 | E4 { ch "C" } E4 D4.2 { ch "G" } |
C4.4 { ch "C" } C4 G4 G4 | A4 { ch "F" } A4 G4.2 { ch "C" } |
F4.4 { ch "F" } F4 E4 { ch "C" } E4 | D4 { ch "G" } D4 C4.2 { ch "C" }`;

const LAYOUTS: [alphaTab.LayoutMode, string][] = [
    [alphaTab.LayoutMode.Parchment, 'Parchment layout'],
    [alphaTab.LayoutMode.Page, 'Page layout']
];

/** A verse whose rows are set in the score, in the Parchment and in the Page layout. */
export const LayoutModeDemo: React.FC = () => {
    const [layoutMode, setLayoutMode] = useState(alphaTab.LayoutMode.Parchment);
    const settings = useMemo(() => ({ display: { layoutMode } }), [layoutMode]);
    const site = useSiteAlphaTabSettings({ settings });

    return (
        <div>
            <fieldset className={styles.layouts}>
                <legend>Layout</legend>
                {LAYOUTS.map(([value, label]) => (
                    <label key={value}>
                        <input
                            type="radio"
                            name="layout-mode-demo"
                            checked={layoutMode === value}
                            onChange={() => setLayoutMode(value)}
                        />
                        {label}
                    </label>
                ))}
            </fieldset>
            <AlphaTabProvider tex={VERSE} configureSettings={site.configureSettings} settings={site.settings}>
                <AlphaTabHost />
            </AlphaTabProvider>
        </div>
    );
};

'use client';

import type React from 'react';
import { useCallback, useState } from 'react';
import type * as alphaTab from '@coderline/alphatab';
import { AlphaTabHost, AlphaTabProvider, useAlphaTabEvent } from '@coderline/alphatab-react';
import { useSiteAlphaTabSettings } from '@site/src/alphatab-settings';
import { AM_VERSE_CHORUS } from '@site/src/tex-riffs';
import styles from './styles.module.scss';

const scaleFor = (width: number) => (width < 480 ? 0.75 : 1);

const Readout: React.FC = () => {
    const [width, setWidth] = useState<number | null>(null);
    useAlphaTabEvent('resize', args => {
        args.settings!.display.scale = scaleFor(args.newWidth);
        setWidth(args.newWidth);
    });
    return (
        <output className={styles.readout}>
            {width !== null && `${width} pixels, scale ${scaleFor(width)}`}
        </output>
    );
};

/** A score in a container whose width the reader changes; narrow containers get a smaller scale. */
export const ResponsiveResizeDemo: React.FC = () => {
    const [percent, setPercent] = useState(100);
    const site = useSiteAlphaTabSettings();
    const configureSettings = useCallback(
        (settings: alphaTab.Settings) => {
            site.configureSettings(settings);
            // the scroll element is the host of the score
            settings.display.scale = scaleFor((settings.player.scrollElement as HTMLElement).clientWidth);
        },
        [site.configureSettings]
    );

    return (
        <AlphaTabProvider tex={AM_VERSE_CHORUS} configureSettings={configureSettings} settings={site.settings}>
            <div className={styles.controls}>
                <label>
                    Width of the container
                    <input
                        type="range"
                        min={40}
                        max={100}
                        value={percent}
                        onChange={e => setPercent(e.target.valueAsNumber)}
                    />
                </label>
                <Readout />
            </div>
            <div className={styles.container} style={{ width: `${percent}%` }}>
                <AlphaTabHost />
            </div>
        </AlphaTabProvider>
    );
};

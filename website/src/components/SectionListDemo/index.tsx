'use client';

import type React from 'react';
import { useState } from 'react';
import * as alphaTab from '@coderline/alphatab';
import {
  AlphaTabHost,
  AlphaTabProvider,
  useAlphaTabApi,
  useAlphaTabEventValue,
} from '@coderline/alphatab-react';
import { useSiteAlphaTabSettings } from '@site/src/alphatab-settings';
import { DemoPlayButton } from '@site/src/components/DemoPlayButton';
import styles from './styles.module.scss';

const SETTINGS: alphaTab.json.SettingsJson = {
  display: { scale: 0.85 },
  player: { scrollMode: alphaTab.ScrollMode.OffScreen, scrollOffsetY: -10 },
};

const findSections = (score: alphaTab.model.Score | null) =>
  score?.masterBars.filter((masterBar) => masterBar.section !== null) ?? [];

const Inner: React.FC = () => {
  const api = useAlphaTabApi();
  const sections = useAlphaTabEventValue('scoreLoaded', findSections, (a) => findSections(a.score)) ?? [];
  const [selected, setSelected] = useState<number | null>(null);

  const goTo = (masterBar: alphaTab.model.MasterBar) => {
    if (!api) {
      return;
    }
    setSelected(masterBar.index);
    if (api.tickCache) {
      api.tickPosition = api.tickCache.getMasterBarStart(masterBar);
    }
    api.scrollToBeat(api.tracks[0].staves[0].bars[masterBar.index].voices[0].beats[0]);
  };

  return (
    <div className={styles.wrapper}>
      <DemoPlayButton className={styles.play} />
      <nav className={styles.sections} aria-label="Sections of the song">
        {sections.map((masterBar) => (
          <button
            key={masterBar.index}
            type="button"
            className="button button--secondary"
            aria-current={selected === masterBar.index}
            onClick={() => goTo(masterBar)}
          >
            <span>{masterBar.section!.text}</span>
            <span className={styles.bar}>{masterBar.index + 1}</span>
          </button>
        ))}
      </nav>
      <AlphaTabHost className={styles.scroller} />
    </div>
  );
};

/** The sections of a song as a list next to the score; each entry scrolls to its first bar and seeks there. */
export const SectionListDemo: React.FC = () => {
  const site = useSiteAlphaTabSettings({ player: true, settings: SETTINGS });
  return (
    <AlphaTabProvider
      file="/files/iron-waltz.gp"
      configureSettings={site.configureSettings}
      settings={site.settings}
    >
      <Inner />
    </AlphaTabProvider>
  );
};

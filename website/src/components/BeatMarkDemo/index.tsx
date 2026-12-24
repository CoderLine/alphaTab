'use client';

import type React from 'react';
import { useRef, useState } from 'react';
import * as alphaTab from '@coderline/alphatab';
import {
  AlphaTabHost,
  AlphaTabProvider,
  useAlphaTabApi,
  useAlphaTabEvent,
} from '@coderline/alphatab-react';
import { useSiteAlphaTabSettings } from '@site/src/alphatab-settings';
import { AM_VERSE_CHORUS } from '@site/src/tex-riffs';
import styles from './styles.module.scss';

const SETTINGS: alphaTab.json.SettingsJson = {
  core: { enableLazyLoading: false },
  player: { playerMode: alphaTab.PlayerMode.Disabled },
};

/** Bar and beat of the notes the "Mark missed notes" button marks. */
const MISSED: [number, number][] = [
  [0, 3],
  [2, 2],
  [5, 1],
];

const Inner: React.FC = () => {
  const api = useAlphaTabApi();
  const marked = useRef(new Set<alphaTab.model.Beat>());
  const [count, setCount] = useState(0);

  const setMark = (beat: alphaTab.model.Beat, isMarked: boolean) => {
    if (isMarked) {
      marked.current.add(beat);
    } else {
      marked.current.delete(beat);
    }
    setCount(marked.current.size);
    for (const element of api?.uiFacade.getBeatElements(beat) ?? []) {
      element.classList.toggle(styles.marked, isMarked);
    }
  };

  useAlphaTabEvent('beatMouseDown', (beat) => setMark(beat, !marked.current.has(beat)));

  useAlphaTabEvent('postRenderFinished', () => {
    for (const beat of marked.current) {
      setMark(beat, true);
    }
  });

  const markMissed = () => {
    const bars = api?.tracks[0]?.staves[0].bars;
    if (bars) {
      for (const [bar, beat] of MISSED) {
        setMark(bars[bar].voices[0].beats[beat], true);
      }
    }
  };

  const clear = () => {
    for (const beat of [...marked.current]) {
      setMark(beat, false);
    }
  };

  return (
    <div>
      <div className={styles.toolbar}>
        <button type="button" className="button button--primary button--sm" onClick={markMissed}>
          Mark missed notes
        </button>
        <button
          type="button"
          className="button button--secondary button--sm"
          onClick={clear}
          disabled={count === 0}
        >
          Clear
        </button>
        <span aria-live="polite">
          {count} {count === 1 ? 'beat' : 'beats'} marked
        </span>
      </div>
      <AlphaTabHost className={styles.score} />
    </div>
  );
};

/** Marks beats with a CSS class, on a click in the score or with the buttons. */
export const BeatMarkDemo: React.FC = () => {
  const site = useSiteAlphaTabSettings({ settings: SETTINGS });
  return (
    <AlphaTabProvider
      tex={AM_VERSE_CHORUS}
      configureSettings={site.configureSettings}
      settings={site.settings}
    >
      <Inner />
    </AlphaTabProvider>
  );
};

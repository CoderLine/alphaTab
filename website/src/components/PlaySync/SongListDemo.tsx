'use client';

import React, { useEffect, useState } from 'react';
import * as alphaTab from '@coderline/alphatab';
import {
  AlphaTabHost,
  AlphaTabProvider,
  useAlphaTabApi,
  useAlphaTabEvent,
  useAlphaTabEventValue,
} from '@coderline/alphatab-react';
import { IconPause, IconPlay } from '@coderline/alphatab-ui';
import { useSiteAlphaTabSettings } from '@site/src/alphatab-settings';
import { AMAZING_GRACE, ODE_TO_JOY, STEADY_PULSE } from '@site/src/tex-riffs';
import styles from './styles.module.scss';

const firstFourBars = (tex: string) => tex.split('|').slice(0, 4).join('|');

const SONGS = [
  { title: 'Ode to Joy', tex: firstFourBars(ODE_TO_JOY) },
  { title: 'Amazing Grace', tex: firstFourBars(AMAZING_GRACE) },
  { title: 'Twinkle, Twinkle, Little Star', tex: firstFourBars(STEADY_PULSE) },
];

const SETTINGS: alphaTab.json.SettingsJson = {
  display: { scale: 0.85, padding: [12, 12] },
  player: {
    playerMode: alphaTab.PlayerMode.Disabled,
    scrollMode: alphaTab.ScrollMode.Off,
  },
  notation: {
    elements: new Map([
      [alphaTab.NotationElement.ScoreTitle, false],
      [alphaTab.NotationElement.ScoreSubTitle, false],
      [alphaTab.NotationElement.GuitarTuning, false],
      [alphaTab.NotationElement.TrackNames, false],
    ]),
  },
};

interface SongControlsProps {
  title: string;
  isActive: boolean;
  onActivate: () => void;
}

const SongControls: React.FC<SongControlsProps> = ({ title, isActive, onActivate }) => {
  const api = useAlphaTabApi();
  const [isReady, setIsReady] = useState(false);
  const isPlaying =
    useAlphaTabEventValue(
      'playerStateChanged',
      (e) => e.state === alphaTab.synth.PlayerState.Playing,
    ) ?? false;

  useEffect(() => {
    if (!api) { return; }
    api.settings.player.playerMode = isActive
      ? alphaTab.PlayerMode.EnabledSynthesizer
      : alphaTab.PlayerMode.Disabled;
    api.updateSettings();
    setIsReady(false);
  }, [api, isActive]);

  useAlphaTabEvent('playerReady', () => {
    setIsReady(true);
    api?.play();
  });

  const isLoading = isActive && !isReady;
  const showPause = isActive && isPlaying;

  const onClick = () => {
    if (!isActive) {
      onActivate();
    } else if (isReady) {
      api?.playPause();
    }
  };

  return (
    <div className={styles.extras}>
      <button
        type="button"
        className={styles.iconButton}
        onClick={onClick}
        aria-busy={isLoading}
        aria-label={`${showPause ? 'Pause' : 'Play'} ${title}`}
        title={showPause ? 'Pause' : 'Play'}
      >
        {showPause ? <IconPause aria-hidden="true" /> : <IconPlay aria-hidden="true" />}
      </button>
      <span>{title}</span>
      {isLoading && <span className={styles.badge}>loading…</span>}
    </div>
  );
};

/** A list of short scores; starting one enables its player and disables the player of the previous one. */
export const SongListDemo: React.FC = () => {
  const [active, setActive] = useState<string | null>(null);
  const site = useSiteAlphaTabSettings({ player: true, settings: SETTINGS });
  return (
    <div className={styles.wrapper}>
      {SONGS.map(({ title, tex }) => (
        <AlphaTabProvider
          key={title}
          tex={tex}
          configureSettings={site.configureSettings}
          settings={site.settings}
        >
          <SongControls
            title={title}
            isActive={title === active}
            onActivate={() => setActive(title)}
          />
          <AlphaTabHost />
        </AlphaTabProvider>
      ))}
    </div>
  );
};

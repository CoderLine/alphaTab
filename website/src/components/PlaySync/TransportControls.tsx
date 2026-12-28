'use client';

import React from 'react';
import * as alphaTab from '@coderline/alphatab';
import {
  AlphaTabHost,
  AlphaTabProvider,
  useAlphaTabApi,
  useAlphaTabEventValue,
} from '@coderline/alphatab-react';
import { formatTime, IconPause, IconPlay, IconStop } from '@coderline/alphatab-ui';
import CodeBlock from '@theme/CodeBlock';
import { useSiteAlphaTabSettings } from '@site/src/alphatab-settings';
import styles from './styles.module.scss';

export interface TransportControlsProps {
  /** URL of a score file to load. Mutually exclusive with `tex`. */
  file?: string;
  /** Inline alphaTex source to load. Mutually exclusive with `file`. */
  tex?: string;
  settings?: alphaTab.json.SettingsJson;
  tracks?: number[] | 'all';
  /** Render a copy-pasteable code block below the demo. Defaults to `true`. */
  showCode?: boolean;
  /** Optional custom TypeScript snippet shown when `showCode` is true. */
  codeSample?: string;
  /**
   * Additional consumer components rendered inside the alphaTab provider,
   * between the transport bar and the score. Use the hooks of
   * `@coderline/alphatab-react` to reach the API.
   */
  children?: React.ReactNode;
}

interface TransportProps {
  isReady: boolean;
  isPlaying: boolean;
  /** Milliseconds; notes in front of the first bar play at negative times. */
  currentTime: number;
  endTime: number;
  onPlayPause: () => void;
  onStop: () => void;
}

/** Play/pause, stop, time and progress of any player. */
export const Transport: React.FC<TransportProps> = ({
  isReady,
  isPlaying,
  currentTime,
  endTime,
  onPlayPause,
  onStop,
}) => {
  const progress = endTime > 0 ? (Math.max(0, currentTime) / endTime) * 100 : 0;
  return (
    <div className="demo-controls">
      <div>
        <button
          type="button"
          className="button button--primary"
          onClick={onPlayPause}
          disabled={!isReady}
          aria-label={isPlaying ? 'Pause' : 'Play'}
          title={isPlaying ? 'Pause' : 'Play'}
        >
          {isPlaying ? <IconPause aria-hidden="true" /> : <IconPlay aria-hidden="true" />}
        </button>
        <button
          type="button"
          className="button button--secondary"
          onClick={onStop}
          disabled={!isReady}
          aria-label="Stop"
          title="Stop"
        >
          <IconStop aria-hidden="true" />
        </button>
      </div>
      <span className="demo-value">
        {formatTime(currentTime)} / {formatTime(endTime)}
      </span>
      <div className={styles.progressTrack}>
        <div className={styles.progressFill} style={{ width: `${progress.toFixed(2)}%` }} />
      </div>
    </div>
  );
};

/** The transport of the surrounding `AlphaTabProvider`, for demos that add their own controls below it. */
export const TransportBar: React.FC = () => {
  const api = useAlphaTabApi();
  const isReady =
    useAlphaTabEventValue('playerReady', () => true, (a) => a.isReadyForPlayback) ?? false;
  const isPlaying =
    useAlphaTabEventValue(
      'playerStateChanged',
      (e) => e.state === alphaTab.synth.PlayerState.Playing,
    ) ?? false;
  const position = useAlphaTabEventValue('playerPositionChanged', (e) => e);

  return (
    <Transport
      isReady={isReady}
      isPlaying={isPlaying}
      currentTime={position?.currentTime ?? 0}
      endTime={position?.endTime ?? 0}
      onPlayPause={() => api?.playPause()}
      onStop={() => api?.stop()}
    />
  );
};

/**
 * Lays down the standard demo chrome around an `AlphaTabProvider`:
 * transport bar on top, the score below, an optional code block at the
 * bottom. Additional consumer components can be composed via `children` —
 * they render between the transport bar and the score.
 */
export const TransportControls: React.FC<TransportControlsProps> = ({
  file,
  tex,
  settings,
  tracks,
  showCode = true,
  codeSample,
  children,
}) => {
  if (file && tex) {
    throw new Error('TransportControls: pass either `file` or `tex`, not both.');
  }
  const site = useSiteAlphaTabSettings({ player: true, settings });

  return (
    <div>
      <AlphaTabProvider
        file={file}
        tex={tex}
        tracks={tracks}
        configureSettings={site.configureSettings}
        settings={site.settings}
      >
        <TransportBar />
        {children}
        <AlphaTabHost />
      </AlphaTabProvider>
      {showCode && codeSample && (
        <CodeBlock language="typescript" title="TypeScript Code for this sample">
          {codeSample}
        </CodeBlock>
      )}
    </div>
  );
};

import React from 'react';
import * as alphaTab from '@coderline/alphatab';
import { CompactPlayer } from '@coderline/alphatab-ui';

export interface AlphaTabProps {
  file?: string;
  tex?: boolean | string;
  tracks?: number[] | 'all';
  settings?: alphaTab.json.SettingsJson;
  /** Adds a transport row and enables playback; off by default. */
  player?: boolean | 'true' | 'false';
  children?: string | React.ReactElement;
}

/** Fails the website build on a sample with invalid alphaTex. */
function assertValidTex(tex: string) {
  try {
    alphaTab.importer.ScoreLoader.loadAlphaTex(tex);
  } catch (e) {
    throw new Error(`Invalid alphaTex sample: ${(e as Error).cause ?? e}\n${tex}`);
  }
}

/**
 * The score embed of MDX pages: a `<CompactPlayer>`. alphaTex comes either as a string via
 * `tex="..."` or, with `tex={true}`, as the children.
 */
export const AlphaTab: React.FC<AlphaTabProps> = ({
  file,
  tex,
  tracks,
  settings,
  player,
  children,
}) => {
  const texContent =
    typeof tex === 'string' && tex !== 'true'
      ? tex
      : tex && typeof children === 'string'
        ? children
        : undefined;

  if (texContent !== undefined && typeof window === 'undefined') {
    assertValidTex(texContent);
  }

  const isPlayer = player === true || player === 'true';
  return (
    <CompactPlayer
      file={file}
      tex={texContent}
      tracks={tracks}
      // Drawing short scores takes less time and memory than a worker for each of them.
      settings={{ ...settings, core: { useWorkers: false, ...settings?.core } }}
      player={isPlayer}
      scoreClassName={isPlayer ? 'playing-score' : 'still-score'}
    />
  );
};

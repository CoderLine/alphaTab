'use client';

import React, { useState, useEffect } from 'react';
import type * as alphaTab from '@coderline/alphatab';
import {
  AlphaTabHost,
  AlphaTabProvider,
  useAlphaTabApi,
  useAlphaTabEventValue,
} from '@coderline/alphatab-react';
import { useSiteAlphaTabSettings } from '@site/src/alphatab-settings';
import { TransportBar } from './TransportControls';
import styles from './styles.module.scss';

interface TrackState {
  volume: number;
  /** 0-16, null = as in the song */
  balance: number | null;
  /** MIDI program, null = as in the song */
  program: number | null;
  solo: boolean;
  mute: boolean;
  transpose: number;
}

const DEFAULT_STATE: TrackState = {
  volume: 1,
  balance: null,
  program: null,
  solo: false,
  mute: false,
  transpose: 0,
};

const INSTRUMENTS: [number, string][] = [
  [0, 'Piano'],
  [11, 'Vibraphone'],
  [19, 'Church organ'],
  [24, 'Nylon guitar'],
  [25, 'Steel guitar'],
  [30, 'Distortion guitar'],
  [32, 'Acoustic bass'],
  [48, 'Strings'],
  [73, 'Flute'],
];

export interface TrackMixerDemoProps {
  file?: string;
  tex?: string;
  showCode?: boolean;
}

const NO_TRACKS: alphaTab.model.Track[] = [];

const TrackMixer: React.FC = () => {
  const api = useAlphaTabApi();
  const tracks = useAlphaTabEventValue('scoreLoaded', (score) => score.tracks) ?? NO_TRACKS;
  const [state, setState] = useState<Map<number, TrackState>>(new Map());

  // Seed the mixer strip state whenever a new score is loaded.
  useEffect(() => {
    if (tracks.length === 0) { return; }
    setState((prev) => {
      const next = new Map<number, TrackState>();
      for (const t of tracks) {
        next.set(t.index, prev.get(t.index) ?? DEFAULT_STATE);
      }
      return next;
    });
  }, [tracks]);

  const update = (idx: number, patch: Partial<TrackState>) => {
    setState((prev) => {
      const next = new Map(prev);
      const cur = next.get(idx) ?? DEFAULT_STATE;
      const merged = { ...cur, ...patch };
      next.set(idx, merged);
      const track = tracks.find((t) => t.index === idx);
      if (track && api) {
        if (patch.volume !== undefined) { api.changeTrackVolume([track], patch.volume); }
        if (patch.balance !== undefined) { api.changeTrackBalance([track], patch.balance); }
        if (patch.program !== undefined) { api.changeTrackProgram([track], patch.program); }
        if (patch.solo !== undefined) { api.changeTrackSolo([track], patch.solo); }
        if (patch.mute !== undefined) { api.changeTrackMute([track], patch.mute); }
        if (patch.transpose !== undefined) {
          api.changeTrackTranspositionPitch([track], patch.transpose);
        }
      }
      return next;
    });
  };

  return (
    <div className={styles.extras} style={{ display: 'block' }}>
      {tracks.map((track) => {
        const s = state.get(track.index) ?? DEFAULT_STATE;
        return (
          <div key={track.index} className={styles.mixerRow}>
            <span>{track.name}</span>
            <label className={styles.field}>
              Volume
              <input
                type="range"
                min={0}
                max={2}
                step={0.05}
                value={s.volume}
                onChange={(e) => update(track.index, { volume: parseFloat(e.target.value) })}
                aria-label={`Volume for ${track.name}`}
              />
            </label>
            <label className={styles.field}>
              Balance
              <input
                type="range"
                min={0}
                max={16}
                step={1}
                value={s.balance ?? track.playbackInfo.balance}
                onChange={(e) => update(track.index, { balance: parseInt(e.target.value, 10) })}
                aria-label={`Balance for ${track.name}`}
              />
            </label>
            <label className={styles.field}>
              Instrument
              <select
                value={s.program ?? ''}
                onChange={(e) =>
                  update(track.index, {
                    program: e.target.value === '' ? null : parseInt(e.target.value, 10),
                  })
                }
                aria-label={`Instrument for ${track.name}`}
              >
                <option value="">As in the song</option>
                {INSTRUMENTS.map(([program, name]) => (
                  <option key={program} value={program}>{name}</option>
                ))}
              </select>
            </label>
            <button
              className={`${styles.mixerBtn} ${s.solo ? styles.active : ''}`}
              onClick={() => update(track.index, { solo: !s.solo })}
              aria-pressed={s.solo}
            >
              Solo
            </button>
            <button
              className={`${styles.mixerBtn} ${s.mute ? styles.active : ''}`}
              onClick={() => update(track.index, { mute: !s.mute })}
              aria-pressed={s.mute}
            >
              Mute
            </button>
            <div className={styles.field}>
              Transpose
              <span className={styles.transposeGroup}>
                <button
                  className={styles.mixerBtn}
                  onClick={() => update(track.index, { transpose: s.transpose - 1 })}
                  aria-label="Transpose down"
                >
                  −
                </button>
                <span className={styles.value} style={{ minWidth: '2.5rem', textAlign: 'center' }}>
                  {s.transpose > 0 ? `+${s.transpose}` : s.transpose}
                </span>
                <button
                  className={styles.mixerBtn}
                  onClick={() => update(track.index, { transpose: s.transpose + 1 })}
                  aria-label="Transpose up"
                >
                  +
                </button>
              </span>
            </div>
          </div>
        );
      })}
      <button
        className={styles.mixerBtn}
        onClick={() => {
          for (const track of tracks) { update(track.index, DEFAULT_STATE); }
        }}
      >
        Back to the mix of the song
      </button>
    </div>
  );
};

export const TrackMixerDemo: React.FC<TrackMixerDemoProps> = ({
  file,
  tex,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  showCode = true,
}) => {
  const site = useSiteAlphaTabSettings({ player: true });
  return (
    <div className={styles.wrapper}>
      <AlphaTabProvider
        file={file}
        tex={tex}
        configureSettings={site.configureSettings}
        settings={site.settings}
      >
        <TransportBar />
        <TrackMixer />
        <AlphaTabHost />
      </AlphaTabProvider>
    </div>
  );
};

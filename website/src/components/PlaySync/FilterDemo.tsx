'use client';

import React, { useEffect, useRef, useState } from 'react';
import type * as alphaTab from '@coderline/alphatab';
import { AlphaTabHost, AlphaTabProvider, useAlphaTabApi } from '@coderline/alphatab-react';
import { useSiteAlphaTabSettings } from '@site/src/alphatab-settings';
import { TransportBar } from './TransportControls';
import styles from './styles.module.scss';

const SETTINGS: alphaTab.json.SettingsJson = {
  player: { playerMode: 'EnabledSynthesizer' },
};

const FilterControls: React.FC = () => {
  const api = useAlphaTabApi();
  const filter = useRef<BiquadFilterNode | null>(null);
  const [isOn, setIsOn] = useState(false);
  const [cutoff, setCutoff] = useState(500);

  useEffect(() => {
    const output = api?.player?.output as alphaTab.synth.IWebAudioSynthOutput | undefined;
    const context = output?.context;
    if (!output || !context) { return; }

    if (filter.current?.context !== context) {
      filter.current = context.createBiquadFilter();
      filter.current.type = 'lowpass';
      filter.current.connect(context.destination);
    }
    filter.current.frequency.value = cutoff;
    output.destination = isOn ? filter.current : null;
  }, [api, isOn, cutoff]);

  return (
    <div className={styles.extras}>
      <label className={styles.fieldRow}>
        <input type="checkbox" checked={isOn} onChange={(e) => setIsOn(e.target.checked)} />
        Low-pass filter
      </label>
      <label className={styles.fieldRow}>
        Cutoff
        <input
          type="range"
          min={200}
          max={4000}
          step={50}
          value={cutoff}
          disabled={!isOn}
          aria-valuetext={`${cutoff} Hz`}
          onChange={(e) => setCutoff(e.target.valueAsNumber)}
        />
        <span className={styles.value}>{cutoff} Hz</span>
      </label>
    </div>
  );
};

/** A band whose sound goes through a low-pass filter of the page. */
export const FilterDemo: React.FC = () => {
  const site = useSiteAlphaTabSettings({ player: true, settings: SETTINGS });
  return (
    <div className={styles.wrapper}>
      <AlphaTabProvider
        file="/files/iron-waltz-band.gp"
        configureSettings={site.configureSettings}
        settings={site.settings}
      >
        <TransportBar />
        <FilterControls />
        <AlphaTabHost />
      </AlphaTabProvider>
    </div>
  );
};

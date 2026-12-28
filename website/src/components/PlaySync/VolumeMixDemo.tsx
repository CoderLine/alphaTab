'use client';

import React, { useState, useEffect } from 'react';
import { AlphaTabHost, AlphaTabProvider, useAlphaTabApi } from '@coderline/alphatab-react';
import { useSiteAlphaTabSettings } from '@site/src/alphatab-settings';
import { TransportBar } from './TransportControls';

export interface VolumeMixDemoProps {
  file?: string;
  tex?: string;
  showCode?: boolean;
}

const VolumeMixControls: React.FC = () => {
  const api = useAlphaTabApi();
  const [master, setMaster] = useState(1);
  const [metronome, setMetronome] = useState(0.3);
  const [countIn, setCountIn] = useState(0.7);

  useEffect(() => {
    if (api) { api.masterVolume = master; }
  }, [api, master]);

  useEffect(() => {
    if (api) { api.metronomeVolume = metronome; }
  }, [api, metronome]);

  useEffect(() => {
    if (api) { api.countInVolume = countIn; }
  }, [api, countIn]);

  const slider = (label: string, val: number, set: (v: number) => void) => (
    <label>
      {label}
      <input type="range" min={0} max={1} step={0.01} value={val} onChange={(e) => set(parseFloat(e.target.value))} />
      <span className="demo-value">{val.toFixed(2)}</span>
    </label>
  );

  return (
    <div className="demo-controls">
      {slider('Master volume', master, setMaster)}
      {slider('Metronome volume', metronome, setMetronome)}
      {slider('Count-in volume', countIn, setCountIn)}
    </div>
  );
};

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export const VolumeMixDemo: React.FC<VolumeMixDemoProps> = ({ file, tex, showCode = true }) => {
  const site = useSiteAlphaTabSettings({ player: true });
  return (
    <div>
      <AlphaTabProvider
        file={file}
        tex={tex}
        configureSettings={site.configureSettings}
        settings={site.settings}
      >
        <TransportBar />
        <VolumeMixControls />
        <AlphaTabHost />
      </AlphaTabProvider>
    </div>
  );
};

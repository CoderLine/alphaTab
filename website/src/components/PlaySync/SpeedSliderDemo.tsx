'use client';

import React, { useState, useEffect } from 'react';
import { AlphaTabHost, AlphaTabProvider, useAlphaTabApi } from '@coderline/alphatab-react';
import { useSiteAlphaTabSettings } from '@site/src/alphatab-settings';
import { TransportBar } from './TransportControls';

export interface SpeedSliderDemoProps {
  file?: string;
  tex?: string;
  showCode?: boolean;
}

const SpeedSlider: React.FC = () => {
  const api = useAlphaTabApi();
  const [speed, setSpeed] = useState(1);

  useEffect(() => {
    if (api) { api.playbackSpeed = speed; }
  }, [api, speed]);

  const preset = (v: number) => () => setSpeed(v);

  return (
    <div className="demo-controls">
      <label>
        Playback speed
        <input
          type="range"
          min={0.25}
          max={2}
          step={0.05}
          value={speed}
          onChange={(e) => setSpeed(parseFloat(e.target.value))}
        />
        <span className="demo-value">{speed.toFixed(2)}×</span>
      </label>
      <div>
        {[0.5, 0.75, 1, 1.25, 1.5].map((v) => (
          <button key={v} className="button button--secondary" onClick={preset(v)} aria-pressed={speed === v}>
            {v}×
          </button>
        ))}
      </div>
    </div>
  );
};

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export const SpeedSliderDemo: React.FC<SpeedSliderDemoProps> = ({ file, tex, showCode = true }) => {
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
        <SpeedSlider />
        <AlphaTabHost />
      </AlphaTabProvider>
    </div>
  );
};

'use client';

import React, { useEffect, useState } from 'react';
import { AlphaTabHost, AlphaTabProvider, useAlphaTabApi } from '@coderline/alphatab-react';
import { useSiteAlphaTabSettings } from '@site/src/alphatab-settings';
import { DemoChoice } from '@site/src/components/DemoChoice';
import { TransportBar } from './TransportControls';

export interface BufferSizeDemoProps {
  file?: string;
  tex?: string;
  showCode?: boolean;
}

const OPTIONS: [number, string][] = [
  [200, '200 ms'],
  [500, '500 ms'],
  [1500, '1500 ms'],
];

const MuteButton: React.FC = () => {
  const api = useAlphaTabApi();
  const [isMuted, setIsMuted] = useState(false);

  useEffect(() => {
    if (api) { api.masterVolume = isMuted ? 0 : 1; }
  }, [api, isMuted]);

  return (
    <div className="demo-controls">
      <button
        className="button button--secondary"
        onClick={() => setIsMuted(!isMuted)}
        aria-pressed={isMuted}
      >
        Mute
      </button>
    </div>
  );
};

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export const BufferSizeDemo: React.FC<BufferSizeDemoProps> = ({ file, tex, showCode = true }) => {
  const [buffer, setBuffer] = useState(500);
  const site = useSiteAlphaTabSettings({
    player: true,
    settings: { player: { bufferTimeInMilliseconds: buffer } },
  });
  return (
    <div>
      <div className="demo-controls">
        <DemoChoice label="Buffer" options={OPTIONS} value={buffer} onChange={setBuffer} />
      </div>
      {/* The player reads the buffer size when it is created. */}
      <AlphaTabProvider
        key={buffer}
        file={file}
        tex={tex}
        configureSettings={site.configureSettings}
        settings={site.settings}
      >
        <TransportBar />
        <MuteButton />
        <AlphaTabHost />
      </AlphaTabProvider>
    </div>
  );
};

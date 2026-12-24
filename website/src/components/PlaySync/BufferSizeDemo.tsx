'use client';

import React, { useEffect, useState } from 'react';
import { AlphaTabHost, AlphaTabProvider, useAlphaTabApi } from '@coderline/alphatab-react';
import { useSiteAlphaTabSettings } from '@site/src/alphatab-settings';
import { TransportBar } from './TransportControls';
import styles from './styles.module.scss';

export interface BufferSizeDemoProps {
  file?: string;
  tex?: string;
  showCode?: boolean;
}

const OPTIONS = [200, 500, 1500];

const BufferSizeControls: React.FC<{
  buffer: number;
  onChange: (buffer: number) => void;
}> = ({ buffer, onChange: setBuffer }) => {
  const api = useAlphaTabApi();
  const [isMuted, setIsMuted] = useState(false);

  useEffect(() => {
    if (api) { api.masterVolume = isMuted ? 0 : 1; }
  }, [api, isMuted]);

  return (
    <div className={styles.extras}>
      <button
        className={`${styles.mixerBtn} ${isMuted ? styles.active : ''}`}
        onClick={() => setIsMuted(!isMuted)}
        aria-pressed={isMuted}
      >
        Mute
      </button>
      <div className={styles.fieldRow} role="radiogroup" aria-label="Buffer size">
        Buffer:
        {OPTIONS.map((value) => (
          <label key={value} className={styles.fieldRow}>
            <input
              type="radio"
              name="buffer-size"
              value={value}
              checked={buffer === value}
              onChange={() => setBuffer(value)}
            />
            {value} ms
          </label>
        ))}
      </div>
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
    <div className={styles.wrapper}>
      {/* The player reads the buffer size when it is created. */}
      <AlphaTabProvider
        key={buffer}
        file={file}
        tex={tex}
        configureSettings={site.configureSettings}
        settings={site.settings}
      >
        <TransportBar />
        <BufferSizeControls buffer={buffer} onChange={setBuffer} />
        <AlphaTabHost />
      </AlphaTabProvider>
    </div>
  );
};

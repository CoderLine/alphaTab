'use client';

import React, { useMemo, useState } from 'react';
import { AlphaTabHost, AlphaTabProvider, useAlphaTabApi, useAlphaTabEvent } from '@coderline/alphatab-react';
import useBaseUrl from '@docusaurus/useBaseUrl';
import { useSiteAlphaTabSettings } from '@site/src/alphatab-settings';
import { TransportBar } from './TransportControls';
import styles from './styles.module.scss';

export interface SoundFontOption {
  label: string;
  /** URL of the SoundFont file. Omit to reset to the bundled default. */
  url?: string;
}

export interface SoundFontSwitcherProps {
  file?: string;
  tex?: string;
  /**
   * Preset SoundFonts the reader can pick from. The default option (no
   * `url`) resets to the bundled font shipped with the synth.
   */
  options?: SoundFontOption[];
  /**
   * Show a text input for a user-supplied SoundFont URL. Handy for
   * `custom-soundfonts` where the reader wants to test their own file.
   */
  allowCustomUrl?: boolean;
  /**
   * Load each button additively via `loadSoundFont(url, true)`. Used on the
   * `combining-multiple-soundfonts` page where each click layers another
   * bank on top of what is already loaded.
   */
  append?: boolean;
  showCode?: boolean;
}

const DEFAULT_OPTIONS: SoundFontOption[] = [{ label: 'Bundled default' }];

const SoundFontControls: React.FC<{
  options: SoundFontOption[];
  allowCustomUrl: boolean;
  append: boolean;
  bundledUrl: string;
}> = ({ options, allowCustomUrl, append, bundledUrl }) => {
  const api = useAlphaTabApi();
  const [selected, setSelected] = useState(0);
  const [customUrl, setCustomUrl] = useState('');
  const [status, setStatus] = useState('bundled default SoundFont active');
  const [loading, setLoading] = useState(false);

  useAlphaTabEvent(
    'soundFontLoaded',
    () => {
      setLoading(false);
      setStatus((prev) => prev.replace('loading ', 'loaded: '));
    },
  );

  const showFailure = (error: Error) => {
    setLoading(false);
    setStatus(`load failed: ${error.message}`);
  };
  useAlphaTabEvent('soundFontLoadFailed', showFailure);

  const loadFromUrl = (url: string, label: string) => {
    if (!api) { return; }
    setLoading(true);
    setStatus(`loading ${label}…`);
    try {
      api.loadSoundFont(url, append);
    } catch (err) {
      // the browser rejects a malformed URL before the download starts
      showFailure(err as Error);
    }
  };

  const chooseOption = (index: number) => {
    setSelected(index);
    const opt = options[index];
    if (!api) { return; }
    if (!opt.url) {
      setLoading(true);
      setStatus('loading bundled default SoundFont…');
      api.loadSoundFont(bundledUrl, false);
      return;
    }
    loadFromUrl(opt.url, opt.label);
  };

  const isSingle = options.length === 1;

  return (
    <div className={styles.extras}>
      {append ? (
        <div className={styles.fieldRow}>
          {options.map((opt, i) => (
            <button
              key={i}
              className={styles.mixerBtn}
              onClick={() => chooseOption(i)}
              disabled={loading || !opt.url}
            >
              {opt.url ? `Load ${opt.label}` : opt.label}
            </button>
          ))}
        </div>
      ) : (
        <label className={styles.fieldRow}>
          SoundFont:
          <select
            value={selected}
            onChange={(e) => chooseOption(parseInt(e.target.value, 10))}
            disabled={loading || isSingle}
          >
            {options.map((opt, i) => (
              <option key={i} value={i}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>
      )}
      {allowCustomUrl && (
        <div className={styles.fieldRow}>
          <input
            type="url"
            placeholder="https://example.com/your.sf2"
            value={customUrl}
            onChange={(e) => setCustomUrl(e.target.value)}
            disabled={loading}
            style={{ flex: 1, minWidth: 240 }}
          />
          <button
            className={styles.mixerBtn}
            onClick={() => customUrl && loadFromUrl(customUrl, 'custom URL')}
            disabled={loading || !customUrl}
          >
            Load URL
          </button>
        </div>
      )}
      <span className={styles.badge}>{status}</span>
    </div>
  );
};

export const SoundFontSwitcher: React.FC<SoundFontSwitcherProps> = ({
  file,
  tex,
  options = DEFAULT_OPTIONS,
  allowCustomUrl = false,
  append = false,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  showCode = true,
}) => {
  const bundledUrl = useBaseUrl('/soundfont/default.sf3');
  const settings = useMemo(() => ({ player: { soundFont: bundledUrl } }), [bundledUrl]);
  const site = useSiteAlphaTabSettings({ player: true, settings });
  return (
    <div className={styles.wrapper}>
      <AlphaTabProvider
        file={file}
        tex={tex}
        configureSettings={site.configureSettings}
        settings={site.settings}
      >
        <TransportBar />
        <SoundFontControls
          options={options}
          allowCustomUrl={allowCustomUrl}
          append={append}
          bundledUrl={bundledUrl}
        />
        <AlphaTabHost />
      </AlphaTabProvider>
    </div>
  );
};

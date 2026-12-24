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
  /** Let the reader pick a SoundFont file from the computer. */
  allowFile?: boolean;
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
  allowFile: boolean;
  append: boolean;
  bundledUrl: string;
}> = ({ options, allowFile, append, bundledUrl }) => {
  const api = useAlphaTabApi();
  const [selected, setSelected] = useState(0);
  const [status, setStatus] = useState('bundled default SoundFont active');
  const [loading, setLoading] = useState(false);

  useAlphaTabEvent(
    'soundFontLoaded',
    () => {
      setLoading(false);
      setStatus((prev) => prev.replace(/^loading (.*)…$/, 'loaded: $1'));
    },
  );

  const showFailure = (error: Error) => {
    setLoading(false);
    setStatus(`load failed: ${error.message}`);
  };
  useAlphaTabEvent('soundFontLoadFailed', showFailure);

  const load = (data: string | ArrayBuffer, label: string) => {
    if (!api) { return; }
    setLoading(true);
    setStatus(`loading ${label}…`);
    api.loadSoundFont(data, append);
  };

  const chooseOption = (index: number) => {
    setSelected(index);
    const opt = options[index];
    load(opt.url ?? bundledUrl, opt.label);
  };

  const chooseFile = async (file: File | undefined) => {
    if (!file) { return; }
    setSelected(-1);
    load(await file.arrayBuffer(), file.name);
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
            {selected < 0 && <option value={-1}>Your file</option>}
            {options.map((opt, i) => (
              <option key={i} value={i}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>
      )}
      {allowFile && (
        <label className={styles.fieldRow}>
          File:
          <input
            type="file"
            accept=".sf2,.sf3"
            onChange={(e) => {
              chooseFile(e.target.files?.[0]);
              e.target.value = '';
            }}
            disabled={loading}
          />
        </label>
      )}
      <span className={styles.badge}>{status}</span>
    </div>
  );
};

export const SoundFontSwitcher: React.FC<SoundFontSwitcherProps> = ({
  file,
  tex,
  options = DEFAULT_OPTIONS,
  allowFile = false,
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
          allowFile={allowFile}
          append={append}
          bundledUrl={bundledUrl}
        />
        <AlphaTabHost />
      </AlphaTabProvider>
    </div>
  );
};

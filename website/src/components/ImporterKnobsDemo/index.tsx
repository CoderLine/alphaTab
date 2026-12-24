import React, { useCallback, useEffect, useRef, useState } from "react";
import type * as alphaTab from "@coderline/alphatab";
import { AlphaTabHost, AlphaTabProvider, useAlphaTabApi } from "@coderline/alphatab-react";
import { useSiteAlphaTabSettings } from "@site/src/alphatab-settings";

const SOURCE_URL = "/files/features/ode-to-joy.gp5";
const ENCODINGS = ["windows-1252", "utf-8"] as const;
type Encoding = (typeof ENCODINGS)[number];

const IMPORTER_SETTINGS: alphaTab.json.SettingsJson = { importer: { beatTextAsLyrics: false } };

interface InnerProps {
  beatTextAsLyrics: boolean;
  setBeatTextAsLyrics: (v: boolean) => void;
  encoding: Encoding;
  setEncoding: (v: Encoding) => void;
}

const Inner: React.FC<InnerProps> = ({
  beatTextAsLyrics,
  setBeatTextAsLyrics,
  encoding,
  setEncoding,
}) => {
  const api = useAlphaTabApi();
  const bytesRef = useRef<Uint8Array | null>(null);

  const applyAndLoad = useCallback(
    (asLyrics: boolean, enc: Encoding) => {
      if (!api || !bytesRef.current) {
        return;
      }
      api.settings.importer.beatTextAsLyrics = asLyrics;
      api.settings.importer.gp3To5encoding = enc;
      api.updateSettings();
      // Clone the bytes so alphaTab always sees a fresh buffer.
      api.load(bytesRef.current.slice(), [0]);
    },
    [api],
  );

  // fetch once
  useEffect(() => {
    if (!api) {
      return;
    }
    let cancelled = false;
    fetch(SOURCE_URL)
      .then((r) => r.arrayBuffer())
      .then((buffer) => {
        if (!cancelled) {
          bytesRef.current = new Uint8Array(buffer);
          applyAndLoad(beatTextAsLyrics, encoding);
        }
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api]);

  const toggleLyrics = () => {
    const next = !beatTextAsLyrics;
    setBeatTextAsLyrics(next);
    applyAndLoad(next, encoding);
  };

  const onEncodingChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const next = e.target.value as Encoding;
    setEncoding(next);
    applyAndLoad(beatTextAsLyrics, next);
  };

  return (
    <>
      <div className="demo-controls">
        <label>
          <input
            type="checkbox"
            checked={beatTextAsLyrics}
            onChange={toggleLyrics}
          />
          Beat text as lyrics
        </label>

        <label>
          Encoding
          <select value={encoding} onChange={onEncodingChange}>
            {ENCODINGS.map((e) => (
              <option key={e} value={e}>
                {e}
              </option>
            ))}
          </select>
        </label>
      </div>
      <AlphaTabHost />
    </>
  );
};

export const ImporterKnobsDemo: React.FC = () => {
  const [beatTextAsLyrics, setBeatTextAsLyrics] = useState(false);
  const [encoding, setEncoding] = useState<Encoding>("windows-1252");
  const site = useSiteAlphaTabSettings({ settings: IMPORTER_SETTINGS });

  return (
    <AlphaTabProvider
      configureSettings={site.configureSettings}
      settings={site.settings}
    >
      <Inner
        beatTextAsLyrics={beatTextAsLyrics}
        setBeatTextAsLyrics={setBeatTextAsLyrics}
        encoding={encoding}
        setEncoding={setEncoding}
      />
    </AlphaTabProvider>
  );
};

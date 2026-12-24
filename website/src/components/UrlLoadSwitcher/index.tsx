import React, { useState } from "react";
import CodeBlock from "@theme/CodeBlock";
import { AlphaTabHost, AlphaTabProvider, useAlphaTabEventValue } from "@coderline/alphatab-react";
import { useSiteAlphaTabSettings } from "@site/src/alphatab-settings";
import { DemoChoice } from "@site/src/components/DemoChoice";

export interface UrlLoadSwitcherProps {
  showCode?: boolean;
}

const CHORDS_URL = "/files/features/Chords.gp5";
const RHYTHM_URL = "/files/features/Rhythm.gp5";

const SONGS: [string, string][] = [
  [CHORDS_URL, "Chord progression"],
  [RHYTHM_URL, "Rhythm groove"],
];

interface InnerProps {
  currentUrl: string;
  setCurrentUrl: (url: string) => void;
}

const Inner: React.FC<InnerProps> = ({ currentUrl, setCurrentUrl }) => {
  const score = useAlphaTabEventValue("scoreLoaded", (s) => s) ?? null;
  const meta = score
    ? {
        title: score.title || "(untitled)",
        artist: score.artist || "(unknown)",
      }
    : null;

  return (
    <>
      <div className="demo-controls">
        <DemoChoice label="Song" options={SONGS} value={currentUrl} onChange={setCurrentUrl} />
        <span>
          <code>{currentUrl}</code>
        </span>
        {meta && (
          <span>
            <strong>{meta.title}</strong> — {meta.artist}
          </span>
        )}
      </div>
      <AlphaTabHost />
    </>
  );
};

export const UrlLoadSwitcher: React.FC<UrlLoadSwitcherProps> = ({
  showCode = true,
}) => {
  const [currentUrl, setCurrentUrl] = useState(CHORDS_URL);
  const site = useSiteAlphaTabSettings();

  const code = `const api = new alphaTab.AlphaTabApi(container, {
  core: { file: '/scores/chords.gp5' },
});

document.getElementById('load-chords').addEventListener('click', () => {
  api.load('/scores/chords.gp5');
});
document.getElementById('load-rhythm').addEventListener('click', () => {
  api.load('/scores/rhythm.gp5');
});`;

  return (
    <div>
      <AlphaTabProvider
        file={currentUrl}
        configureSettings={site.configureSettings}
        settings={site.settings}
      >
        <Inner currentUrl={currentUrl} setCurrentUrl={setCurrentUrl} />
      </AlphaTabProvider>
      {showCode ? <CodeBlock language="js">{code}</CodeBlock> : null}
    </div>
  );
};

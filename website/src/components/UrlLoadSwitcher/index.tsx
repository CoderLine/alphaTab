import React, { useState } from "react";
import CodeBlock from "@theme/CodeBlock";
import { AlphaTabHost, AlphaTabProvider, useAlphaTabEventValue } from "@coderline/alphatab-react";
import { useSiteAlphaTabSettings } from "@site/src/alphatab-settings";
import { DemoChoice } from "@site/src/components/DemoChoice";

export interface UrlLoadSwitcherProps {
  showCode?: boolean;
}

const FUR_ELISE_URL = "/files/features/Piano.gpx";
const ODE_TO_JOY_URL = "/files/features/ode-to-joy.gp5";

const SONGS: [string, string][] = [
  [FUR_ELISE_URL, "Für Elise"],
  [ODE_TO_JOY_URL, "Ode to Joy"],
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
  const [currentUrl, setCurrentUrl] = useState(FUR_ELISE_URL);
  const site = useSiteAlphaTabSettings();

  const code = `const api = new alphaTab.AlphaTabApi(container, {
  core: { file: '/scores/fur-elise.gpx' },
});

document.getElementById('load-fur-elise').addEventListener('click', () => {
  api.load('/scores/fur-elise.gpx');
});
document.getElementById('load-ode-to-joy').addEventListener('click', () => {
  api.load('/scores/ode-to-joy.gp5');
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

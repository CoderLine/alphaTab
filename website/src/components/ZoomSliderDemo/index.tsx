import React, { useEffect, useState } from "react";
import CodeBlock from "@theme/CodeBlock";
import { AlphaTabHost, AlphaTabProvider } from "@coderline/alphatab-react";
import { useSiteAlphaTabSettings } from "@site/src/alphatab-settings";
import { FOLK_ARPEGGIO } from "@site/src/tex-riffs";

export interface ZoomSliderDemoProps {
  showCode?: boolean;
  file?: string;
  tex?: string;
}

// Default sample: Bach, WTC I Prelude in C major BWV 846 bars 5–8 —
// PD arpeggio-per-bar shape with strong chord context on every note.
// See src/tex-riffs.ts for pitch verification.
const DEFAULT_TEX = FOLK_ARPEGGIO;

export const ZoomSliderDemo: React.FC<ZoomSliderDemoProps> = ({
  showCode = true,
  file,
  tex,
}) => {
  const [scale, setScale] = useState(1.3);
  const [pendingScale, setPendingScale] = useState(1.3);
  const site = useSiteAlphaTabSettings({
    settings: { display: { scale } },
  });

  // Debounce: only apply zoom after the user pauses moving the slider.
  useEffect(() => {
    const handle = window.setTimeout(() => setScale(pendingScale), 200);
    return () => window.clearTimeout(handle);
  }, [pendingScale]);

  const code = `import * as alphaTab from '@coderline/alphatab';

const container = getAlphaTabContainer();
const api = new alphaTab.AlphaTabApi(container, {
  core: { file: '/scores/song.gp' },
  display: { scale: 1.0 },
});

const slider = document.getElementById('zoom');
slider.addEventListener('change', (event) => {
  api.settings.display.scale = Number(event.target.value);
  api.updateSettings();
  api.render();
});`;

  const texContent = file ? undefined : tex ?? DEFAULT_TEX;

  return (
    <div>
      <div className="demo-controls">
        <label>
          Zoom
          <input
            type="range"
            min={0.5}
            max={2.0}
            step={0.05}
            value={pendingScale}
            onChange={(e) => setPendingScale(Number(e.target.value))}
          />
          <span className="demo-value">{Math.round(pendingScale * 100)}%</span>
        </label>
      </div>
      <div
        style={{
          transition: "opacity 120ms ease",
          opacity: pendingScale === scale ? 1 : 0.6,
        }}
      >
        <AlphaTabProvider
          file={file}
          tex={texContent}
          configureSettings={site.configureSettings}
          settings={site.settings}
        >
          <AlphaTabHost />
        </AlphaTabProvider>
      </div>
      {showCode ? <CodeBlock language="js">{code}</CodeBlock> : null}
    </div>
  );
};

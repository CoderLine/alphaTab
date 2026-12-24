import React, { useState } from "react";
import CodeBlock from "@theme/CodeBlock";
import { AlphaTabHost, AlphaTabProvider } from "@coderline/alphatab-react";
import { useSiteAlphaTabSettings } from "@site/src/alphatab-settings";
import { BACH_PRELUDE_C_LONG } from "@site/src/tex-riffs";

export interface SpacingSlidersDemoProps {
  showCode?: boolean;
  file?: string;
  tex?: string;
}

// Default sample: Bach WTC I Prelude in C bars 1–12 (PD). 12 bars gives
// enough content for spacing/stretch slider changes to have visible effect.
const DEFAULT_TEX = BACH_PRELUDE_C_LONG;

export const SpacingSlidersDemo: React.FC<SpacingSlidersDemoProps> = ({
  showCode = true,
  file,
  tex,
}) => {
  const texContent = file ? undefined : tex ?? DEFAULT_TEX;
  const [stretchForce, setStretchForce] = useState(1.2);
  const [spacingRatio, setSpacingRatio] = useState(1.5);
  const [lastSystemFillThreshold, setLastSystemFillThreshold] = useState(0.5);
  const site = useSiteAlphaTabSettings({
    settings: {
      display: {
        stretchForce,
        spacingRatio,
        lastSystemFillThreshold,
      },
    },
  });

  const code = `import * as alphaTab from '@coderline/alphatab';

const container = getAlphaTabContainer();
const api = new alphaTab.AlphaTabApi(container, {
  core: { file: '/scores/song.gp' },
  display: {
    stretchForce: ${stretchForce.toFixed(2)},
    spacingRatio: ${spacingRatio.toFixed(2)},
    lastSystemFillThreshold: ${lastSystemFillThreshold.toFixed(2)},
  },
});`;

  return (
    <div>
      <div className="demo-controls">
        <label>
          stretchForce
          <input
            type="range"
            min={0.5}
            max={2.5}
            step={0.05}
            value={stretchForce}
            onChange={(e) => setStretchForce(e.target.valueAsNumber)}
          />
          <span className="demo-value">{stretchForce.toFixed(2)}</span>
        </label>
        <label>
          spacingRatio
          <input
            type="range"
            min={1.2}
            max={2}
            step={0.02}
            value={spacingRatio}
            onChange={(e) => setSpacingRatio(e.target.valueAsNumber)}
          />
          <span className="demo-value">{spacingRatio.toFixed(2)}</span>
        </label>
        <label>
          lastSystemFillThreshold
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={lastSystemFillThreshold}
            onChange={(e) => setLastSystemFillThreshold(e.target.valueAsNumber)}
          />
          <span className="demo-value">{lastSystemFillThreshold.toFixed(2)}</span>
        </label>
      </div>
      <AlphaTabProvider
        file={file}
        tex={texContent}
        configureSettings={site.configureSettings}
        settings={site.settings}
      >
        <AlphaTabHost />
      </AlphaTabProvider>
      {showCode ? <CodeBlock language="js">{code}</CodeBlock> : null}
    </div>
  );
};

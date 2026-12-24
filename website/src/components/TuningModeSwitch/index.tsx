import React, { useEffect, useState } from "react";
import * as alphaTab from "@coderline/alphatab";
import {
  AlphaTabHost,
  AlphaTabProvider,
  useAlphaTabApi,
  useAlphaTabEvent,
} from '@coderline/alphatab-react';
import CodeBlock from "@theme/CodeBlock";
import { useSiteAlphaTabSettings } from '@site/src/alphatab-settings';
import { DemoChoice } from '@site/src/components/DemoChoice';

type ModeName = "Score" | "Staff";

const MODES: [ModeName, string][] = [
  ["Score", "Score (block above)"],
  ["Staff", "Staff (next to lines)"],
];

export interface TuningModeSwitchProps {
  showCode?: boolean;
}

function ApplyTuning({
  mode,
  hidden,
}: {
  mode: ModeName;
  hidden: boolean;
}) {
  const api = useAlphaTabApi();
  const apply = (score: alphaTab.model.Score) => {
    const s = score.stylesheet;
    s.globalDisplayTuning = !hidden;
    s.tuningDisplayMode = alphaTab.model.TuningDisplayMode[mode];
  };
  useAlphaTabEvent(
    "scoreLoaded",
    (score: alphaTab.model.Score) => {
      apply(score);
    }
  );
  useEffect(() => {
    if (api && api.score) {
      apply(api.score);
      api.render();
    }
  }, [mode, hidden, api]);
  return null;
}

export const TuningModeSwitch: React.FC<TuningModeSwitchProps> = ({
  showCode = true,
}) => {
  const [mode, setMode] = useState<ModeName>("Score");
  const [hidden, setHidden] = useState(false);
  const site = useSiteAlphaTabSettings({
    settings: { display: { barCount: 12 } },
  });

  const code = `api.scoreLoaded.on((score) => {
  score.stylesheet.globalDisplayTuning = ${!hidden};
  score.stylesheet.tuningDisplayMode =
    alphaTab.model.TuningDisplayMode.${mode};
  api.render();
});`;

  return (
    <div>
      <div className="demo-controls">
        <DemoChoice label="Tuning" options={MODES} value={mode} onChange={setMode} />
        <label>
          <input
            type="checkbox"
            checked={hidden}
            onChange={(e) => setHidden(e.target.checked)}
          />
          Hide tuning globally
        </label>
      </div>
      <AlphaTabProvider
        file="/files/features/Tuning.gp5"
        configureSettings={site.configureSettings}
        settings={site.settings}
      >
        <ApplyTuning mode={mode} hidden={hidden} />
        <AlphaTabHost />
      </AlphaTabProvider>
      {showCode ? <CodeBlock language="js">{code}</CodeBlock> : null}
    </div>
  );
};

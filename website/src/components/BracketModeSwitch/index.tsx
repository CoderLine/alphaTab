import React, { useEffect, useState } from "react";
import * as alphaTab from "@coderline/alphatab";
import { AlphaTabHost, AlphaTabProvider, useAlphaTabApi, useAlphaTabEvent } from "@coderline/alphatab-react";
import CodeBlock from "@theme/CodeBlock";
import { useSiteAlphaTabSettings } from "@site/src/alphatab-settings";
import { DemoChoice } from "@site/src/components/DemoChoice";

type ModeName = "NoBrackets" | "GroupStaves" | "GroupSimilarInstruments";

const MODES: [ModeName, string][] = [
  ["NoBrackets", "NoBrackets"],
  ["GroupStaves", "GroupStaves"],
  ["GroupSimilarInstruments", "GroupSimilarInstruments"],
];

export interface BracketModeSwitchProps {
  showCode?: boolean;
}

import { MULTI_TRACK_ENSEMBLE } from "@site/src/tex-riffs";

// Default sample: Pachelbel Canon in D 8-bar ensemble (PD, see tex-riffs.ts).
const DEMO_TEX = MULTI_TRACK_ENSEMBLE;

function ApplyBracketMode({ mode }: { mode: ModeName }) {
  const api = useAlphaTabApi();
  useAlphaTabEvent(
    "scoreLoaded",
    (score: alphaTab.model.Score) => {
      score.stylesheet.bracketExtendMode = alphaTab.model.BracketExtendMode[mode];
    }
  );
  useEffect(() => {
    if (api && api.score) {
      api.score.stylesheet.bracketExtendMode =
        alphaTab.model.BracketExtendMode[mode];
      api.render();
    }
  }, [mode, api]);
  return null;
}

export const BracketModeSwitch: React.FC<BracketModeSwitchProps> = ({
  showCode = true,
}) => {
  const [mode, setMode] = useState<ModeName>("GroupStaves");
  const site = useSiteAlphaTabSettings();

  const code = `api.scoreLoaded.on((score) => {
  score.stylesheet.bracketExtendMode =
    alphaTab.model.BracketExtendMode.${mode};
  api.render();
});`;

  return (
    <div>
      <div className="demo-controls">
        <DemoChoice label="Brackets" options={MODES} value={mode} onChange={setMode} />
      </div>
      <AlphaTabProvider
        tex={DEMO_TEX}
        tracks="all"
        configureSettings={site.configureSettings}
        settings={site.settings}
      >
        <ApplyBracketMode mode={mode} />
        <AlphaTabHost />
      </AlphaTabProvider>
      {showCode ? <CodeBlock language="js">{code}</CodeBlock> : null}
    </div>
  );
};

import React, { useEffect, useState } from "react";
import type * as alphaTab from "@coderline/alphatab";
import { AlphaTabHost, AlphaTabProvider, useAlphaTabApi, useAlphaTabEvent } from "@coderline/alphatab-react";
import CodeBlock from "@theme/CodeBlock";
import { useSiteAlphaTabSettings } from "@site/src/alphatab-settings";
import { DemoChoice } from "@site/src/components/DemoChoice";

type Placement = "Top" | "Inline";

const PLACEMENTS: [Placement, string][] = [
  ["Top", "On top"],
  ["Inline", "Inline"],
];

export interface ChordDiagramLayoutSwitchProps {
  showCode?: boolean;
}

const BAR_COUNT_SETTINGS: alphaTab.json.SettingsJson = { display: { barCount: 12 } };

function ApplyPlacement({ placement }: { placement: Placement }) {
  const api = useAlphaTabApi();
  const apply = (score: alphaTab.model.Score, p: Placement) => {
    score.stylesheet.globalDisplayChordDiagramsOnTop = p === "Top";
    score.stylesheet.globalDisplayChordDiagramsInScore = p === "Inline";
  };
  useAlphaTabEvent(
    "scoreLoaded",
    (score: alphaTab.model.Score) => {
      apply(score, placement);
    }
  );
  useEffect(() => {
    if (api && api.score) {
      apply(api.score, placement);
      api.render();
    }
  }, [placement, api]);
  return null;
}

export const ChordDiagramLayoutSwitch: React.FC<
  ChordDiagramLayoutSwitchProps
> = ({ showCode = true }) => {
  const [placement, setPlacement] = useState<Placement>("Top");
  const site = useSiteAlphaTabSettings({ settings: BAR_COUNT_SETTINGS });

  const code = `api.scoreLoaded.on((score) => {
  score.stylesheet.globalDisplayChordDiagramsOnTop = ${placement === "Top"};
  score.stylesheet.globalDisplayChordDiagramsInScore = ${placement === "Inline"};
  api.render();
});`;

  return (
    <div>
      <div className="demo-controls">
        <DemoChoice label="Chord diagrams" options={PLACEMENTS} value={placement} onChange={setPlacement} />
      </div>
      <AlphaTabProvider
        file="/files/features/Chords.gp5"
        configureSettings={site.configureSettings}
        settings={site.settings}
      >
        <ApplyPlacement placement={placement} />
        <AlphaTabHost />
      </AlphaTabProvider>
      {showCode ? <CodeBlock language="js">{code}</CodeBlock> : null}
    </div>
  );
};

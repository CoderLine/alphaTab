import React, { useState } from "react";
import {
  AlphaTabHost,
  AlphaTabProvider,
} from "@coderline/alphatab-react";
import CodeBlock from "@theme/CodeBlock";
import { useSiteAlphaTabSettings } from "@site/src/alphatab-settings";
import { DemoChoice } from "@site/src/components/DemoChoice";
import { DemoPlayButton } from "@site/src/components/DemoPlayButton";

type ThemeKey = "default" | "blue" | "orange" | "dark";

interface Theme {
  label: string;
  css: string;
}

const themes: Record<ThemeKey, Theme> = {
  default: {
    label: "Reset",
    css: `.player-cursor-demo .at-cursor-bar {
  background: rgba(255, 242, 0, 0.25);
}
.player-cursor-demo .at-cursor-beat {
  background: rgba(64, 64, 255, 0.75);
}
.player-cursor-demo .at-highlight * {
  fill: #0078ff;
  stroke: #0078ff;
}`,
  },
  blue: {
    label: "Blue",
    css: `.player-cursor-demo .at-cursor-bar {
  background: rgba(33, 150, 243, 0.15);
}
.player-cursor-demo .at-cursor-beat {
  background: rgba(13, 71, 161, 0.9);
}
.player-cursor-demo .at-highlight * {
  fill: #1976d2;
  stroke: #1976d2;
}`,
  },
  orange: {
    label: "Orange",
    css: `.player-cursor-demo .at-cursor-bar {
  background: rgba(255, 152, 0, 0.2);
}
.player-cursor-demo .at-cursor-beat {
  background: rgba(230, 74, 25, 0.9);
}
.player-cursor-demo .at-highlight * {
  fill: #e64a19;
  stroke: #e64a19;
}`,
  },
  dark: {
    label: "Dark",
    css: `.player-cursor-demo .at-cursor-bar {
  background: rgba(97, 97, 97, 0.35);
}
.player-cursor-demo .at-cursor-beat {
  background: rgba(224, 224, 224, 0.95);
}
.player-cursor-demo .at-highlight * {
  fill: #ffca28;
  stroke: #ffca28;
}`,
  },
};

const THEME_OPTIONS = (Object.keys(themes) as ThemeKey[]).map((k) => [k, themes[k].label] as const);

export interface PlayerCursorStylingDemoProps {
  showCode?: boolean;
}

export const PlayerCursorStylingDemo: React.FC<
  PlayerCursorStylingDemoProps
> = ({ showCode = true }) => {
  const [themeKey, setThemeKey] = useState<ThemeKey>("default");
  const site = useSiteAlphaTabSettings({ player: true });

  const activeCss = themes[themeKey].css;

  return (
    <div className="player-cursor-demo">
      <style>{activeCss}</style>
      <AlphaTabProvider
        file="/files/features/Chords.gp5"
        configureSettings={site.configureSettings}
        settings={site.settings}
      >
        <div className="demo-controls">
          <DemoPlayButton />
          <DemoChoice label="Style" options={THEME_OPTIONS} value={themeKey} onChange={setThemeKey} />
        </div>
        <AlphaTabHost />
      </AlphaTabProvider>
      {showCode ? <CodeBlock language="css">{activeCss}</CodeBlock> : null}
    </div>
  );
};

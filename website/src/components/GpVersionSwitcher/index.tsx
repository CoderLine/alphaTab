import React, { useState } from "react";
import CodeBlock from "@theme/CodeBlock";
import { AlphaTabHost, AlphaTabProvider, useAlphaTabEventValue } from "@coderline/alphatab-react";
import { useSiteAlphaTabSettings } from "@site/src/alphatab-settings";
import { DemoChoice } from "@site/src/components/DemoChoice";

export interface GpVersionSwitcherProps {
  showCode?: boolean;
}

interface Variant {
  key: string;
  label: string;
  file: string;
  badge: string;
}

const VARIANTS: Variant[] = [
  {
    key: "gp3-5",
    label: "GP3-5",
    file: "/files/features/Bends.gp5",
    badge: "binary stream (.gp5)",
  },
  {
    key: "gp6",
    label: "GP6 (.gpx)",
    file: "/files/features/Piano.gpx",
    badge: "custom container (.gpx)",
  },
  {
    key: "gp7-8",
    label: "GP7/8 (.gp)",
    file: "/files/features/Chords.gp5",
    badge: "ZIP archive (.gp)",
  },
];

const INITIAL_VARIANT = VARIANTS[2];

interface InnerProps {
  active: Variant;
  setActive: (v: Variant) => void;
}

const Inner: React.FC<InnerProps> = ({ active, setActive }) => {
  const loadedTitle =
    useAlphaTabEventValue("scoreLoaded", (score) => score.title || "(untitled)") ?? null;

  const pick = (v: Variant) => {
    if (v.key === active.key) {
      return;
    }
    setActive(v);
  };

  return (
    <>
      <div className="demo-controls">
        <DemoChoice
          label="File"
          options={VARIANTS.map((v) => [v.key, v.label] as const)}
          value={active.key}
          onChange={(key) => pick(VARIANTS.find((v) => v.key === key)!)}
        />
        <span className="demo-value">{active.badge}</span>
        {loadedTitle && (
          <span>
            Loaded: <strong>{loadedTitle}</strong>
          </span>
        )}
      </div>
      <AlphaTabHost />
    </>
  );
};

export const GpVersionSwitcher: React.FC<GpVersionSwitcherProps> = ({
  showCode = true,
}) => {
  const [active, setActive] = useState<Variant>(INITIAL_VARIANT);
  const site = useSiteAlphaTabSettings();

  const code = `const api = new alphaTab.AlphaTabApi(container, {
  core: { file: '/scores/song.gp' }, // GP7/8 ZIP archive
});

// One call site, any version — alphaTab sniffs the bytes.
api.load('/scores/older.gp5');   // GP3-5 binary
api.load('/scores/legacy.gpx');  // GP6 container
api.load('/scores/newer.gp');    // GP7/8 ZIP`;

  return (
    <div>
      <AlphaTabProvider
        file={active.file}
        configureSettings={site.configureSettings}
        settings={site.settings}
      >
        <Inner active={active} setActive={setActive} />
      </AlphaTabProvider>
      {showCode ? <CodeBlock language="js">{code}</CodeBlock> : null}
    </div>
  );
};

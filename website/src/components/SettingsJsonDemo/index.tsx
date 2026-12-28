import React, { useCallback, useEffect, useState } from "react";
import * as alphaTab from "@coderline/alphatab";
import {
  AlphaTabHost,
  AlphaTabProvider,
  useAlphaTabApi,
  useAlphaTabEvent,
} from '@coderline/alphatab-react';
import CodeBlock from "@theme/CodeBlock";
import { useSiteAlphaTabSettings } from '@site/src/alphatab-settings';

export interface SettingsJsonDemoProps {
  showCode?: boolean;
}

const codeSample = `import * as alphaTab from '@coderline/alphatab';

const container = getAlphaTabContainer();
const api = new alphaTab.AlphaTabApi(container, {
  core: { file: '/scores/chords.gp' },
  display: { scale: 1.0 },
});

function refreshJson() {
  document.querySelector('#settings-json').value =
    alphaTab.model.JsonConverter.settingsToJson(api.settings);
}

// Serialize on every knob change
document.querySelector('#layout-mode').addEventListener('change', (e) => {
  api.settings.display.layoutMode = Number(e.target.value);
  api.updateSettings();
  api.render();
  refreshJson();
});

// Round-trip: parse the textarea and re-apply
document.querySelector('#reset').addEventListener('click', () => {
  const text = document.querySelector('#settings-json').value;
  const restored = alphaTab.model.JsonConverter.jsonToSettings(text);
  api.settings = restored;
  api.updateSettings();
  api.render();
});`;

const layoutModeOptions: { label: string; value: alphaTab.LayoutMode }[] = [
  { label: "Page", value: alphaTab.LayoutMode.Page },
  { label: "Horizontal", value: alphaTab.LayoutMode.Horizontal },
  { label: "Parchment", value: alphaTab.LayoutMode.Parchment },
];

const SettingsJsonInner: React.FC = () => {
  const api = useAlphaTabApi();

  const [layoutMode, setLayoutMode] = useState<alphaTab.LayoutMode>(alphaTab.LayoutMode.Page);
  const [scale, setScale] = useState<number>(1.0);
  const [json, setJson] = useState<string>("");
  const [copyStatus, setCopyStatus] = useState<string>();

  const refreshJson = useCallback(
    (current: alphaTab.AlphaTabApi) => {
      try {
        setJson(alphaTab.model.JsonConverter.settingsToJson(current.settings));
      } catch (e) {
        console.error("Could not serialize settings", e);
      }
    },
    [],
  );

  // Initial render of the JSON blob once the api is ready.
  useAlphaTabEvent("scoreLoaded", () => {
    if (api) {
      refreshJson(api);
    }
  });

  useEffect(() => {
    if (!api) {
      return;
    }
    api.settings.display.layoutMode = layoutMode;
    api.settings.display.scale = scale;
    api.updateSettings();
    api.render();
    refreshJson(api);
  }, [api, layoutMode, scale, refreshJson]);

  function resetFromJson() {
    if (!api) {
      return;
    }
    try {
      const restored = alphaTab.model.JsonConverter.jsonToSettings(json);
      api.settings = restored;
      api.updateSettings();
      api.render();
      setLayoutMode(restored.display.layoutMode);
      setScale(restored.display.scale);
      refreshJson(api);
    } catch (e) {
      console.error("Could not parse settings JSON", e);
      alert(
        "Could not parse the settings JSON, check the browser logs for details",
      );
    }
  }

  async function copyToClipboard() {
    if (!json) {
      return;
    }
    try {
      await navigator.clipboard.writeText(json);
      setCopyStatus("Copied");
      window.setTimeout(() => setCopyStatus(undefined), 1500);
    } catch (e) {
      console.error("Clipboard write failed", e);
      setCopyStatus("Copy failed");
    }
  }


  return (
    <>
      <div className="demo-controls">
        <label>
          Layout mode
          <select value={layoutMode} onChange={(e) => setLayoutMode(Number(e.target.value))}>
            {layoutModeOptions.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Scale
          <input
            type="range"
            min={0.5}
            max={2.0}
            step={0.05}
            value={scale}
            onChange={(e) => setScale(Number(e.target.value))}
          />
          <span className="demo-value">{Math.round(scale * 100)}%</span>
        </label>
      </div>
      <AlphaTabHost />
      <div className="demo-controls">
        <button
          className="button button--secondary"
          onClick={copyToClipboard}
          type="button"
          disabled={!json}
        >
          Copy to clipboard
        </button>
        <button
          className="button button--primary"
          onClick={resetFromJson}
          type="button"
          disabled={!json}
        >
          Reset settings from JSON
        </button>
        {copyStatus && (
          <span>
            {copyStatus}
          </span>
        )}
        <textarea
          value={json}
          onChange={(e) => setJson(e.target.value)}
          rows={16}
          spellCheck={false}
          placeholder="Live settings JSON will appear here."
        />
      </div>
    </>
  );
};

export const SettingsJsonDemo: React.FC<SettingsJsonDemoProps> = ({
  showCode = true,
}) => {
  const site = useSiteAlphaTabSettings({
    settings: { display: { scale: 1.0 } },
  });
  return (
    <div>
      <AlphaTabProvider
        file="/files/features/Chords.gp5"
        configureSettings={site.configureSettings}
        settings={site.settings}
      >
        <SettingsJsonInner />
      </AlphaTabProvider>
      {showCode ? <CodeBlock language="js">{codeSample}</CodeBlock> : null}
    </div>
  );
};

import React, { useEffect, useRef, useState } from "react";
import CodeBlock from "@theme/CodeBlock";
import * as alphaTab from "@coderline/alphatab";
import { AlphaTabHost, AlphaTabProvider, useAlphaTabEvent } from "@coderline/alphatab-react";
import { useSiteAlphaTabSettings } from "@site/src/alphatab-settings";
import { DemoPlayButton } from "@site/src/components/DemoPlayButton";
import * as Riffs from "@site/src/tex-riffs";
import styles from "./styles.module.scss";

export interface AlphaTexLivePreviewProps {
  showCode?: boolean;
  /** The alphaTex the editor starts with and returns to on reset. */
  initialTex?: string;
  /** The tracks to render: track indexes or `'all'`; the first track when omitted. */
  tracks?: number | number[] | "all";
}

const DEFAULT_TEX = Riffs.STEADY_PULSE;
const MIN_ROWS = 8;

interface ListedDiagnostic {
  key: string;
  text: string;
  isError: boolean;
}

function diagnosticsOf(error: Error): ListedDiagnostic[] | null {
  const withDiagnostics =
    error instanceof alphaTab.importer.AlphaTexErrorWithDiagnostics
      ? error
      : error.cause instanceof alphaTab.importer.AlphaTexErrorWithDiagnostics
        ? error.cause
        : null;
  if (!withDiagnostics) {
    // The API reports other failures (e.g. a SoundFont download) through the same event.
    return error instanceof alphaTab.importer.UnsupportedFormatError
      ? [{ key: "format", text: error.message, isError: true }]
      : null;
  }
  const severity = alphaTab.importer.alphaTex.AlphaTexDiagnosticsSeverity;
  return Array.from(withDiagnostics.iterateDiagnostics())
    .filter((d) => d.severity !== severity.Hint)
    .map((d, i) => {
      const code = `AT${String(d.code).padStart(3, "0")}`;
      const location = d.start ? ` (line ${d.start.line}, column ${d.start.col})` : "";
      return { key: `${i}`, text: `${code}${location}: ${d.message}`, isError: d.severity === severity.Error };
    });
}

/** Lists the diagnostics of the last source that failed to load; empty once a source loads. */
const TexDiagnostics: React.FC = () => {
  const [diagnostics, setDiagnostics] = useState<ListedDiagnostic[]>([]);
  useAlphaTabEvent("error", (e) => {
    const listed = diagnosticsOf(e);
    if (listed) {
      setDiagnostics(listed);
    }
  });
  useAlphaTabEvent("scoreLoaded", () => setDiagnostics([]));

  if (diagnostics.length === 0) {
    return null;
  }
  return (
    <div className={styles.diagnostics} role="status">
      <p className={styles.diagnosticsTitle}>
        The alphaTex has errors. The music sheet shows the last version that loaded.
      </p>
      <ul>
        {diagnostics.map((d) => (
          <li key={d.key} className={d.isError ? undefined : styles.warning}>
            {d.text}
          </li>
        ))}
      </ul>
    </div>
  );
};

export const AlphaTexLivePreview: React.FC<AlphaTexLivePreviewProps> = ({
  showCode = true,
  initialTex = DEFAULT_TEX,
  tracks,
}) => {
  const [text, setText] = useState(initialTex);
  const [renderedTex, setRenderedTex] = useState(initialTex);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const site = useSiteAlphaTabSettings({ player: true });
  const rows = Math.max(MIN_ROWS, initialTex.split("\n").length);

  const onChange = (value: string) => {
    setText(value);
    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
    }
    debounceRef.current = setTimeout(() => setRenderedTex(value), 200);
  };

  const onReset = () => {
    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
    }
    setText(initialTex);
    setRenderedTex(initialTex);
  };

  useEffect(() => {
    return () => {
      if (debounceRef.current) {
        clearTimeout(debounceRef.current);
      }
    };
  }, []);

  const code = `const api = new alphaTab.AlphaTabApi(container, {});
api.tex(\`
  \\\\title "Live alphaTex preview"
  \\\\tempo 120
  .
  :8 3.3 5.3 7.3 8.3
\`);

document.getElementById('tex-input').addEventListener('input', (e) => {
  api.tex(e.target.value);
});`;

  return (
    <div className={styles.demo}>
      <AlphaTabProvider
        tex={renderedTex}
        tracks={tracks}
        configureSettings={site.configureSettings}
        settings={site.settings}
      >
        <textarea
          className={styles.editor}
          value={text}
          rows={rows}
          spellCheck={false}
          aria-label="alphaTex source"
          onChange={(e) => onChange(e.target.value)}
        />
        <TexDiagnostics />
        <div className={styles.actions}>
          <DemoPlayButton />
          <button
            type="button"
            className="button button--secondary button--sm"
            onClick={onReset}
            disabled={text === initialTex}
          >
            Reset
          </button>
        </div>
        <AlphaTabHost />
      </AlphaTabProvider>
      {showCode ? <CodeBlock language="js">{code}</CodeBlock> : null}
    </div>
  );
};

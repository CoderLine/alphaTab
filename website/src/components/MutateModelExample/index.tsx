import type React from "react";
import { useState } from "react";
import * as alphaTab from "@coderline/alphatab";
import {
  AlphaTabHost,
  AlphaTabProvider,
  useAlphaTabApi,
  useAlphaTabEvent,
} from '@coderline/alphatab-react';
import { useSiteAlphaTabSettings } from '@site/src/alphatab-settings';
import { DemoPlayButton } from '@site/src/components/DemoPlayButton';

const LICK = `\\title "Blues lick"
\\tempo 80
.
:8 5.4{dy mp} 7.4 5.3 7.3{b (0 4)} :4 5.3{v} :8 7.4 5.4 |
5.3 7.3 5.2 8.2{b (0 4)} :4 5.1{v} :8 8.2 5.2 |
8.2{b (0 4 4 0)} 5.2 7.3 5.3 :4 7.3{b (0 4)} :8 5.3 7.4 |
:2 5.4{v} 7.4{v}`;

function* beatsOf(score: alphaTab.model.Score): Generator<alphaTab.model.Beat> {
  for (const track of score.tracks) {
    for (const staff of track.staves) {
      for (const bar of staff.bars) {
        for (const voice of bar.voices) {
          yield* voice.beats;
        }
      }
    }
  }
}

function removeBendsAndVibratos(beat: alphaTab.model.Beat) {
  for (const note of beat.notes) {
    note.bendPoints = null;
    note.vibrato = alphaTab.model.VibratoType.None;
  }
}

function transposeUp(beat: alphaTab.model.Beat) {
  for (const note of beat.notes) {
    note.fret += 2;
  }
}

function playLouder(beat: alphaTab.model.Beat) {
  beat.dynamics = Math.min(alphaTab.model.DynamicValue.FFF, beat.dynamics + 1);
}

const MutateModelInner: React.FC = () => {
  const api = useAlphaTabApi();
  const [ready, setReady] = useState(false);

  useAlphaTabEvent("scoreLoaded", () => {
    setReady(true);
  });

  const changeBeats = (change: (beat: alphaTab.model.Beat) => void) => {
    if (!api?.score) { return; }
    for (const beat of beatsOf(api.score)) {
      change(beat);
    }
    api.score.finish(api.settings);
    api.render();
    api.loadMidiForScore();
  };

  return (
    <>
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: "0.5rem",
          marginBottom: "1rem",
        }}
      >
        <DemoPlayButton />
        <button
          type="button"
          className="button button--primary"
          onClick={() => changeBeats(removeBendsAndVibratos)}
          disabled={!ready}
        >
          Remove bends and vibratos
        </button>
        <button
          type="button"
          className="button button--primary"
          onClick={() => changeBeats(transposeUp)}
          disabled={!ready}
        >
          Two frets up
        </button>
        <button
          type="button"
          className="button button--primary"
          onClick={() => changeBeats(playLouder)}
          disabled={!ready}
        >
          Play louder
        </button>
        <button
          type="button"
          className="button button--secondary"
          onClick={() => api?.tex(LICK)}
          disabled={!ready}
        >
          Reset
        </button>
      </div>
      <p
        style={{
          fontSize: "0.9rem",
          opacity: 0.75,
          marginBottom: "0.75rem",
        }}
      >
        Each button changes the notes of the loaded score. Play it to hear the change.
      </p>
      <AlphaTabHost />
    </>
  );
};

export const MutateModelExample: React.FC = () => {
  const site = useSiteAlphaTabSettings({ player: true });
  return (
    <div>
      <AlphaTabProvider
        tex={LICK}
        configureSettings={site.configureSettings}
        settings={site.settings}
      >
        <MutateModelInner />
      </AlphaTabProvider>
    </div>
  );
};

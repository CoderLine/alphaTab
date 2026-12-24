'use client';

import type React from 'react';
import { useEffect, useState } from 'react';
import * as alphaTab from '@coderline/alphatab';
import { AlphaTabHost, AlphaTabProvider, useAlphaTabApi, useAlphaTabEvent } from '@coderline/alphatab-react';
import { useSiteAlphaTabSettings } from '@site/src/alphatab-settings';
import { TransportBar } from '@site/src/components/PlaySync/TransportControls';
import { SONG } from './song';
import clsx from 'clsx';
import styles from './styles.module.scss';

const SETTINGS: alphaTab.json.SettingsJson = {
    player: { playerMode: 'EnabledBackingTrackWithSynthesizer' }
};

const muteRecordedTracks = (api: alphaTab.AlphaTabApi, mute: boolean) => {
    const tracks = api.score?.tracks.filter(t => SONG.recordedTracks.includes(t.name)) ?? [];
    api.changeTrackMute(tracks, mute);
};

interface SourceProps {
    name: string;
    isOn: boolean;
    parts: string[];
    onChange: (isOn: boolean) => void;
}

/** A switch for the recording or the synthesizer and the parts it plays at the moment. */
const Source: React.FC<SourceProps> = ({ name, isOn, parts, onChange }) => (
    <div className={styles.source}>
        <label>
            <input type="checkbox" checked={isOn} onChange={e => onChange(e.target.checked)} />
            {name}
        </label>
        <span className={isOn ? undefined : styles.off}>{isOn ? parts.join(', ') : 'off'}</span>
    </div>
);

const Controls: React.FC<{ recording: Uint8Array }> = ({ recording }) => {
    const api = useAlphaTabApi();
    const [isRecordingOn, setIsRecordingOn] = useState(true);
    const [isSynthesizerOn, setIsSynthesizerOn] = useState(true);
    const [balance, setBalance] = useState(SONG.balance);

    useAlphaTabEvent('scoreLoaded', score => {
        score.backingTrack = new alphaTab.model.BackingTrack();
        score.backingTrack.rawAudioFile = recording;
        score.applyFlatSyncPoints(SONG.syncPoints);
        if (api) { muteRecordedTracks(api, isRecordingOn); }
    });

    useEffect(() => {
        if (api) {
            api.isMediaEnabled = isRecordingOn;
            muteRecordedTracks(api, isRecordingOn);
        }
    }, [api, isRecordingOn]);

    useEffect(() => {
        if (api) { api.isSynthesizerEnabled = isSynthesizerOn; }
    }, [api, isSynthesizerOn]);

    useEffect(() => {
        if (api) {
            api.mediaVolume = 1 - balance;
            api.synthesizerVolume = 3 * balance;
        }
    }, [api, balance]);

    return (
        <div className={clsx('demo-controls', styles.controls)}>
            <Source name="Recording" isOn={isRecordingOn} parts={SONG.recordedTracks} onChange={setIsRecordingOn} />
            <Source
                name="Synthesizer"
                isOn={isSynthesizerOn}
                parts={isRecordingOn ? SONG.synthesizerTracks : [...SONG.synthesizerTracks, ...SONG.recordedTracks]}
                onChange={setIsSynthesizerOn}
            />
            <label>
                Recording
                <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={balance}
                    aria-label="Balance between recording and synthesizer"
                    onChange={e => setBalance(e.target.valueAsNumber)}
                />
                Synthesizer
            </label>
        </div>
    );
};

/** A recording without the melody and the synthesizer, which plays the missing tracks, with a switch for each. */
export const SynthesizerWithRecordingDemo: React.FC = () => {
    const site = useSiteAlphaTabSettings({ player: true, settings: SETTINGS });
    const [recording, setRecording] = useState<Uint8Array | null>(null);
    const [hasFailed, setHasFailed] = useState(false);

    useEffect(() => {
        const abort = new AbortController();
        fetch(SONG.recording, { signal: abort.signal })
            .then(response => {
                if (!response.ok) { throw new Error(`${SONG.recording}: ${response.status}`); }
                return response.arrayBuffer();
            })
            .then(buffer => setRecording(new Uint8Array(buffer)))
            .catch(e => {
                if (abort.signal.aborted) { return; }
                console.error(e);
                setHasFailed(true);
            });
        return () => abort.abort();
    }, []);

    if (!recording) {
        return <p>{hasFailed ? 'The recording could not be loaded.' : 'Loading the recording…'}</p>;
    }
    return (
        <AlphaTabProvider file={SONG.score} configureSettings={site.configureSettings} settings={site.settings}>
            <TransportBar />
            <Controls recording={recording} />
            <AlphaTabHost />
        </AlphaTabProvider>
    );
};

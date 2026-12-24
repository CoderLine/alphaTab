'use client';

import type React from 'react';
import { useEffect, useState } from 'react';
import type * as alphaTab from '@coderline/alphatab';
import { AlphaTabHost, AlphaTabProvider, useAlphaTabApi, useAlphaTabEvent } from '@coderline/alphatab-react';
import { useSiteAlphaTabSettings } from '@site/src/alphatab-settings';
import { TransportBar } from '@site/src/components/PlaySync/TransportControls';
import styles from './styles.module.scss';

const SETTINGS: alphaTab.json.SettingsJson = {
    player: { playerMode: 'EnabledBackingTrackWithSynthesizer' }
};

type Part = 'guitar' | 'band' | 'click';

const applyPart = (api: alphaTab.AlphaTabApi, part: Part) => {
    const tracks = api.score?.tracks ?? [];
    api.changeTrackMute(tracks, part === 'click');
    api.changeTrackSolo(tracks, false);
    if (part === 'guitar') {
        api.changeTrackSolo(tracks.slice(0, 1), true);
    }
    api.metronomeVolume = part === 'click' ? 1 : 0;
};

const Controls: React.FC = () => {
    const api = useAlphaTabApi();
    const [isRecordingOn, setIsRecordingOn] = useState(true);
    const [isSynthesizerOn, setIsSynthesizerOn] = useState(true);
    const [part, setPart] = useState<Part>('guitar');
    const [balance, setBalance] = useState(0.75);

    useEffect(() => {
        if (api) { api.isMediaEnabled = isRecordingOn; }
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

    useEffect(() => {
        if (api) { applyPart(api, part); }
    }, [api, part]);

    useAlphaTabEvent('scoreLoaded', () => {
        if (api) { applyPart(api, part); }
    });

    return (
        <div className={styles.controls}>
            <label>
                <input
                    type="checkbox"
                    checked={isRecordingOn}
                    onChange={e => setIsRecordingOn(e.target.checked)}
                />
                Recording
            </label>
            <label>
                <input
                    type="checkbox"
                    checked={isSynthesizerOn}
                    onChange={e => setIsSynthesizerOn(e.target.checked)}
                />
                Synthesizer
            </label>
            <label>
                plays
                <select
                    value={part}
                    disabled={!isSynthesizerOn}
                    onChange={e => setPart(e.target.value as Part)}
                >
                    <option value="guitar">the lead guitar</option>
                    <option value="band">the whole band</option>
                    <option value="click">a click</option>
                </select>
            </label>
            <label className={styles.balance}>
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

/** Plays a Guitar Pro file with its recording and the synthesizer, with a switch for each and their balance. */
export const SynthesizerWithRecordingDemo: React.FC = () => {
    const site = useSiteAlphaTabSettings({ player: true, settings: SETTINGS });
    return (
        <AlphaTabProvider
            file="/files/iron-waltz-synced.gp"
            configureSettings={site.configureSettings}
            settings={site.settings}
        >
            <TransportBar />
            <Controls />
            <AlphaTabHost className={styles.score} />
        </AlphaTabProvider>
    );
};

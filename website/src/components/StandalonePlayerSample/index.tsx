'use client';

import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import * as alphaTab from '@coderline/alphatab';
import { formatTime, IconPause, IconPlay, IconStop, useUiEnvironment } from '@coderline/alphatab-ui';
import useBaseUrl from '@docusaurus/useBaseUrl';
import { createWavSampleUrl } from '@site/src/components/AudioExportSample/wav';
import styles from './styles.module.scss';

const SCORE_URL = '/files/Bach_Prelude_BWV999.gp';

type LoadState = 'loading' | 'ready' | 'error';

/**
 * Plays a score with `AlphaSynth.createWithPlatformOutput` and no `AlphaTabApi`: the score is loaded with
 * `ScoreLoader`, turned into a `MidiFile` and played on alphaTab's synthesis worker and audio worklet,
 * which the site's bundler plugin sets up.
 */
export const StandalonePlayerSample: React.FC = () => {
    const { soundFonts, playbackPreferences, settingsLayer } = useUiEnvironment();
    const scoreUrl = useBaseUrl(SCORE_URL);

    const playerRef = useRef<alphaTab.synth.IAlphaSynth | null>(null);
    const midiRef = useRef<alphaTab.midi.MidiFile | null>(null);

    const [loadState, setLoadState] = useState<LoadState>('loading');
    const [title, setTitle] = useState('');
    const [isReady, setIsReady] = useState(false);
    const [isPlaying, setIsPlaying] = useState(false);
    const [currentTime, setCurrentTime] = useState(0);
    const [endTime, setEndTime] = useState(0);
    const [speed, setSpeed] = useState(1);
    const [metronomeVolume, setMetronomeVolume] = useState(0);
    const [masterVolume, setMasterVolume] = useState(1);
    const [exporting, setExporting] = useState(false);
    const [wavUrl, setWavUrl] = useState<string>();

    useEffect(() => {
        let cancelled = false;
        let player: alphaTab.synth.IAlphaSynth | null = null;

        (async () => {
            try {
                if (!soundFonts) {
                    throw new Error('The site provides no SoundFont');
                }
                const [scoreBytes, soundFont] = await Promise.all([
                    fetch(scoreUrl).then(r => r.arrayBuffer()),
                    soundFonts.load(playbackPreferences.getSnapshot().soundFontId)
                ]);
                if (cancelled) {
                    return;
                }

                const settings = new alphaTab.Settings();
                settings.player.playerMode = alphaTab.PlayerMode.EnabledSynthesizer;
                settingsLayer?.(settings);

                const score = alphaTab.importer.ScoreLoader.loadScoreFromBytes(new Uint8Array(scoreBytes), settings);
                const midiFile = new alphaTab.midi.MidiFile();
                const handler = new alphaTab.midi.AlphaSynthMidiFileHandler(midiFile);
                new alphaTab.midi.MidiFileGenerator(score, settings, handler).generate();
                midiRef.current = midiFile;
                setTitle(score.title);

                player = alphaTab.synth.AlphaSynth.createWithPlatformOutput(settings);
                playerRef.current = player;
                const p = player;
                let loaded = false;
                const loadContent = () => {
                    if (!loaded) {
                        loaded = true;
                        p.loadSoundFont(soundFont, false);
                        p.loadMidiFile(midiFile);
                    }
                };
                p.ready.on(loadContent);
                if (p.isReady) {
                    loadContent();
                }
                p.readyForPlayback.on(() => setIsReady(true));
                p.midiLoaded.on(e => setEndTime(e.endTime));
                p.stateChanged.on(e => setIsPlaying(e.state === alphaTab.synth.PlayerState.Playing));
                p.positionChanged.on(e => {
                    setCurrentTime(e.currentTime);
                    setEndTime(e.endTime);
                });
                setLoadState('ready');
            } catch (e) {
                console.error('Could not start the standalone player', e);
                if (!cancelled) {
                    setLoadState('error');
                }
            }
        })();

        return () => {
            cancelled = true;
            player?.destroy();
            playerRef.current = null;
        };
    }, [soundFonts, playbackPreferences, settingsLayer, scoreUrl]);

    useEffect(() => {
        if (playerRef.current) {
            playerRef.current.playbackSpeed = speed;
        }
    }, [speed, loadState]);

    useEffect(() => {
        if (playerRef.current) {
            playerRef.current.metronomeVolume = metronomeVolume;
        }
    }, [metronomeVolume, loadState]);

    useEffect(() => {
        if (playerRef.current) {
            playerRef.current.masterVolume = masterVolume;
        }
    }, [masterVolume, loadState]);

    useEffect(() => {
        return () => {
            if (wavUrl) {
                URL.revokeObjectURL(wavUrl);
            }
        };
    }, [wavUrl]);

    async function exportWav() {
        const player = playerRef.current;
        const midiFile = midiRef.current;
        if (!player || !midiFile) {
            return;
        }
        setExporting(true);
        try {
            const options = new alphaTab.synth.AudioExportOptions();
            options.sampleRate = 44100;
            options.metronomeVolume = metronomeVolume;

            const exporter = player.createAudioExporter();
            const chunks: Float32Array[] = [];
            try {
                await exporter.initialize(options, midiFile, [], new Map());
                while (true) {
                    const chunk = await exporter.render(500);
                    if (!chunk) {
                        break;
                    }
                    chunks.push(chunk.samples);
                }
            } finally {
                exporter.destroy();
            }
            setWavUrl(createWavSampleUrl(chunks, options.sampleRate));
        } catch (e) {
            console.error('Error during export', e);
            alert('Something went wrong during export, check the browser logs for details');
        } finally {
            setExporting(false);
        }
    }

    const player = playerRef.current;
    const progress = endTime > 0 ? (currentTime / endTime) * 100 : 0;

    return (
        <div className={styles.wrapper}>
            <div className={styles.header}>
                {loadState === 'loading' && 'Loading the score and the SoundFont…'}
                {loadState === 'error' && 'The player could not be started, check the browser logs for details.'}
                {loadState === 'ready' && (title || 'Untitled')}
            </div>
            <div className={styles.transport}>
                <button
                    type="button"
                    className={styles.iconButton}
                    onClick={() => player?.playPause()}
                    disabled={!isReady}
                    aria-label={isPlaying ? 'Pause' : 'Play'}
                    title={isPlaying ? 'Pause' : 'Play'}
                >
                    {isPlaying ? <IconPause aria-hidden="true" /> : <IconPlay aria-hidden="true" />}
                </button>
                <button
                    type="button"
                    className={styles.iconButton}
                    onClick={() => player?.stop()}
                    disabled={!isReady}
                    aria-label="Stop"
                    title="Stop"
                >
                    <IconStop aria-hidden="true" />
                </button>
                <div className={styles.timeReadout}>
                    {formatTime(currentTime)} / {formatTime(endTime)}
                </div>
                <div className={styles.progressTrack}>
                    <div className={styles.progressFill} style={{ width: `${progress.toFixed(2)}%` }} />
                </div>
            </div>
            <div className={styles.controls}>
                <label className={styles.field}>
                    <span>
                        Speed: <span className={styles.value}>{speed.toFixed(2)}×</span>
                    </span>
                    <input
                        type="range"
                        min={0.25}
                        max={2}
                        step={0.05}
                        value={speed}
                        onChange={e => setSpeed(Number.parseFloat(e.target.value))}
                    />
                </label>
                <label className={styles.field}>
                    <span>
                        Metronome: <span className={styles.value}>{metronomeVolume.toFixed(2)}</span>
                    </span>
                    <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.05}
                        value={metronomeVolume}
                        onChange={e => setMetronomeVolume(Number.parseFloat(e.target.value))}
                    />
                </label>
                <label className={styles.field}>
                    <span>
                        Master volume: <span className={styles.value}>{masterVolume.toFixed(2)}</span>
                    </span>
                    <input
                        type="range"
                        min={0}
                        max={2}
                        step={0.05}
                        value={masterVolume}
                        onChange={e => setMasterVolume(Number.parseFloat(e.target.value))}
                    />
                </label>
                <button
                    type="button"
                    className="button button--primary button--sm"
                    onClick={() => exportWav()}
                    disabled={!isReady || exporting}
                >
                    {exporting ? 'Exporting…' : 'Export WAV'}
                </button>
            </div>
            {wavUrl && <audio className={styles.audio} src={wavUrl} controls={true} autoPlay={false} />}
        </div>
    );
};

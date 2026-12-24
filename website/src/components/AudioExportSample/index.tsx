import type React from "react";
import { useEffect, useState } from "react";
import * as alphaTab from '@coderline/alphatab';
import { AlphaTabHost, AlphaTabProvider, useAlphaTabApi } from '@coderline/alphatab-react';
import { useSiteAlphaTabSettings } from '@site/src/alphatab-settings';
import { createWavSampleUrl } from './wav';

const AudioExportControls: React.FC = () => {
    const api = useAlphaTabApi();

    const [wavUrl, setWavUrl] = useState<string>();

    // Revoke previous blob URL when a new one is generated or on unmount.
    useEffect(() => {
        return () => {
            if (wavUrl) {
                URL.revokeObjectURL(wavUrl);
            }
        };
    }, [wavUrl]);

    async function downloadFile() {
        if (!api) { return; }
        try {
            // setup options
            const options = new alphaTab.synth.AudioExportOptions();
            options.masterVolume = 0.8;
            options.metronomeVolume = 1;
            options.trackVolume.set(0, 0.5);
            options.sampleRate = 44100;

            // start exporter
            const exporter = await api.exportAudio(options);

            // collect all chunks in 500ms steps
            const chunks: Float32Array[] = [];
            try {
                while (true) {
                    const chunk = await exporter.render(500);
                    if (chunk === undefined) {
                        break;
                    }

                    chunks.push(chunk.samples);
                }

            } finally {
                exporter.destroy();
            }

            // use the samples.
            // in this example: create a wav file and set it as source of the audio element

            const wav = createWavSampleUrl(chunks, options.sampleRate);
            setWavUrl(wav);
        }
        catch (e) {
            console.error('Error during export', e);
            alert('Something went wrong during export, check the browser logs for details');
        }
    }

    return (
        <div className="demo-controls">
            <button
                className="button button--primary"
                onClick={() => downloadFile()}
                type="button"
                disabled={!api}
            >
                Generate WAV
            </button>
            {wavUrl && <audio src={wavUrl} controls={true} autoPlay={false} />}
        </div>
    );
};

export const AudioExportSample: React.FC = () => {
    const site = useSiteAlphaTabSettings({ player: true });
    return (
        <AlphaTabProvider
            file="/files/Bach_Prelude_BWV999.gp"
            configureSettings={site.configureSettings}
            settings={site.settings}
        >
            <AudioExportControls />
            <AlphaTabHost />
        </AlphaTabProvider>
    );
};

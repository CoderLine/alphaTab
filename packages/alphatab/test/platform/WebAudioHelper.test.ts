/**
 * Tests for listing the audio output devices of the browser. Uses stubbed browser globals, so web-only.
 *
 * @target web
 */

import { WebAudioHelper } from '@coderline/alphatab/platform/javascript/WebAudioHelper';
import { afterEach, describe, expect, it, vi } from 'vitest';

describe('WebAudioHelperTests', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('enumerating-output-devices-releases-the-microphone-and-the-audio-context', async () => {
        const close = vi.fn(() => Promise.resolve());
        const stop = vi.fn();
        vi.stubGlobal(
            'AudioContext',
            class {
                public setSinkId(): void {}
                public close = close;
            }
        );
        vi.stubGlobal('navigator', {
            mediaDevices: {
                getUserMedia: () => Promise.resolve({ getTracks: () => [{ stop }] }),
                enumerateDevices: () =>
                    Promise.resolve([{ kind: 'audiooutput', deviceId: 'default', groupId: 'a', label: 'Speakers' }])
            }
        });
        const devices = await WebAudioHelper.enumerateOutputDevices();
        expect(devices.map(d => d.label)).toEqual(['Speakers']);
        expect(stop).toHaveBeenCalledOnce();
        expect(close).toHaveBeenCalledOnce();
    });
});

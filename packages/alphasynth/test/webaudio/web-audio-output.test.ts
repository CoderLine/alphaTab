import { SynthPlayer } from '@coderline/alphasynth/player/SynthPlayer';
import { WebAudioOutput, WebOutputMode } from '@coderline/alphasynth/webaudio/WebAudioOutput';
import type { WebWorkerInboundMessage } from '@coderline/alphasynth/webaudio/WebTransportProtocol';
import { describe, expect, it, vi } from 'vitest';

class FakeWorker {
    posted: WebWorkerInboundMessage[] = [];
    onmessage: ((e: MessageEvent) => void) | null = null;

    postMessage(msg: WebWorkerInboundMessage): void {
        this.posted.push(msg);
    }

    terminate(): void {}

    reply(data: unknown): void {
        this.onmessage?.({ data } as MessageEvent);
    }
}

class FakeNode {
    onaudioprocess: unknown = null;
    connect(): void {}
    disconnect(): void {}
}

class FakeContext {
    sampleRate = 48000;
    currentTime = 0;
    state = 'running';
    destination = {};
    sinkId = '';
    sinks: string[] = [];
    suspends = 0;

    createScriptProcessor(): FakeNode {
        return new FakeNode();
    }

    async setSinkId(id: string): Promise<void> {
        this.sinkId = id;
        this.sinks.push(id);
    }

    async resume(): Promise<void> {
        this.state = 'running';
    }

    async close(): Promise<void> {
        this.state = 'closed';
    }

    async suspend(): Promise<void> {
        this.suspends++;
        this.state = 'suspended';
    }
}

function device(deviceId: string, groupId: string, label: string, kind = 'audiooutput'): MediaDeviceInfo {
    return { deviceId, groupId, label, kind } as MediaDeviceInfo;
}

function makeOutput(): { output: WebAudioOutput; worker: FakeWorker; context: FakeContext } {
    const worker = new FakeWorker();
    const context = new FakeContext();
    const output = new WebAudioOutput({
        createWorker: () => worker as unknown as Worker,
        context: context as unknown as AudioContext,
        outputMode: WebOutputMode.ScriptProcessor
    });
    return { output, worker, context };
}

// WebAudioOutput.destroy tests the node against AudioWorkletNode, which Node lacks.
(globalThis as { AudioWorkletNode?: unknown }).AudioWorkletNode ??= class {};

describe('WebAudioOutput connects before init (SEAM-106)', () => {
    it('delivers player commands issued before init after the transport setup, in order', async () => {
        const { output, worker } = makeOutput();
        const player = new SynthPlayer();
        player.connect(output);
        player.setMasterVolume(1000);
        player.seek(480);
        expect(worker.posted.length).toBe(0);

        await output.init();
        const cmds = worker.posted.map(m => m.cmd);
        expect(cmds).toEqual(['alphasynth.transport.initialize', 'alphasynth.setMasterVolume', 'alphasynth.seek']);

        worker.reply({ cmd: 'alphasynth.ready' });
        expect(player.isReady).toBe(true);
        output.destroy();
    });

    it('drops queued commands when destroyed before init', () => {
        const { output, worker } = makeOutput();
        output.sendMessage({ cmd: 'alphasynth.play' }, []);
        output.destroy();
        expect(worker.posted.length).toBe(0);
    });

    it('keeps an owned context running while a preview plays', async () => {
        vi.useFakeTimers();
        const g = globalThis as { AudioContext?: unknown };
        const saved = g.AudioContext;
        g.AudioContext = FakeContext;
        try {
            const worker = new FakeWorker();
            const output = new WebAudioOutput({
                createWorker: () => worker as unknown as Worker,
                outputMode: WebOutputMode.ScriptProcessor
            });
            await output.init();
            const context = output.context as unknown as FakeContext;
            // A preview started from playback: the main song pauses, the preview plays.
            worker.reply({ cmd: 'alphasynth.stateChanged', isPlaying: false, stopped: false });
            worker.reply({ cmd: 'alphasynth.previewChanged', isPreviewing: true });
            vi.advanceTimersByTime(1000);
            expect(context.suspends).toBe(0);

            worker.reply({ cmd: 'alphasynth.previewChanged', isPreviewing: false });
            vi.advanceTimersByTime(1000);
            expect(context.suspends).toBe(1);
            output.destroy();
        } finally {
            g.AudioContext = saved;
            vi.useRealTimers();
        }
    });
});

describe('WebAudioOutput output devices (SEAM-108)', () => {
    it('maps devices one per group with the default flagged (alphaTab WebAudioHelper rules)', () => {
        const mapped = WebAudioOutput.toOutputDevices([
            device('default', 'g1', 'Default - Speakers'),
            device('spk', 'g1', 'Speakers'),
            device('hp', 'g2', 'Headphones'),
            device('mic', 'g3', 'Microphone', 'audioinput')
        ]);
        expect(mapped).toEqual([
            { deviceId: 'spk', label: 'Speakers', isDefault: true },
            { deviceId: 'hp', label: 'Headphones', isDefault: false }
        ]);
    });

    it('flags the first device when none is the default', () => {
        const mapped = WebAudioOutput.toOutputDevices([device('a', 'g1', 'A'), device('b', 'g2', 'B')]);
        expect(mapped.map(d => d.isDefault)).toEqual([true, false]);
        expect(WebAudioOutput.toOutputDevices([])).toEqual([]);
    });

    it('selects devices by record and reports the default as null', async () => {
        const { output, context } = makeOutput();
        await output.init();
        expect(await output.getOutputDevice()).toBeNull();

        await output.setOutputDevice({ deviceId: 'hp', label: 'Headphones', isDefault: false });
        expect(context.sinks).toEqual(['hp']);
        // Not enumerable in Node: the id stands in for the label.
        expect(await output.getOutputDevice()).toEqual({ deviceId: 'hp', label: 'hp', isDefault: false });

        await output.setOutputDevice(null);
        expect(context.sinks).toEqual(['hp', '']);
        expect(await output.getOutputDevice()).toBeNull();
        output.destroy();
    });
});

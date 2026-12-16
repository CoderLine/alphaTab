import { SynthPlayer } from '@coderline/alphasynth/player/SynthPlayer';
import { TransportAction } from '@coderline/alphasynth/player/TransportAction';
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
    resumes = 0;

    createScriptProcessor(): FakeNode {
        return new FakeNode();
    }

    async setSinkId(id: string): Promise<void> {
        this.sinkId = id;
        this.sinks.push(id);
    }

    async resume(): Promise<void> {
        this.resumes++;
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
        // the output latency the output reports to the worker on its own is not a player command
        const cmds = worker.posted.map(m => m.cmd).filter(c => c !== 'alphasynth.setOutputLatency');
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

    it('keeps an owned context running while a one-shot plays', async () => {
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
            // The song pauses while a 2 s one-shot plays.
            worker.reply({ cmd: 'alphasynth.stateChanged', isPlaying: false, stopped: false });
            worker.reply({ cmd: 'alphasynth.oneShotStarted', durationMs: 2000 });
            vi.advanceTimersByTime(2000);
            expect(context.suspends).toBe(0);

            vi.advanceTimersByTime(1000);
            expect(context.suspends).toBe(1);
            output.destroy();
        } finally {
            g.AudioContext = saved;
            vi.useRealTimers();
        }
    });
});

describe('WebAudioOutput resumes a suspended context', () => {
    function transport(action: TransportAction): {
        cmd: 'alphasynth.transport';
        action: TransportAction;
        tick: number;
        generation: number;
    } {
        return { cmd: 'alphasynth.transport', action, tick: 0, generation: 1 };
    }

    it('on a transport command that starts playback', async () => {
        // a sound font joining a silent player starts the renderer with a transport Play, not alphasynth.play
        for (const action of [TransportAction.Play, TransportAction.PlayWithCountIn]) {
            const { output, worker, context } = makeOutput();
            await output.init();
            context.state = 'suspended';
            output.sendMessage(transport(action), []);
            expect(context.resumes, TransportAction[action]).toBe(1);
            expect(context.state).toBe('running');
            expect(worker.posted.some(m => m.cmd === 'alphasynth.transport')).toBe(true);
            output.destroy();
        }
    });

    it('not on a transport command that does not start playback', async () => {
        const { output, context } = makeOutput();
        await output.init();
        context.state = 'suspended';
        for (const action of [TransportAction.Pause, TransportAction.Seek, TransportAction.Stop]) {
            output.sendMessage(transport(action), []);
        }
        expect(context.resumes).toBe(0);
        expect(context.state).toBe('suspended');
        output.destroy();
    });

    it('on play when WebKit reports it interrupted', async () => {
        const { output, context } = makeOutput();
        await output.init();
        context.state = 'interrupted';
        output.sendMessage({ cmd: 'alphasynth.play' }, []);
        expect(context.resumes).toBe(1);
        expect(context.state).toBe('running');
        output.destroy();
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

    function stubMediaDevices(permission: 'granted' | 'denied'): string[] {
        const calls: string[] = [];
        vi.stubGlobal('navigator', {
            mediaDevices: {
                getUserMedia: async () => {
                    calls.push('getUserMedia');
                    if (permission === 'denied') {
                        throw new Error('NotAllowedError');
                    }
                    return { getTracks: () => [{ stop: () => calls.push('stop') }] };
                },
                enumerateDevices: async () => {
                    calls.push('enumerateDevices');
                    return [device('spk', 'g1', 'Speakers')];
                }
            }
        });
        return calls;
    }

    it('requests the media permission before listing devices and closes the stream', async () => {
        const calls = stubMediaDevices('granted');
        try {
            const { output } = makeOutput();
            await output.init();
            const devices = await output.enumerateOutputDevices();
            expect(calls).toEqual(['getUserMedia', 'stop', 'enumerateDevices']);
            expect(devices).toEqual([{ deviceId: 'spk', label: 'Speakers', isDefault: true }]);
            output.destroy();
        } finally {
            vi.unstubAllGlobals();
        }
    });

    it('lists devices when the media permission is denied', async () => {
        const calls = stubMediaDevices('denied');
        try {
            const { output } = makeOutput();
            await output.init();
            const devices = await output.enumerateOutputDevices();
            expect(calls).toEqual(['getUserMedia', 'enumerateDevices']);
            expect(devices.map(d => d.deviceId)).toEqual(['spk']);
            output.destroy();
        } finally {
            vi.unstubAllGlobals();
        }
    });
});

describe('WebAudioOutput reports its output latency', () => {
    function latencies(worker: FakeWorker): number[] {
        const values: number[] = [];
        for (const m of worker.posted) {
            if (m.cmd === 'alphasynth.setOutputLatency') {
                values.push(m.latencyMs);
            }
        }
        return values;
    }

    it('sends the latency of the running context and each change of a millisecond or more', async () => {
        const { output, worker, context } = makeOutput();
        const ctx = context as unknown as { outputLatency: number; baseLatency: number };
        ctx.outputLatency = 0.02;
        ctx.baseLatency = 0.005;
        await output.init();
        // 25 ms of the context plus one ScriptProcessor buffer of 4096 frames at 48 kHz
        const scriptProcessorMs = (4096 / 48000) * 1000;
        expect(latencies(worker).length).toBe(1);
        expect(latencies(worker)[0]).toBeCloseTo(25 + scriptProcessorMs, 6);

        ctx.outputLatency = 0.0204;
        output.sendMessage({ cmd: 'alphasynth.play' }, []);
        expect(latencies(worker).length).toBe(1);

        ctx.outputLatency = 0.05;
        worker.reply({ cmd: 'alphasynth.stateChanged', isPlaying: true, stopped: false });
        expect(latencies(worker).length).toBe(2);
        expect(latencies(worker)[1]).toBeCloseTo(55 + scriptProcessorMs, 6);

        // a suspended context reports nothing
        context.state = 'suspended';
        ctx.outputLatency = 0.1;
        output.sendMessage({ cmd: 'alphasynth.pause' }, []);
        expect(latencies(worker).length).toBe(2);
        output.destroy();
    });

    it('keeps the last output latency while a resumed context reports none', async () => {
        // Chromium (recorded): 120 ms output latency plus 512 frames at 48 kHz; right after a resume
        // `outputLatency` reads 0 for a few milliseconds
        const { output, worker, context } = makeOutput();
        const ctx = context as unknown as { outputLatency: number; baseLatency: number };
        ctx.outputLatency = 0.12;
        ctx.baseLatency = 512 / 48000;
        await output.init();
        const scriptProcessorMs = (4096 / 48000) * 1000;
        expect(latencies(worker).length).toBe(1);
        expect(latencies(worker)[0]).toBeCloseTo(130.6667 + scriptProcessorMs, 3);

        context.state = 'suspended';
        ctx.outputLatency = 0;
        output.sendMessage({ cmd: 'alphasynth.play' }, []);
        expect(context.state).toBe('running');
        worker.reply({ cmd: 'alphasynth.stateChanged', isPlaying: true, stopped: false });
        ctx.outputLatency = 0.12;
        worker.reply({ cmd: 'alphasynth.stateChanged', isPlaying: true, stopped: false });
        expect(latencies(worker).length).toBe(1);
        output.destroy();
    });

    it('hands the latency it sends to the worker to its host as well', async () => {
        const { output, worker, context } = makeOutput();
        const host: number[] = [];
        output.onMessage = msg => {
            if (msg.cmd === 'alphasynth.setOutputLatency') {
                host.push(msg.latencyMs);
            }
        };
        const ctx = context as unknown as { outputLatency: number; baseLatency: number };
        ctx.outputLatency = 0.12;
        ctx.baseLatency = 0.01;
        await output.init();
        ctx.outputLatency = 0.15;
        worker.reply({ cmd: 'alphasynth.stateChanged', isPlaying: true, stopped: false });
        const scriptProcessorMs = (4096 / 48000) * 1000;
        expect(latencies(worker).length).toBe(2);
        expect(host).toEqual(latencies(worker));
        expect(host[1]).toBeCloseTo(160 + scriptProcessorMs, 6);
        output.destroy();
    });

    it('reports the base latency of a context without an output latency', async () => {
        const { output, worker, context } = makeOutput();
        const ctx = context as unknown as { baseLatency: number };
        ctx.baseLatency = 0.005;
        await output.init();
        expect(latencies(worker).length).toBe(1);
        expect(latencies(worker)[0]).toBeCloseTo(5 + (4096 / 48000) * 1000, 6);
        output.destroy();
    });
});

describe('WebAudioOutput applies a device chosen before init', () => {
    it('routes the new context to it', async () => {
        const { output, context } = makeOutput();
        await output.setOutputDevice({ deviceId: 'speakers', label: 'Speakers', isDefault: false });
        expect(context.sinks).toEqual([]);
        await output.init();
        expect(context.sinks).toEqual(['speakers']);
        output.destroy();
    });
});

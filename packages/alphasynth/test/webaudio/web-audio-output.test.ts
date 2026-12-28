import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { Logger } from '@coderline/alphasynth/player/Logger';
import { SynthPlayer } from '@coderline/alphasynth/player/SynthPlayer';
import { TransportAction } from '@coderline/alphasynth/player/TransportAction';
import { SynthProcessor } from '@coderline/alphasynth/webaudio/SynthProcessor';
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
    /** The nodes this one plays into. */
    targets: unknown[] = [];
    connects = 0;

    connect(target: unknown): void {
        this.connects++;
        this.targets.push(target);
    }

    disconnect(target?: unknown): void {
        this.targets = target === undefined ? [] : this.targets.filter(t => t !== target);
    }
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
    readonly node = new FakeNode();
    readonly listeners = new Set<() => void>();

    addEventListener(_type: string, listener: () => void): void {
        this.listeners.add(listener);
    }

    removeEventListener(_type: string, listener: () => void): void {
        this.listeners.delete(listener);
    }

    private _changeState(state: string): void {
        this.state = state;
        for (const listener of this.listeners) {
            listener();
        }
    }

    createScriptProcessor(): FakeNode {
        return this.node;
    }

    async setSinkId(id: string): Promise<void> {
        this.sinkId = id;
        this.sinks.push(id);
    }

    async resume(): Promise<void> {
        this.resumes++;
        this._changeState('running');
    }

    async close(): Promise<void> {
        this.state = 'closed';
    }

    async suspend(): Promise<void> {
        this.suspends++;
        this._changeState('suspended');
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

// WebAudioOutput.init loads the worklet module only where AudioWorkletNode exists, which Node lacks.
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

    it('starts no worker when destroyed while the worklet module loads', async () => {
        const context = new FakeContext();
        const createWorker = vi.fn(() => new FakeWorker() as unknown as Worker);
        const output = new WebAudioOutput({
            createWorker,
            addWorkletModule: async () => output.destroy(),
            context: Object.assign(context, { audioWorklet: {} }) as unknown as AudioContext
        });
        await output.init();
        expect(createWorker).not.toHaveBeenCalled();
        expect(context.node.connects).toBe(0);
    });

    it('logs nothing when destroying the output aborts the load of the worklet module', async () => {
        const saved = Logger.log;
        const warning = vi.fn();
        Logger.log = { debug: vi.fn(), info: vi.fn(), warning, error: vi.fn() };
        try {
            for (const outputMode of [WebOutputMode.Auto, WebOutputMode.AudioWorklet]) {
                const output = new WebAudioOutput({
                    createWorker: () => new FakeWorker() as unknown as Worker,
                    addWorkletModule: async () => {
                        output.destroy();
                        throw new Error('aborted');
                    },
                    context: Object.assign(new FakeContext(), { audioWorklet: {} }) as unknown as AudioContext,
                    outputMode
                });
                await output.init();
            }
            expect(warning).not.toHaveBeenCalled();
        } finally {
            Logger.log = saved;
        }
    });

    it('plays through a ScriptProcessor when the worklet module does not load', async () => {
        for (const [mode, expected] of [
            [WebOutputMode.Auto, WebOutputMode.ScriptProcessor],
            [WebOutputMode.AudioWorklet, null]
        ] as const) {
            const worker = new FakeWorker();
            const context = new FakeContext();
            const output = new WebAudioOutput({
                createWorker: () => worker as unknown as Worker,
                addWorkletModule: () => Promise.reject(new Error('blocked')),
                context: Object.assign(context, { audioWorklet: {} }) as unknown as AudioContext,
                bufferTimeMs: 100,
                outputMode: mode
            });
            if (expected === null) {
                await expect(output.init()).rejects.toThrow('blocked');
                expect(worker.posted).toHaveLength(0);
                continue;
            }
            await output.init();
            expect(output.mode).toBe(expected);
            expect(context.node.targets).toEqual([context.destination]);
            const setup = worker.posted[0];
            // two buffers of 4096 frames and one chunk of 1024
            expect(setup.cmd === 'alphasynth.transport.initialize' && setup.chunkCount).toBe(9);
            output.destroy();
        }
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

describe('WebAudioOutput destroy', () => {
    it('cleans up completely in a browser without AudioWorkletNode', async () => {
        vi.stubGlobal('AudioContext', FakeContext);
        vi.stubGlobal('AudioWorkletNode', undefined);
        try {
            const worker = new FakeWorker();
            const terminate = vi.spyOn(worker, 'terminate');
            const output = new WebAudioOutput({ createWorker: () => worker as unknown as Worker });
            await output.init();
            const context = output.context as unknown as FakeContext;
            expect(output.mode).toBe(WebOutputMode.ScriptProcessor);

            output.destroy();
            expect(terminate).toHaveBeenCalledOnce();
            expect(context.node.targets).toEqual([]);
            expect(context.node.onaudioprocess).toBeNull();
            expect(context.state).toBe('closed');
            expect(output.context).toBeNull();
        } finally {
            vi.unstubAllGlobals();
        }
    });

    class FakePort {
        onmessage: ((e: MessageEvent) => void) | null = null;
        posted: unknown[] = [];
        closed = false;

        postMessage(msg: unknown): void {
            this.posted.push(msg);
        }

        close(): void {
            this.closed = true;
        }

        receive(data: unknown): void {
            this.onmessage?.({ data } as MessageEvent);
        }
    }

    const end = { cmd: 'alphasynth.transport.end' };

    class FakeWorkletContext extends FakeContext {
        audioWorklet = {};
    }

    /** A context the browser does not start before the user interacts with the page. */
    class BlockedWorkletContext extends FakeWorkletContext {
        override state = 'suspended';
    }

    /** Runs `test` with an output playing through an AudioWorklet, on its own context or on `handedIn`. */
    async function withWorklet(
        handedIn: FakeWorkletContext | null,
        test: (output: WebAudioOutput, context: FakeWorkletContext, port: FakePort) => void | Promise<void>,
        ownContext: typeof FakeWorkletContext = FakeWorkletContext
    ): Promise<void> {
        const port = new FakePort();
        vi.stubGlobal('AudioContext', ownContext);
        vi.stubGlobal(
            'AudioWorkletNode',
            class extends FakeNode {
                port = port;
            }
        );
        try {
            const output = new WebAudioOutput({
                createWorker: () => new FakeWorker() as unknown as Worker,
                addWorkletModule: async () => {},
                context: handedIn as unknown as AudioContext | null
            });
            await output.init();
            await test(output, output.context as unknown as FakeWorkletContext, port);
        } finally {
            vi.unstubAllGlobals();
        }
    }

    it('closes its suspended context once the AudioWorklet processor has ended', async () => {
        await withWorklet(null, (output, context, port) => {
            context.state = 'suspended';
            output.destroy();
            expect(port.posted[port.posted.length - 1]).toEqual(end);
            expect(context.state).toBe('running');

            // the page suspends it before the processor has ended
            void context.suspend();
            expect(context.state).toBe('running');
            expect(context.resumes).toBe(2);

            // a reply that was under way
            port.receive({ cmd: 'alphasynth.transport.consumerStats', stats: {} });
            expect(context.state).toBe('running');
            expect(port.closed).toBe(false);

            port.receive(end);
            expect(context.state).toBe('closed');
            expect(port.closed).toBe(true);
        });
    });

    it('creates no node, which only a running context could end, before the context runs', async () => {
        await withWorklet(
            null,
            async (output, context, port) => {
                const connect = vi.spyOn(FakeNode.prototype, 'connect');
                try {
                    output.sendMessage({ cmd: 'alphasynth.setMasterVolume', volume: 1000 }, []);
                    expect(port.posted).toEqual([]);

                    output.activate();
                    await Promise.resolve();
                    expect(port.posted.length).toBe(1);
                    expect(port.posted[0]).toMatchObject({ cmd: 'alphasynth.transport.connect' });
                    expect(connect).toHaveBeenCalledExactlyOnceWith(context.destination);

                    await context.suspend();
                    await context.resume();
                    expect(port.posted.length).toBe(1);
                    output.destroy();
                } finally {
                    connect.mockRestore();
                }
            },
            BlockedWorkletContext
        );
    });

    it('closes a context that never ran at once', async () => {
        await withWorklet(
            null,
            async (output, context, port) => {
                const stats = output.getTransportStats();
                output.destroy();
                expect((await stats).consumer).toBeNull();
                expect(port.posted).toEqual([]);
                expect(context.resumes).toBe(0);
                expect(context.state).toBe('closed');
                expect(context.listeners.size).toBe(0);
            },
            BlockedWorkletContext
        );
    });

    it('logs nothing when closing the context rejects a pending resume', async () => {
        const saved = Logger.log;
        const warning = vi.fn();
        Logger.log = { debug: vi.fn(), info: vi.fn(), warning, error: vi.fn() };
        try {
            await withWorklet(
                null,
                async (output, context) => {
                    const resume = Promise.withResolvers<void>();
                    context.resume = () => resume.promise;
                    context.close = async () => {
                        resume.reject(new Error('Closed before resume completed'));
                        await new Promise(resolve => setTimeout(resolve));
                        context.state = 'closed';
                    };
                    output.activate();
                    output.destroy();
                    await new Promise(resolve => setTimeout(resolve, 1));
                    expect(warning).not.toHaveBeenCalled();
                },
                BlockedWorkletContext
            );
        } finally {
            Logger.log = saved;
        }
    });

    it('creates and frees a ScriptProcessor like the AudioWorkletNode', async () => {
        const { output, context } = makeOutput();
        const create = vi.spyOn(context, 'createScriptProcessor');
        context.state = 'suspended';
        await output.init();
        expect(create).not.toHaveBeenCalled();

        output.sendMessage({ cmd: 'alphasynth.play' }, []);
        await Promise.resolve();
        expect(create).toHaveBeenCalledOnce();
        expect(context.node.targets).toEqual([context.destination]);
        expect(context.node.onaudioprocess).not.toBeNull();

        output.destroy();
        expect(context.node.targets).toEqual([]);
        expect(context.node.onaudioprocess).toBeNull();
    });

    it('closes a context that never ran at once without an AudioWorkletNode as well', async () => {
        vi.stubGlobal(
            'AudioContext',
            class extends FakeContext {
                override state = 'suspended';
            }
        );
        try {
            const output = new WebAudioOutput({
                createWorker: () => new FakeWorker() as unknown as Worker,
                outputMode: WebOutputMode.ScriptProcessor
            });
            await output.init();
            const context = output.context as unknown as FakeContext;
            const create = vi.spyOn(context, 'createScriptProcessor');
            output.destroy();
            expect(create).not.toHaveBeenCalled();
            expect(context.resumes).toBe(0);
            expect(context.state).toBe('closed');
        } finally {
            vi.unstubAllGlobals();
        }
    });

    it('starts no worker when destroyed while the output device is applied', async () => {
        const createWorker = vi.fn(() => new FakeWorker() as unknown as Worker);
        const output = new WebAudioOutput({
            createWorker,
            context: new FakeContext() as unknown as AudioContext,
            outputMode: WebOutputMode.ScriptProcessor
        });
        await output.setOutputDevice(null);
        const init = output.init();
        output.destroy();
        await init;
        expect(createWorker).not.toHaveBeenCalled();
    });

    it('closes its context when it cannot be resumed to end the processor', async () => {
        await withWorklet(null, async (output, context, port) => {
            context.resume = () => Promise.reject(new Error('InvalidStateError'));
            output.destroy();
            await Promise.resolve();
            expect(context.state).toBe('closed');
            expect(port.closed).toBe(true);
        });
    });

    it('is not kept in memory by a resume the browser leaves pending', async () => {
        setFlagsFromString('--expose-gc');
        const gc = runInNewContext('gc') as () => void;
        const pending = new Promise<void>(() => {});
        const context = new FakeContext();
        context.state = 'suspended';
        context.resume = () => pending;
        const createDestroyed = async () => {
            const output = new WebAudioOutput({
                createWorker: () => new FakeWorker() as unknown as Worker,
                context: context as unknown as AudioContext
            });
            await output.init();
            output.activate();
            output.destroy();
            return new WeakRef(output);
        };
        const ref = await createDestroyed();
        // a WeakRef keeps its target until the current job has ended
        await new Promise(resolve => setTimeout(resolve));
        gc();
        expect(ref.deref()).toBeUndefined();
        // the promise lives until here, as in a browser that blocks audio
        expect(context.resume()).toBe(pending);
    });

    it('ends the processor on a context handed in and leaves the context as it is', async () => {
        const handedIn = new FakeWorkletContext();
        await withWorklet(handedIn, (output, context, port) => {
            context.state = 'suspended';
            output.destroy();
            expect(context.listeners.size).toBe(0);
            expect(port.posted[port.posted.length - 1]).toEqual(end);
            port.receive(end);
            expect(port.closed).toBe(true);
            expect(context.resumes).toBe(0);
            expect(context.state).toBe('suspended');
        });
    });

    it('the processor runs until it is told to end, and answers when it does', () => {
        type Processor = { port: FakePort; process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean };
        let create: (new () => Processor) | null = null;
        vi.stubGlobal(
            'AudioWorkletProcessor',
            class {
                port = new FakePort();
            }
        );
        vi.stubGlobal('registerProcessor', (_name: string, ctor: new () => Processor) => {
            create = ctor;
        });
        try {
            SynthProcessor.register('test');
            const processor = new create!();
            const outputs = [[new Float32Array(128), new Float32Array(128)]];
            expect(processor.process([], outputs)).toBe(true);

            processor.port.receive(end);
            expect(processor.port.posted).toEqual([]);
            expect(processor.process([], outputs)).toBe(false);
            expect(processor.port.posted).toEqual([end]);
        } finally {
            vi.unstubAllGlobals();
        }
    });
});

describe('WebAudioOutput destination', () => {
    const play = { cmd: 'alphasynth.play' } as const;

    function node(context: unknown): AudioNode {
        return { context } as AudioNode;
    }

    it('plays into the assigned node at once and into the context again after null', async () => {
        const { output, context } = makeOutput();
        await output.init();
        expect(output.destination).toBeNull();
        expect(context.node.targets).toEqual([context.destination]);

        const target = node(context);
        output.destination = target;
        expect(output.destination).toBe(target);
        expect(context.node.targets.length).toBe(1);
        expect(context.node.targets[0]).toBe(target);
        output.sendMessage(play, []);
        expect(context.node.targets[0]).toBe(target);

        output.destination = null;
        expect(context.node.targets.length).toBe(1);
        expect(context.node.targets[0]).toBe(context.destination);
        output.destroy();
        expect(context.node.targets).toEqual([]);
    });

    it('keeps a node assigned before the audio node exists', async () => {
        const { output, context } = makeOutput();
        const target = node(context);
        output.destination = target;
        await output.init();
        expect(context.node.connects).toBe(1);
        expect(context.node.targets[0]).toBe(target);
        output.destroy();
    });

    it('does not reconnect while the target stays the same', async () => {
        const { output, context } = makeOutput();
        await output.init();
        output.sendMessage(play, []);
        output.destination = null;
        output.sendMessage(play, []);
        expect(context.node.connects).toBe(1);

        const target = node(context);
        output.destination = target;
        output.destination = target;
        output.sendMessage(play, []);
        expect(context.node.connects).toBe(2);
        output.destroy();
    });

    it('reads a redefined context.destination on every start of a song or one-shot', async () => {
        const { output, context } = makeOutput();
        await output.init();
        const read: AudioNode[] = [];
        Object.defineProperty(context, 'destination', {
            get: () => {
                read.push(node(context));
                return read[read.length - 1];
            }
        });
        const starts = [
            play,
            { cmd: 'alphasynth.transport', action: TransportAction.Play, tick: 0, generation: 1 } as const,
            { cmd: 'alphasynth.transport', action: TransportAction.PlayWithCountIn, tick: 0, generation: 2 } as const,
            { cmd: 'alphasynth.playOneShot' } as unknown as Parameters<WebAudioOutput['sendMessage']>[0]
        ];
        for (const start of starts) {
            output.sendMessage(start, []);
            expect(context.node.targets.length).toBe(1);
            expect(context.node.targets[0]).toBe(read[read.length - 1]);
        }
        expect(read.length).toBe(starts.length);
        output.sendMessage({ cmd: 'alphasynth.pause' }, []);
        expect(read.length).toBe(starts.length);

        // an assigned destination wins over the redefined one
        const target = node(context);
        output.destination = target;
        output.sendMessage(play, []);
        expect(context.node.targets[0]).toBe(target);
        output.destroy();
    });

    it('refuses a node of another context, also before the context runs', async () => {
        for (const state of ['running', 'suspended']) {
            const { output, context } = makeOutput();
            context.state = state;
            await output.init();
            const target = node(context);
            output.destination = target;
            expect(() => {
                output.destination = node(new FakeContext());
            }, state).toThrow(expect.objectContaining({ name: 'InvalidAccessError' }));
            expect(output.destination, state).toBe(target);
            output.sendMessage(play, []);
            await Promise.resolve();
            expect(context.node.targets.length, state).toBe(1);
            expect(context.node.targets[0], state).toBe(target);
            output.destroy();
        }
    });
});

describe('WebAudioOutput suspends an idle owned context', () => {
    async function withOwnedContext(
        test: (output: WebAudioOutput, context: FakeContext, pause: () => void) => void
    ): Promise<void> {
        vi.useFakeTimers();
        vi.stubGlobal('AudioContext', FakeContext);
        try {
            const worker = new FakeWorker();
            const output = new WebAudioOutput({
                createWorker: () => worker as unknown as Worker,
                outputMode: WebOutputMode.ScriptProcessor
            });
            await output.init();
            test(output, output.context as unknown as FakeContext, () =>
                worker.reply({ cmd: 'alphasynth.stateChanged', isPlaying: false, stopped: false })
            );
            output.destroy();
        } finally {
            vi.unstubAllGlobals();
            vi.useRealTimers();
        }
    }

    it('as long as it was not handed out', async () => {
        await withOwnedContext((_output, context, pause) => {
            pause();
            vi.advanceTimersByTime(1000);
            expect(context.suspends).toBe(1);
        });
    });

    it('not once it was handed out, also while the suspend is pending', async () => {
        await withOwnedContext((output, context, pause) => {
            pause();
            expect(output.shareContext()).toBe(context);
            vi.advanceTimersByTime(1000);
            pause();
            vi.advanceTimersByTime(1000);
            expect(context.suspends).toBe(0);
        });
    });
});

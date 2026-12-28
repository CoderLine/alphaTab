/**
 * Tests for the output of a synthesizer player in the browser. Uses a fake audio context and worker, so web-only.
 *
 * @target web
 */

import { PlayerOutputMode } from '@coderline/alphatab/PlayerSettings';
import { WebSynthOutputFactory } from '@coderline/alphatab/platform/javascript/BrowserSynthSupport';
import { Settings } from '@coderline/alphatab/Settings';
import type { IWebAudioSynthOutput } from '@coderline/alphatab/synth/IWebAudioSynthOutput';
import type { SynthPlayerAdapter } from '@coderline/alphatab/synth/player/SynthPlayerAdapter';
import { SynthPlayerFactory } from '@coderline/alphatab/synth/player/SynthPlayerFactory';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

class FakeAudioNode {
    public target: unknown = null;
    public onaudioprocess: unknown = null;

    public connect(target: unknown): void {
        this.target = target;
    }

    public disconnect(): void {}
}

class FakeAudioContext {
    public readonly sampleRate = 48000;
    public readonly currentTime = 0;
    public readonly destination = {};
    public readonly node = new FakeAudioNode();
    public state = 'running';
    public suspends = 0;

    public static readonly created: FakeAudioContext[] = [];

    public constructor() {
        FakeAudioContext.created.push(this);
    }

    public addEventListener(): void {}

    public removeEventListener(): void {}

    public createScriptProcessor(): FakeAudioNode {
        return this.node;
    }

    public async resume(): Promise<void> {
        this.state = 'running';
    }

    public async suspend(): Promise<void> {
        this.suspends++;
        this.state = 'suspended';
    }

    public async close(): Promise<void> {
        this.state = 'closed';
    }
}

class FakeSynthWorker {
    public onmessage: ((e: MessageEvent) => void) | null = null;
    public postMessage(): void {}
    public terminate(): void {}

    public reply(data: unknown): void {
        this.onmessage?.({ data } as MessageEvent);
    }
}

describe('WebAudioSynthOutputTests', () => {
    let worker: FakeSynthWorker;

    beforeEach(() => {
        vi.useFakeTimers();
        vi.stubGlobal('AudioContext', FakeAudioContext);
        FakeAudioContext.created.length = 0;
        worker = new FakeSynthWorker();
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.useRealTimers();
    });

    function createPlayer(): { player: SynthPlayerAdapter; output: IWebAudioSynthOutput } {
        const settings = new Settings();
        settings.player.outputMode = PlayerOutputMode.WebAudioScriptProcessor;
        const outputs = new WebSynthOutputFactory(
            settings,
            () => worker as unknown as Worker,
            async () => {}
        );
        const player = SynthPlayerFactory.createPlayer(outputs, settings);
        return { player, output: player.output as IWebAudioSynthOutput };
    }

    function pauseLongEnoughToSuspend(): void {
        worker.reply({ cmd: 'alphasynth.stateChanged', isPlaying: false, stopped: false });
        vi.advanceTimersByTime(1000);
    }

    it('context-is-the-live-context-before-ready-and-null-after-destroy', () => {
        const { player, output } = createPlayer();
        expect(player.isReady).toBe(false);
        expect(output.context).toBe(FakeAudioContext.created[0]);
        player.destroy();
        expect(FakeAudioContext.created[0].state).toBe('closed');
        expect(output.context).toBeNull();
        expect(output.destination).toBeNull();
    });

    it('context-is-suspended-after-a-pause-until-the-application-reads-it', () => {
        const { player, output } = createPlayer();
        player.play();
        pauseLongEnoughToSuspend();
        const context = FakeAudioContext.created[0];
        expect(context.suspends).toBe(1);

        expect(output.context).toBe(context);
        player.output.activate();
        expect(context.state).toBe('running');
        pauseLongEnoughToSuspend();
        expect(context.suspends).toBe(1);
        player.destroy();
    });

    it('destination-receives-the-sound', () => {
        const { player, output } = createPlayer();
        const node = FakeAudioContext.created[0].node;
        const target = { context: output.context } as unknown as AudioNode;
        output.destination = target;
        expect(output.destination).toBe(target);
        expect(node.target).toBe(target);
        output.destination = null;
        expect(node.target).toBe(FakeAudioContext.created[0].destination);
        player.destroy();
    });

    it('a-synthesizer-enabled-again-has-a-new-context-and-the-default-destination', () => {
        const { player, output } = createPlayer();
        output.destination = { context: output.context } as unknown as AudioNode;
        worker.reply({ cmd: 'alphasynth.ready' });
        player.isSynthesizerEnabled = false;
        expect(output.context).toBeNull();
        output.destination = {} as AudioNode;
        player.isSynthesizerEnabled = true;
        expect(FakeAudioContext.created.length).toBe(2);
        expect(output.context).toBe(FakeAudioContext.created[1]);
        expect(output.destination).toBeNull();
        player.destroy();
    });
});

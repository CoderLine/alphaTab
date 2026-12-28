import type { ISynthOutput } from '@coderline/alphasynth/player/ISynthOutput';
import { PlayerState } from '@coderline/alphasynth/player/PlayerState';
import { SynthPlayer } from '@coderline/alphasynth/player/SynthPlayer';
import type { AlphaSynthWorkerMessage } from '@coderline/alphasynth/player/SynthWorkerProtocol';
import { EventRecorder } from 'test/test-helpers/EventRecorder';
import { describe, expect, it } from 'vitest';

/**
 * Mock ISynthOutput that captures sent messages and allows simulating
 * messages from the worker.
 *
 * @internal
 */
class SynthPlayerMockSynthOutput implements ISynthOutput {
    readonly sampleRate: number = 44100;
    onMessage: ((msg: AlphaSynthWorkerMessage) => void) | null = null;

    sentMessages: Array<AlphaSynthWorkerMessage> = [];

    sendMessage(msg: AlphaSynthWorkerMessage, _transfer: Array<ArrayBuffer>): void {
        this.sentMessages.push(msg);
    }

    activate(): void {
        /* no-op */
    }

    /** Simulate receiving a message from the worker thread. */
    simulateWorkerMessage(msg: AlphaSynthWorkerMessage): void {
        if (this.onMessage !== null) {
            this.onMessage(msg);
        }
    }
}

describe('SynthPlayer — stateChanged routing', () => {
    it('routes stateChanged(true) to the stateChanged event', () => {
        const player = new SynthPlayer();
        const output = new SynthPlayerMockSynthOutput();
        player.connect(output);
        const recorder = new EventRecorder(player);
        // Drop the fireOnRegister-delivered initial state so the test can
        // focus on the worker-driven transition.
        recorder.clear();

        output.simulateWorkerMessage({ cmd: 'alphasynth.stateChanged', isPlaying: true, stopped: false });

        expect(recorder.stateChanges.length).toBe(1);
        expect(recorder.stateChanges[0].state).toBe(PlayerState.Playing);
        expect(recorder.stateChanges[0].stopped).toBe(false);
        expect(player.state).toBe(PlayerState.Playing);
    });

    it('routes stateChanged(false) to the stateChanged event', () => {
        const player = new SynthPlayer();
        const output = new SynthPlayerMockSynthOutput();
        player.connect(output);
        const recorder = new EventRecorder(player);
        recorder.clear();

        output.simulateWorkerMessage({ cmd: 'alphasynth.stateChanged', isPlaying: false, stopped: true });

        expect(recorder.stateChanges.length).toBe(1);
        expect(recorder.stateChanges[0].state).toBe(PlayerState.Paused);
        expect(recorder.stateChanges[0].stopped).toBe(true);
        expect(player.state).toBe(PlayerState.Paused);
    });

    it('positionUpdate still updates currentPosition', () => {
        const player = new SynthPlayer();
        const output = new SynthPlayerMockSynthOutput();
        player.connect(output);

        output.simulateWorkerMessage({
            cmd: 'alphasynth.positionUpdate',
            currentTick: 1000,
            currentTime: 500,
            endTick: 5000,
            endTime: 2500,
            isSeek: false,
            originalTempo: 90,
            modifiedTempo: 45
        });

        expect(player.currentPosition.currentTick).toBe(1000);
        expect(player.currentPosition.currentTime).toBe(500);
        expect(player.currentPosition.originalTempo).toBe(90);
        expect(player.currentPosition.modifiedTempo).toBe(45);
    });
});

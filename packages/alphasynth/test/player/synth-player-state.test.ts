import type { PlayerStateChangedEventArgs } from '@coderline/alphasynth/player/events/PlayerStateChangedEventArgs';
import type { ISynthOutput } from '@coderline/alphasynth/player/ISynthOutput';
import { PlayerState } from '@coderline/alphasynth/player/PlayerState';
import { SynthPlayer } from '@coderline/alphasynth/player/SynthPlayer';
import type { AlphaSynthWorkerMessage } from '@coderline/alphasynth/player/SynthWorkerProtocol';
import { EventRecorder } from 'test/test-helpers/EventRecorder';
import { describe, expect, it } from 'vitest';

/**
 * @internal
 */
class SynthPlayerStateMockSynthOutput implements ISynthOutput {
    readonly sampleRate: number = 44100;
    onMessage: ((msg: AlphaSynthWorkerMessage) => void) | null = null;

    sendMessage(_msg: AlphaSynthWorkerMessage, _transfer: Array<ArrayBuffer>): void {}
    activate(): void {}

    simulateWorkerMessage(msg: AlphaSynthWorkerMessage): void {
        if (this.onMessage !== null) {
            this.onMessage(msg);
        }
    }
}

describe('SynthPlayer — state + stopped flag', () => {
    it('initial state is Paused; fireOnRegister delivers it on subscribe', () => {
        const player = new SynthPlayer();
        const recorder = new EventRecorder(player);

        expect(player.state).toBe(PlayerState.Paused);
        expect(recorder.stateChanges.length).toBe(1);
        expect(recorder.stateChanges[0].state).toBe(PlayerState.Paused);
        expect(recorder.stateChanges[0].stopped).toBe(false);
    });

    it('play → pause emits (Playing, false) then (Paused, false)', () => {
        const player = new SynthPlayer();
        const output = new SynthPlayerStateMockSynthOutput();
        player.connect(output);
        const recorder = new EventRecorder(player);
        recorder.clear();

        output.simulateWorkerMessage({ cmd: 'alphasynth.stateChanged', isPlaying: true, stopped: false });
        output.simulateWorkerMessage({ cmd: 'alphasynth.stateChanged', isPlaying: false, stopped: false });

        expect(recorder.stateChanges.length).toBe(2);
        expect(recorder.stateChanges[0].state).toBe(PlayerState.Playing);
        expect(recorder.stateChanges[0].stopped).toBe(false);
        expect(recorder.stateChanges[1].state).toBe(PlayerState.Paused);
        expect(recorder.stateChanges[1].stopped).toBe(false);
        expect(player.state).toBe(PlayerState.Paused);
    });

    it('play → stop emits (Playing, false) then (Paused, true)', () => {
        const player = new SynthPlayer();
        const output = new SynthPlayerStateMockSynthOutput();
        player.connect(output);
        const recorder = new EventRecorder(player);
        recorder.clear();

        output.simulateWorkerMessage({ cmd: 'alphasynth.stateChanged', isPlaying: true, stopped: false });
        output.simulateWorkerMessage({ cmd: 'alphasynth.stateChanged', isPlaying: false, stopped: true });

        expect(recorder.stateChanges.length).toBe(2);
        expect(recorder.stateChanges[0].state).toBe(PlayerState.Playing);
        expect(recorder.stateChanges[0].stopped).toBe(false);
        expect(recorder.stateChanges[1].state).toBe(PlayerState.Paused);
        expect(recorder.stateChanges[1].stopped).toBe(true);
        expect(player.state).toBe(PlayerState.Paused);
    });

    it('[PAR-102] natural end routes playbackEnded before stateChanged(Paused, stopped=true)', () => {
        // alphaTab AlphaSynth.ts:565-566: finished.trigger() then stop().
        const player = new SynthPlayer();
        const output = new SynthPlayerStateMockSynthOutput();
        player.connect(output);
        const log: Array<string> = [];
        player.playbackEnded.on(() => log.push('ended'));
        player.stateChanged.on((e: PlayerStateChangedEventArgs) => log.push(`state ${e.state} ${e.stopped}`));
        log.splice(0, log.length);

        output.simulateWorkerMessage({ cmd: 'alphasynth.stateChanged', isPlaying: true, stopped: false });
        output.simulateWorkerMessage({ cmd: 'alphasynth.finished' });
        output.simulateWorkerMessage({ cmd: 'alphasynth.stateChanged', isPlaying: false, stopped: true });

        expect(log).toEqual([`state ${PlayerState.Playing} false`, 'ended', `state ${PlayerState.Paused} true`]);
        expect(player.state).toBe(PlayerState.Paused);
    });

    it('state getter tracks the last stateChanged event', () => {
        const player = new SynthPlayer();
        const output = new SynthPlayerStateMockSynthOutput();
        player.connect(output);

        output.simulateWorkerMessage({ cmd: 'alphasynth.stateChanged', isPlaying: true, stopped: false });
        expect(player.state).toBe(PlayerState.Playing);

        output.simulateWorkerMessage({ cmd: 'alphasynth.stateChanged', isPlaying: false, stopped: true });
        expect(player.state).toBe(PlayerState.Paused);

        output.simulateWorkerMessage({ cmd: 'alphasynth.stateChanged', isPlaying: true, stopped: false });
        expect(player.state).toBe(PlayerState.Playing);
    });
});

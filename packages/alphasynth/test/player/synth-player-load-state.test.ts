import type { ISynthOutput } from '@coderline/alphasynth/player/ISynthOutput';
import { SynthPlayer } from '@coderline/alphasynth/player/SynthPlayer';
import type { AlphaSynthWorkerMessage } from '@coderline/alphasynth/player/SynthWorkerProtocol';
import { EventRecorder } from 'test/test-helpers/EventRecorder';
import { describe, expect, it } from 'vitest';

/**
 * Mock ISynthOutput that captures sent messages and allows simulating
 * worker messages.
 *
 * @internal
 */
class SynthPlayerLoadStateMockSynthOutput implements ISynthOutput {
    readonly sampleRate: number = 44100;
    onMessage: ((msg: AlphaSynthWorkerMessage) => void) | null = null;

    sendMessage(_msg: AlphaSynthWorkerMessage, _transfer: Array<ArrayBuffer>): void {
        /* no-op */
    }

    activate(): void {
        /* no-op */
    }

    simulateWorkerMessage(msg: AlphaSynthWorkerMessage): void {
        if (this.onMessage !== null) {
            this.onMessage(msg);
        }
    }
}

describe('SynthPlayer — raw load-state exposure', () => {
    it('initialises with isMidiLoaded=false and numberOfSoundFontsLoaded=0', () => {
        const player = new SynthPlayer();
        const recorder = new EventRecorder(player);

        expect(player.isMidiLoaded).toBe(false);
        expect(player.numberOfSoundFontsLoaded).toBe(0);
        expect(recorder.midiLoadedCalls).toBe(0);
        expect(recorder.soundFontCountChanges.length).toBe(0);
    });

    it('increments count on each bankLoaded and fires soundFontCountChanged', () => {
        const player = new SynthPlayer();
        const output = new SynthPlayerLoadStateMockSynthOutput();
        player.connect(output);
        const recorder = new EventRecorder(player);

        output.simulateWorkerMessage({ cmd: 'alphasynth.bankLoaded' });
        output.simulateWorkerMessage({ cmd: 'alphasynth.bankLoaded' });

        expect(player.numberOfSoundFontsLoaded).toBe(2);
        expect(recorder.soundFontCountChanges).toEqual([1, 2]);
    });

    it('decrements count on bankRemoved and fires soundFontCountChanged', () => {
        const player = new SynthPlayer();
        const output = new SynthPlayerLoadStateMockSynthOutput();
        player.connect(output);
        const recorder = new EventRecorder(player);

        output.simulateWorkerMessage({ cmd: 'alphasynth.bankLoaded' });
        output.simulateWorkerMessage({ cmd: 'alphasynth.bankLoaded' });
        output.simulateWorkerMessage({ cmd: 'alphasynth.bankRemoved', bankId: 1 });

        expect(player.numberOfSoundFontsLoaded).toBe(1);
        expect(recorder.soundFontCountChanges).toEqual([1, 2, 1]);
    });

    it('clamps bank count at 0 on spurious bankRemoved', () => {
        const player = new SynthPlayer();
        const output = new SynthPlayerLoadStateMockSynthOutput();
        player.connect(output);
        const recorder = new EventRecorder(player);

        output.simulateWorkerMessage({ cmd: 'alphasynth.bankRemoved', bankId: 42 });

        expect(player.numberOfSoundFontsLoaded).toBe(0);
        expect(recorder.soundFontCountChanges).toEqual([0]);
    });

    it('sets isMidiLoaded=true on midiLoaded and fires the midiLoaded event', () => {
        const player = new SynthPlayer();
        const output = new SynthPlayerLoadStateMockSynthOutput();
        player.connect(output);
        const recorder = new EventRecorder(player);

        output.simulateWorkerMessage({
            cmd: 'alphasynth.midiLoaded',
            endTick: 0,
            endTime: 0,
            originalTempo: 120,
            modifiedTempo: 120
        });

        expect(player.isMidiLoaded).toBe(true);
        expect(recorder.midiLoadedCalls).toBe(1);
    });

    it('keeps load states independent — MIDI can load with zero soundfonts', () => {
        const player = new SynthPlayer();
        const output = new SynthPlayerLoadStateMockSynthOutput();
        player.connect(output);

        output.simulateWorkerMessage({
            cmd: 'alphasynth.midiLoaded',
            endTick: 0,
            endTime: 0,
            originalTempo: 120,
            modifiedTempo: 120
        });

        expect(player.isMidiLoaded).toBe(true);
        expect(player.numberOfSoundFontsLoaded).toBe(0);
    });

    it('fireOnRegister: late midiLoaded subscriber receives an immediate fire when MIDI is already loaded', () => {
        const player = new SynthPlayer();
        const output = new SynthPlayerLoadStateMockSynthOutput();
        player.connect(output);

        output.simulateWorkerMessage({
            cmd: 'alphasynth.midiLoaded',
            endTick: 0,
            endTime: 0,
            originalTempo: 120,
            modifiedTempo: 120
        });

        // Recorder attaches AFTER the worker has already reported midiLoaded.
        const recorder = new EventRecorder(player);
        expect(recorder.midiLoadedCalls).toBe(1);
        expect(recorder.bankLoadedCalls).toBe(0);
    });

    it('fireOnRegister: late bankLoaded subscriber receives an immediate fire when at least one bank is loaded', () => {
        const player = new SynthPlayer();
        const output = new SynthPlayerLoadStateMockSynthOutput();
        player.connect(output);

        output.simulateWorkerMessage({ cmd: 'alphasynth.bankLoaded' });

        const recorder = new EventRecorder(player);
        expect(recorder.bankLoadedCalls).toBe(1);
    });
});

import type { ISynthOutput } from '@coderline/alphasynth/player/ISynthOutput';
import { SynthPlayer } from '@coderline/alphasynth/player/SynthPlayer';
import type { AlphaSynthWorkerMessage } from '@coderline/alphasynth/player/SynthWorkerProtocol';
import { EventRecorder } from 'test/test-helpers/EventRecorder';
import { describe, expect, it } from 'vitest';

/**
 * @internal
 */
class SynthPlayerLoadErrorsMockSynthOutput implements ISynthOutput {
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

describe('SynthPlayer — load failure routing', () => {
    it('routes soundFontLoadFailed to the soundFontLoadFailed event with the message', () => {
        const player = new SynthPlayer();
        const output = new SynthPlayerLoadErrorsMockSynthOutput();
        player.connect(output);
        const recorder = new EventRecorder(player);

        output.simulateWorkerMessage({
            cmd: 'alphasynth.soundFontLoadFailed',
            message: 'Invalid SF2 header: expected RIFF'
        });

        expect(recorder.soundFontLoadFailedEvents.length).toBe(1);
        expect(recorder.soundFontLoadFailedEvents[0].message).toBe('Invalid SF2 header: expected RIFF');
    });

    it('does NOT change numberOfSoundFontsLoaded on soundFontLoadFailed', () => {
        const player = new SynthPlayer();
        const output = new SynthPlayerLoadErrorsMockSynthOutput();
        player.connect(output);
        const recorder = new EventRecorder(player);

        output.simulateWorkerMessage({ cmd: 'alphasynth.bankLoaded' });
        output.simulateWorkerMessage({ cmd: 'alphasynth.soundFontLoadFailed', message: 'bad' });

        expect(player.numberOfSoundFontsLoaded).toBe(1);
        expect(recorder.soundFontCountChanges).toEqual([1]);
    });

    it('routes midiLoadFailed and resets isMidiLoaded', () => {
        const player = new SynthPlayer();
        const output = new SynthPlayerLoadErrorsMockSynthOutput();
        player.connect(output);
        const recorder = new EventRecorder(player);

        // First load succeeds.
        output.simulateWorkerMessage({
            cmd: 'alphasynth.midiLoaded',
            endTick: 0,
            endTime: 0,
            originalTempo: 120,
            modifiedTempo: 120
        });
        expect(player.isMidiLoaded).toBe(true);

        // Subsequent load fails.
        output.simulateWorkerMessage({
            cmd: 'alphasynth.midiLoadFailed',
            message: 'Malformed event at tick 0'
        });

        expect(player.isMidiLoaded).toBe(false);
        expect(recorder.midiLoadFailedEvents.length).toBe(1);
        expect(recorder.midiLoadFailedEvents[0].message).toBe('Malformed event at tick 0');
        expect(recorder.midiLoadedCalls).toBe(1);
    });

    it('does NOT fire midiLoaded when midiLoadFailed arrives without a prior success', () => {
        const player = new SynthPlayer();
        const output = new SynthPlayerLoadErrorsMockSynthOutput();
        player.connect(output);
        const recorder = new EventRecorder(player);

        output.simulateWorkerMessage({ cmd: 'alphasynth.midiLoadFailed', message: 'bad events' });

        expect(player.isMidiLoaded).toBe(false);
        expect(recorder.midiLoadedCalls).toBe(0);
        expect(recorder.midiLoadFailedEvents.length).toBe(1);
        expect(recorder.midiLoadFailedEvents[0].message).toBe('bad events');
    });
});

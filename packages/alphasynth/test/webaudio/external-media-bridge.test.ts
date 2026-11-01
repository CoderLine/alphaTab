import type { ISynthOutput } from '@coderline/alphasynth/player/ISynthOutput';
import { PlaybackMode } from '@coderline/alphasynth/player/PlaybackMode';
import { SynthPlayer } from '@coderline/alphasynth/player/SynthPlayer';
import type { AlphaSynthWorkerMessage } from '@coderline/alphasynth/player/SynthWorkerProtocol';
import { ExternalMediaBridge } from '@coderline/alphasynth/webaudio/ExternalMediaBridge';
import type { IExternalMediaHandler } from '@coderline/alphasynth/webaudio/IExternalMediaHandler';
import { describe, expect, it } from 'vitest';

class FakeMedia extends EventTarget {
    currentTime = 0;
    playbackRate = 1;
    duration = Number.NaN;

    asElement(): HTMLMediaElement {
        return this as unknown as HTMLMediaElement;
    }
}

class FakeHandler implements IExternalMediaHandler {
    calls: string[] = [];
    currentTimeMs = 0;
    durationMs = 0;

    play(): void {
        this.calls.push('play');
    }
    pause(): void {
        this.calls.push('pause');
    }
    seek(timeMs: number): void {
        this.calls.push(`seek ${timeMs}`);
    }
    setRate(rate: number): void {
        this.calls.push(`rate ${rate}`);
    }
}

class RecordingOutput implements ISynthOutput {
    readonly sampleRate = 44100;
    onMessage: ((msg: AlphaSynthWorkerMessage) => void) | null = null;
    sent: AlphaSynthWorkerMessage[] = [];

    sendMessage(msg: AlphaSynthWorkerMessage): void {
        this.sent.push(msg);
    }
    activate(): void {}

    cmds(): string[] {
        return this.sent.map(m => m.cmd);
    }
}

function setup(duration: number = Number.NaN) {
    const player = new SynthPlayer();
    const output = new RecordingOutput();
    player.connect(output);
    const media = new FakeMedia();
    media.duration = duration;
    const handler = new FakeHandler();
    const bridge = new ExternalMediaBridge(player, handler, media.asElement());
    output.sent.length = 0;
    return { player, output, media, handler, bridge };
}

describe('ExternalMediaBridge', () => {
    it('reports ExternalClockOnly as its mode', () => {
        expect(setup().bridge.mode).toBe(PlaybackMode.ExternalClockOnly);
    });

    it('forwards timeupdate in milliseconds', () => {
        const { output, media } = setup();
        media.currentTime = 2.5;
        media.dispatchEvent(new Event('timeupdate'));
        expect(output.sent).toEqual([{ cmd: 'alphasynth.externalTimeUpdate', timeMs: 2500 }]);
    });

    it('forwards ratechange and durationchange, ignoring a non-finite duration', () => {
        const { output, media } = setup();
        media.playbackRate = 1.5;
        media.dispatchEvent(new Event('ratechange'));
        media.duration = Number.POSITIVE_INFINITY;
        media.dispatchEvent(new Event('durationchange'));
        media.duration = 12;
        media.dispatchEvent(new Event('durationchange'));
        expect(output.sent).toEqual([
            { cmd: 'alphasynth.setExternalRate', rate: 1.5 },
            { cmd: 'alphasynth.setBackingTrackDuration', durationMs: 12000 }
        ]);
    });

    it('pushes an already known duration on construction', () => {
        const player = new SynthPlayer();
        const output = new RecordingOutput();
        player.connect(output);
        const media = new FakeMedia();
        media.duration = 30;
        new ExternalMediaBridge(player, new FakeHandler(), media.asElement());
        expect(output.sent).toEqual([{ cmd: 'alphasynth.setBackingTrackDuration', durationMs: 30000 }]);
    });

    it('stops the player when the media ends', () => {
        const { output, media } = setup();
        media.dispatchEvent(new Event('ended'));
        expect(output.cmds()).toEqual(['alphasynth.stop']);
    });

    it('delegates transport calls to the handler and the player', () => {
        const { output, handler, bridge } = setup();
        bridge.play();
        bridge.pause();
        bridge.seek(1500);
        bridge.setRate(0.5);
        expect(handler.calls).toEqual(['play', 'pause', 'seek 1500', 'rate 0.5']);
        expect(output.cmds()).toEqual([
            'alphasynth.play',
            'alphasynth.pause',
            'alphasynth.externalTimeUpdate',
            'alphasynth.setExternalRate'
        ]);
    });

    it('moves the media when the worker asks for a seek', () => {
        const { output, handler } = setup();
        output.onMessage!({ cmd: 'alphasynth.externalSeek', timeMs: 4200 });
        expect(handler.calls).toEqual(['seek 4200']);
    });

    it('pauses the media when the player leaves the playing state, not on attach', () => {
        const { output, handler } = setup();
        expect(handler.calls).toEqual([]);
        output.onMessage!({ cmd: 'alphasynth.stateChanged', isPlaying: true, stopped: false });
        expect(handler.calls).toEqual([]);
        output.onMessage!({ cmd: 'alphasynth.stateChanged', isPlaying: false, stopped: true });
        expect(handler.calls).toEqual(['pause']);
    });

    it('stops reacting after dispose', () => {
        const { output, media, handler, bridge } = setup();
        bridge.dispose();
        bridge.dispose();
        media.dispatchEvent(new Event('timeupdate'));
        media.dispatchEvent(new Event('ended'));
        output.onMessage!({ cmd: 'alphasynth.externalSeek', timeMs: 1 });
        output.onMessage!({ cmd: 'alphasynth.stateChanged', isPlaying: false, stopped: true });
        expect(output.sent).toEqual([]);
        expect(handler.calls).toEqual([]);
    });
});

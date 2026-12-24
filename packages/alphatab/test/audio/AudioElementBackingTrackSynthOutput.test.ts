/**
 * Tests for the HTMLAudioElement based backing track output. Uses a fake audio element
 * and stubbed browser globals, so web-only.
 *
 * @target web
 */

import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { type ILogger, Logger } from '@coderline/alphatab/Logger';
import { LogLevel } from '@coderline/alphatab/LogLevel';
import { AlphaSynthMidiFileHandler } from '@coderline/alphatab/midi/AlphaSynthMidiFileHandler';
import { MidiFile } from '@coderline/alphatab/midi/MidiFile';
import { MidiFileGenerator } from '@coderline/alphatab/midi/MidiFileGenerator';
import { AudioElementBackingTrackSynthOutput } from '@coderline/alphatab/platform/javascript/AudioElementBackingTrackSynthOutput';
import { Settings } from '@coderline/alphatab/Settings';
import type { IAlphaSynth } from '@coderline/alphatab/synth/IAlphaSynth';
import { PlayerState } from '@coderline/alphatab/synth/PlayerState';
import { InProcessSynthOutputFactory } from 'test/audio/InProcessSynthOutput';
import { WarningCollectingLogger } from 'test/WarningCollectingLogger';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Rejects every play request with the given error and lets tests wait until the output handled them.
 */
class RejectedPlayRequests {
    private readonly _error: DOMException;
    private readonly _requests: Promise<void>[] = [];

    public constructor(error: DOMException) {
        this._error = error;
    }

    public readonly play = (): Promise<void> => {
        const request = Promise.reject(this._error);
        this._requests.push(request);
        return request;
    };

    /**
     * Resolves after the rejection handlers the output attached to the requests made so far have run,
     * as handlers of one promise run in the order they were attached.
     */
    public async handled(): Promise<void> {
        expect(this._requests.length).toBeGreaterThan(0);
        for (const request of this._requests) {
            await request.catch(() => {});
        }
    }
}

describe('AudioElementBackingTrackSynthOutputTests', () => {
    let previousLogger: ILogger;
    let previousLogLevel: LogLevel;
    let logger: WarningCollectingLogger;

    beforeEach(() => {
        previousLogger = Logger.log;
        previousLogLevel = Logger.logLevel;
        logger = new WarningCollectingLogger();
        Logger.log = logger;
        // other test files in the same worker may have lowered the global log level
        Logger.logLevel = LogLevel.Info;
        vi.stubGlobal('window', {
            setInterval: () => 1,
            clearInterval: () => {}
        });
    });

    afterEach(() => {
        Logger.log = previousLogger;
        Logger.logLevel = previousLogLevel;
        vi.unstubAllGlobals();
    });

    function createOutput(playResult: () => Promise<void>): AudioElementBackingTrackSynthOutput {
        const output = new AudioElementBackingTrackSynthOutput();
        output.audioElement = {
            play: playResult,
            pause: () => {}
        } as unknown as HTMLAudioElement;
        return output;
    }

    it('volume-above-the-limit-of-the-element-plays-at-full-volume', () => {
        const output = createOutput(() => Promise.resolve());
        let volume = 0.5;
        Object.defineProperty(output.audioElement, 'volume', {
            get: () => volume,
            set: (value: number) => {
                if (value < 0 || value > 1) {
                    throw new DOMException('The volume provided is outside the range [0, 1].', 'IndexSizeError');
                }
                volume = value;
            }
        });
        output.masterVolume = 1.5;
        expect(output.masterVolume).toBe(1);
    });

    it('interrupted-play-is-silent', async () => {
        const requests = new RejectedPlayRequests(
            new DOMException('The play() request was interrupted by a call to pause().', 'AbortError')
        );
        const output = createOutput(requests.play);

        output.play();
        output.pause();
        await requests.handled();

        expect(logger.warnings).toEqual([]);
    });

    const audioElementListeners = new Map<string, () => void>();

    /** 8 bars at 120 bpm: 16 s. */
    function songMidi(): MidiFile {
        const score = ScoreLoader.loadAlphaTex('\\tempo 120 . C4.1 | C4.1 | C4.1 | C4.1 | C4.1 | C4.1 | C4.1 | C4.1');
        const midi = new MidiFile();
        new MidiFileGenerator(score, new Settings(), new AlphaSynthMidiFileHandler(midi)).generate();
        return midi;
    }

    function createPlayer(
        playResult: () => Promise<void>,
        durationSeconds: number = 10,
        playsOn: boolean = false
    ): IAlphaSynth {
        audioElementListeners.clear();
        const audioElement = {
            style: {},
            duration: durationSeconds,
            currentTime: 0,
            paused: !playsOn,
            ended: !playsOn,
            play: playResult,
            pause: () => {},
            addEventListener: (type: string, listener: () => void) => {
                audioElementListeners.set(type, listener);
            }
        };
        vi.stubGlobal('document', {
            createElement: () => audioElement,
            body: { appendChild: () => {} }
        });
        const player = AudioElementBackingTrackSynthOutput.createPlayer(
            new InProcessSynthOutputFactory(),
            new Settings()
        );
        player.loadMidiFile(songMidi());
        return player;
    }

    it('rejected-play-pauses-player', async () => {
        const requests = new RejectedPlayRequests(
            new DOMException('play() failed because the user did not interact.', 'NotAllowedError')
        );
        const player = createPlayer(requests.play);
        const states: PlayerState[] = [];
        player.stateChanged.on(e => states.push(e.state));

        expect(player.play()).toBe(true);
        await requests.handled();

        // the first state is the replay of the current one on subscription
        expect(states).toEqual([PlayerState.Paused, PlayerState.Playing, PlayerState.Paused]);
        expect(player.state).toBe(PlayerState.Paused);
    });

    it('interrupted-play-keeps-player-state', async () => {
        const requests = new RejectedPlayRequests(
            new DOMException('The play() request was interrupted by a new load request.', 'AbortError')
        );
        const player = createPlayer(requests.play);

        player.play();
        await requests.handled();

        expect(player.state).toBe(PlayerState.Playing);
    });

    it('failed-play-is-logged', async () => {
        const requests = new RejectedPlayRequests(
            new DOMException('play() failed because the user did not interact.', 'NotAllowedError')
        );
        const output = createOutput(requests.play);

        output.play();
        await requests.handled();

        expect(logger.warnings).toEqual(['BackingTrack: Starting audio playback failed']);
    });

    it('ended-media-shorter-than-the-song-stops-player', async () => {
        const player = createPlayer(() => Promise.resolve());
        const states: PlayerState[] = [];
        const stopped: boolean[] = [];
        player.stateChanged.on(e => {
            states.push(e.state);
            stopped.push(e.stopped);
        });
        let finished = 0;
        player.finished.on(() => {
            finished++;
        });

        expect(player.play()).toBe(true);
        audioElementListeners.get('ended')!();

        // the first state is the replay of the current one on subscription
        expect(states).toEqual([PlayerState.Paused, PlayerState.Playing, PlayerState.Paused]);
        expect(stopped[stopped.length - 1]).toBe(true);
        expect(finished).toBe(0);
    });

    it('ended-media-at-the-song-end-finishes-the-song', async () => {
        const player = createPlayer(() => Promise.resolve(), 16);
        const stopped: boolean[] = [];
        player.stateChanged.on(e => {
            stopped.push(e.stopped);
        });
        let finished = 0;
        player.finished.on(() => {
            finished++;
        });

        expect(player.play()).toBe(true);
        audioElementListeners.get('ended')!();

        expect(finished).toBe(1);
        expect(player.state).toBe(PlayerState.Paused);
        expect(stopped[stopped.length - 1]).toBe(true);
        expect(player.tickPosition).toBe(0);
    });

    it('ended-of-an-element-playing-on-after-a-seek-is-ignored', async () => {
        const player = createPlayer(() => Promise.resolve(), 16, true);
        let finished = 0;
        player.finished.on(() => {
            finished++;
        });

        expect(player.play()).toBe(true);
        audioElementListeners.get('ended')!();

        expect(finished).toBe(0);
        expect(player.state).toBe(PlayerState.Playing);
    });
});

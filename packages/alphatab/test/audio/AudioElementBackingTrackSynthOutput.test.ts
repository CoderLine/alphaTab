/**
 * Tests for the HTMLAudioElement based backing track output. Uses a fake audio element
 * and stubbed browser globals, so web-only.
 *
 * @target web
 */

import { type AlphaTabError, AlphaTabErrorType } from '@coderline/alphatab/AlphaTabError';
import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { type ILogger, Logger } from '@coderline/alphatab/Logger';
import { LogLevel } from '@coderline/alphatab/LogLevel';
import { AlphaSynthMidiFileHandler } from '@coderline/alphatab/midi/AlphaSynthMidiFileHandler';
import { MidiFile } from '@coderline/alphatab/midi/MidiFile';
import { MidiFileGenerator } from '@coderline/alphatab/midi/MidiFileGenerator';
import { BackingTrack } from '@coderline/alphatab/model/BackingTrack';
import { Score } from '@coderline/alphatab/model/Score';
import { PlayerMode } from '@coderline/alphatab/PlayerSettings';
import { AudioElementBackingTrackSynthOutput } from '@coderline/alphatab/platform/javascript/AudioElementBackingTrackSynthOutput';
import { Settings } from '@coderline/alphatab/Settings';
import type { IAlphaSynth } from '@coderline/alphatab/synth/IAlphaSynth';
import { PlayerState } from '@coderline/alphatab/synth/PlayerState';
import { InProcessSynthOutputFactory, type ManualSynthTime } from 'test/audio/InProcessSynthOutput';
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
        const output = new AudioElementBackingTrackSynthOutput(() => {});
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
            new Settings(),
            () => {}
        );
        player.loadMidiFile(songMidi());
        return player;
    }

    /** An audio element which loads nothing on its own: the tests raise its events. */
    class LoadingAudioElement extends EventTarget {
        // biome-ignore lint/style/useNamingConvention: the name of the DOM constant
        public readonly HAVE_CURRENT_DATA = 2;
        public readonly style = {};
        public readonly calls: string[] = [];
        public readonly duration = 16;
        public readyState = 0;
        public playbackRate = 1;
        public volume = 1;
        public error: { code: number; message: string } | null = null;
        public playResult: () => Promise<void> = () => Promise.resolve();
        private _src = '';
        private _currentTime = 0;

        public get src(): string {
            return this._src;
        }

        public set src(value: string) {
            this._src = value;
            this.load();
        }

        public get currentTime(): number {
            return this._currentTime;
        }

        public set currentTime(value: number) {
            this._currentTime = value;
            this.calls.push(`time ${value}`);
        }

        public load(): void {
            this.calls.push('load');
            this.error = null;
            this.playbackRate = 1;
        }

        public play(): Promise<void> {
            this.calls.push('play');
            return this.playResult();
        }

        public pause(): void {}

        public fail(): void {
            this.error = { code: 4, message: 'unsupported' };
            this.dispatchEvent(new Event('error'));
        }
    }

    function createLoadingPlayer(
        mode: PlayerMode = PlayerMode.EnabledBackingTrack,
        errors: AlphaTabError[] = []
    ): { audio: LoadingAudioElement; player: IAlphaSynth; time: ManualSynthTime } {
        const audio = new LoadingAudioElement();
        vi.stubGlobal('document', {
            createElement: () => audio,
            body: { appendChild: () => {}, removeChild: () => {} }
        });
        const settings = new Settings();
        settings.player.playerMode = mode;
        const outputs = new InProcessSynthOutputFactory();
        const player = AudioElementBackingTrackSynthOutput.createPlayer(outputs, settings, e => errors.push(e));
        player.loadMidiFile(songMidi());
        return { audio, player, time: outputs.time };
    }

    function scoreWithRecording(...file: number[]): Score {
        const score = new Score();
        score.backingTrack = new BackingTrack();
        score.backingTrack.rawAudioFile = new Uint8Array(file);
        return score;
    }

    it('start-time-is-set-on-play', () => {
        const { audio, player } = createLoadingPlayer();
        player.loadBackingTrack(scoreWithRecording(1));
        player.timePosition = 4000;
        audio.dispatchEvent(new Event('timeupdate'));

        expect(player.timePosition).toBe(4000);
        expect(audio.calls).toEqual(['load']);

        player.play();
        expect(audio.calls).toEqual(['load', 'time 4', 'play']);
        player.timePosition = 6000;
        expect(audio.calls).toEqual(['load', 'time 4', 'play', 'time 6']);
    });

    it('start-time-chosen-before-the-recording-is-loaded-is-set-on-play', () => {
        const { audio, player } = createLoadingPlayer();
        player.timePosition = 4000;
        player.loadBackingTrack(scoreWithRecording(1));
        audio.dispatchEvent(new Event('timeupdate'));
        expect(player.timePosition).toBe(4000);
        expect(audio.calls).toEqual(['load']);

        player.play();
        expect(audio.calls).toEqual(['load', 'time 4', 'play']);
    });

    it('start-time-is-kept-when-playing-before-the-recording-is-loaded', async () => {
        const { audio, player } = createLoadingPlayer();
        const requests = new RejectedPlayRequests(new DOMException('no user action', 'NotAllowedError'));
        player.timePosition = 4000;
        audio.playResult = requests.play;
        player.play();
        await requests.handled();
        audio.dispatchEvent(new Event('timeupdate'));
        expect(player.timePosition).toBe(4000);

        audio.playResult = () => Promise.resolve();
        player.play();
        player.timePosition = 6000;
        player.loadBackingTrack(scoreWithRecording(1));
        expect(audio.calls.filter(c => c.startsWith('time'))).toEqual([]);
        audio.dispatchEvent(new Event('loadeddata'));
        expect(audio.calls[audio.calls.length - 1]).toBe('time 6');
        expect(player.timePosition).toBe(6000);
    });

    it('start-time-is-set-once-sound-data-is-loaded', () => {
        const { audio, player } = createLoadingPlayer();
        player.loadBackingTrack(scoreWithRecording(1));
        player.timePosition = 4000;
        audio.dispatchEvent(new Event('loadeddata'));
        player.play();
        expect(audio.calls).toEqual(['load', 'time 4', 'play']);
    });

    it('refused-start-without-sound-data-loads-again', async () => {
        const { audio, player } = createLoadingPlayer();
        const requests = new RejectedPlayRequests(new DOMException('no user action', 'NotAllowedError'));
        player.playbackSpeed = 0.5;
        player.loadBackingTrack(scoreWithRecording(1));
        player.timePosition = 4000;
        audio.playResult = requests.play;
        player.play();
        await requests.handled();
        expect(player.state).toBe(PlayerState.Paused);
        expect(audio.playbackRate).toBe(0.5);

        audio.playResult = () => Promise.resolve();
        player.play();
        const time = audio.calls[1];
        expect(audio.calls).toEqual(['load', time, 'play', 'load', time, 'play']);
        expect(player.state).toBe(PlayerState.Playing);
    });

    it('refused-start-with-sound-data-loads-nothing', async () => {
        const { audio, player } = createLoadingPlayer();
        const requests = new RejectedPlayRequests(new DOMException('no user action', 'NotAllowedError'));
        player.loadBackingTrack(scoreWithRecording(1));
        audio.readyState = 4;
        audio.playResult = requests.play;
        player.play();
        await requests.handled();
        expect(audio.calls).toEqual(['load', 'time 0', 'play']);
    });

    it('recording-gets-the-type-of-its-content', () => {
        const create = vi.spyOn(URL, 'createObjectURL');
        try {
            const { player } = createLoadingPlayer();
            const text = (value: string) => Array.from(value, c => c.charCodeAt(0));
            const type = (...file: number[]) => {
                player.loadBackingTrack(scoreWithRecording(...file));
                return (create.mock.lastCall![0] as Blob).type;
            };
            // a tag of 128 bytes
            const id3 = [...text('ID3'), 4, 0, 0, 0, 0, 1, 0, ...new Array<number>(128).fill(0)];
            expect(type(...text('OggS'))).toBe('audio/ogg');
            expect(type(0xff, 0xfb, 0x90, 0)).toBe('audio/mpeg');
            expect(type(0xff, 0xf1, 0x50, 0)).toBe('');
            expect(type(...id3, 0xff, 0xfb, 0x90, 0)).toBe('audio/mpeg');
            expect(type(...id3, 0, 0, 0, 0)).toBe('audio/mpeg');
            expect(type(...id3, 0xff, 0xf1, 0x50, 0)).toBe('');
            expect(type(...id3, ...text('fLaC'))).toBe('audio/flac');
            expect(type(...text('fLaC'))).toBe('audio/flac');
            expect(type(0, 0, 0, 32, ...text('ftypM4A '))).toBe('audio/mp4');
            expect(type(...text('FORM1234AIFF'))).toBe('audio/aiff');
            expect(type(...text('FORM1234AIFC'))).toBe('audio/aiff');
            expect(type(...text('RIFF1234WAVE'))).toBe('audio/wav');
            expect(type(...text('RIFF1234AVI '))).toBe('');
            expect(type(...text('hello'))).toBe('');
            expect(type()).toBe('');
        } finally {
            create.mockRestore();
        }
    });

    it('unplayable-recording-is-reported-once-and-pauses', async () => {
        const errors: AlphaTabError[] = [];
        const { audio, player } = createLoadingPlayer(PlayerMode.EnabledBackingTrack, errors);
        const score = scoreWithRecording(1);
        const requests = new RejectedPlayRequests(new DOMException('unsupported', 'NotSupportedError'));
        audio.playResult = requests.play;
        player.loadBackingTrack(score);
        player.play();
        audio.fail();
        await requests.handled();
        expect(player.state).toBe(PlayerState.Paused);
        expect(errors.map(e => e.type)).toEqual([AlphaTabErrorType.BackingTrack]);
        expect(logger.warnings).toEqual([]);

        const calls = audio.calls.length;
        player.play();
        expect(player.state).toBe(PlayerState.Paused);
        expect(audio.calls.length).toBe(calls);

        player.loadBackingTrack(score);
        audio.fail();
        expect(errors.length).toBe(1);

        player.loadBackingTrack(scoreWithRecording(1));
        audio.fail();
        expect(errors.length).toBe(2);

        const withoutRecording = new Score();
        withoutRecording.backingTrack = new BackingTrack();
        player.loadBackingTrack(withoutRecording);
        audio.fail();
        expect(errors.length).toBe(2);
    });

    it('synthesizer-goes-on-with-unplayable-recording', () => {
        const { audio, player, time } = createLoadingPlayer(PlayerMode.EnabledBackingTrackWithSynthesizer);
        player.loadBackingTrack(scoreWithRecording(1));
        player.play();
        audio.fail();
        time.advance(1000);
        audio.dispatchEvent(new Event('timeupdate'));
        time.advance(1000);
        expect(player.timePosition).toBeGreaterThan(1900);
        expect(player.timePosition).toBeLessThanOrEqual(2000);
        expect(player.state).toBe(PlayerState.Playing);

        player.isSynthesizerEnabled = false;
        expect(player.state).toBe(PlayerState.Paused);
    });

    it('recording-plays-after-an-unplayable-one', () => {
        const { audio, player } = createLoadingPlayer(PlayerMode.EnabledBackingTrackWithSynthesizer);
        player.loadBackingTrack(scoreWithRecording(1));
        audio.fail();
        player.loadBackingTrack(scoreWithRecording(2));
        player.play();
        audio.currentTime = 1;
        audio.dispatchEvent(new Event('timeupdate'));
        expect(player.timePosition).toBe(1000);

        player.isSynthesizerEnabled = false;
        expect(player.state).toBe(PlayerState.Playing);
        audio.currentTime = 2;
        audio.dispatchEvent(new Event('timeupdate'));
        expect(player.timePosition).toBe(2000);
    });

    it('destroyed-player-ignores-the-audio-element', () => {
        const errors: AlphaTabError[] = [];
        const { audio, player } = createLoadingPlayer(PlayerMode.EnabledBackingTrack, errors);
        player.loadBackingTrack(scoreWithRecording(1));
        const revoke = vi.spyOn(URL, 'revokeObjectURL');
        player.destroy();
        audio.dispatchEvent(new Event('loadeddata'));
        audio.fail();
        expect(audio.calls).toEqual(['load']);
        expect(errors).toEqual([]);
        expect(revoke).toHaveBeenCalledExactlyOnceWith(audio.src);
        revoke.mockRestore();
    });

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

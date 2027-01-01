import type { AlphaTabApiBase } from '@coderline/alphatab/AlphaTabApiBase';
import { AlphaTabError } from '@coderline/alphatab/AlphaTabError';
import {
    EventEmitter,
    EventEmitterOfT,
    type IEventEmitter,
    type IEventEmitterOfT
} from '@coderline/alphatab/EventEmitter';
import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { LogLevel } from '@coderline/alphatab/LogLevel';
import { AlphaSynthMidiFileHandler } from '@coderline/alphatab/midi/AlphaSynthMidiFileHandler';
import type { MidiEventType } from '@coderline/alphatab/midi/MidiEvent';
import { MidiFile } from '@coderline/alphatab/midi/MidiFile';
import { MidiFileGenerator } from '@coderline/alphatab/midi/MidiFileGenerator';
import type { Score } from '@coderline/alphatab/model/Score';
import { PlayerMode } from '@coderline/alphatab/PlayerSettings';
import { Settings } from '@coderline/alphatab/Settings';
import { AlphaSynth } from '@coderline/alphatab/synth/AlphaSynth';
import { ExternalMediaSynthOutput } from '@coderline/alphatab/synth/ExternalMediaSynthOutput';
import type { BackingTrackSyncPoint, IAlphaSynth } from '@coderline/alphatab/synth/IAlphaSynth';
import {
    AudioExportChunk,
    AudioExportOptions,
    type IAudioExporter,
    type IAudioExporterWorker
} from '@coderline/alphatab/synth/IAudioExporter';
import type { ISynthOutput, ISynthOutputDevice } from '@coderline/alphatab/synth/ISynthOutput';
import type { MidiEventsPlayedEventArgs } from '@coderline/alphatab/synth/MidiEventsPlayedEventArgs';
import type { PlaybackRange } from '@coderline/alphatab/synth/PlaybackRange';
import type { PlaybackRangeChangedEventArgs } from '@coderline/alphatab/synth/PlaybackRangeChangedEventArgs';
import { PlayerState } from '@coderline/alphatab/synth/PlayerState';
import type { PlayerStateChangedEventArgs } from '@coderline/alphatab/synth/PlayerStateChangedEventArgs';
import { PositionChangedEventArgs } from '@coderline/alphatab/synth/PositionChangedEventArgs';
import {
    type ISynthPlayerOutputFactory,
    SynthPlayerFactory
} from '@coderline/alphatab/synth/player/SynthPlayerFactory';
import { Completion } from 'test/Completion';
import { InProcessSynthOutputFactory } from 'test/audio/InProcessSynthOutput';
import { TestOutput } from 'test/audio/TestOutput';
import { TestPlatform } from 'test/TestPlatform';
import { TestPlatformFacade } from 'test/TestPlatformFacade';
import { TestUiFacade } from 'test/visualTests/TestUiFacade';
import { describe, expect, it } from 'vitest';

/**
 * An output device of the {@link PlayerContractTestPlayer}.
 * @internal
 */
class PlayerContractTestDevice implements ISynthOutputDevice {
    public readonly deviceId: string;
    public readonly label: string;
    public readonly isDefault: boolean;

    public constructor(deviceId: string) {
        this.deviceId = deviceId;
        this.label = deviceId;
        this.isDefault = false;
    }
}

/**
 * The exporter of the {@link PlayerContractTestPlayer}: records the song it is initialized with and
 * renders one empty chunk.
 * @internal
 */
class PlayerContractTestExporter implements IAudioExporterWorker {
    private readonly _player: PlayerContractTestPlayer;
    private _rendered: boolean = false;

    public constructor(player: PlayerContractTestPlayer) {
        this._player = player;
    }

    public async initialize(
        options: AudioExportOptions,
        midi: MidiFile,
        _syncPoints: BackingTrackSyncPoint[],
        _transpositionPitches: Map<number, number>
    ): Promise<void> {
        this._player.exportOptions.push(options);
        this._player.exportMidis.push(midi);
    }

    public async render(_milliseconds: number): Promise<AudioExportChunk | undefined> {
        if (this._rendered) {
            return undefined;
        }
        this._rendered = true;
        const chunk = new AudioExportChunk();
        chunk.samples = new Float32Array(0);
        return chunk;
    }

    public destroy(): void {}

    public [Symbol.dispose](): void {
        this.destroy();
    }
}

/**
 * A custom player recording the calls of the 1.10 members, ready at once.
 * @internal
 */
class PlayerContractTestPlayer implements IAlphaSynth {
    public readonly log: string[] = [];
    public readonly exportOptions: AudioExportOptions[] = [];
    public readonly exportMidis: MidiFile[] = [];
    private _isSynthesizerEnabled: boolean = false;
    private _synthesizerVolume: number = 1;
    private _isMediaEnabled: boolean = true;
    private _mediaVolume: number = 1;
    private _device: ISynthOutputDevice | null = null;

    public readonly isReady: boolean = true;
    public readonly isReadyForPlayback: boolean = false;
    public readonly state: PlayerState = PlayerState.Paused;
    public logLevel: LogLevel = LogLevel.Info;
    public masterVolume: number = 1;
    public metronomeVolume: number = 0;
    public playbackSpeed: number = 1;
    public tickPosition: number = 0;
    public timePosition: number = 0;
    public readonly loadedMidiInfo: PositionChangedEventArgs | undefined = undefined;
    public readonly currentPosition: PositionChangedEventArgs = new PositionChangedEventArgs(
        0,
        0,
        0,
        0,
        false,
        120,
        120
    );
    public playbackRange: PlaybackRange | null = null;
    public isLooping: boolean = false;
    public countInVolume: number = 0;
    public midiEventsPlayedFilter: MidiEventType[] = [];
    public readonly output: ISynthOutput = new ExternalMediaSynthOutput();

    public readonly ready: IEventEmitter = new EventEmitter(() => true);
    public readonly readyForPlayback: IEventEmitter = new EventEmitter();
    public readonly finished: IEventEmitter = new EventEmitter();
    public readonly soundFontLoaded: IEventEmitter = new EventEmitter();
    public readonly soundFontLoadFailed: IEventEmitterOfT<Error> = new EventEmitterOfT<Error>();
    public readonly midiLoaded: IEventEmitterOfT<PositionChangedEventArgs> =
        new EventEmitterOfT<PositionChangedEventArgs>();
    public readonly midiLoadFailed: IEventEmitterOfT<Error> = new EventEmitterOfT<Error>();
    public readonly stateChanged: IEventEmitterOfT<PlayerStateChangedEventArgs> =
        new EventEmitterOfT<PlayerStateChangedEventArgs>();
    public readonly positionChanged: IEventEmitterOfT<PositionChangedEventArgs> =
        new EventEmitterOfT<PositionChangedEventArgs>();
    public readonly midiEventsPlayed: IEventEmitterOfT<MidiEventsPlayedEventArgs> =
        new EventEmitterOfT<MidiEventsPlayedEventArgs>();
    public readonly playbackRangeChanged: IEventEmitterOfT<PlaybackRangeChangedEventArgs> =
        new EventEmitterOfT<PlaybackRangeChangedEventArgs>();

    public get isSynthesizerEnabled(): boolean {
        return this._isSynthesizerEnabled;
    }

    public set isSynthesizerEnabled(value: boolean) {
        this._isSynthesizerEnabled = value;
        this.log.push(`isSynthesizerEnabled=${value}`);
    }

    public get synthesizerVolume(): number {
        return this._synthesizerVolume;
    }

    public set synthesizerVolume(value: number) {
        this._synthesizerVolume = value;
        this.log.push(`synthesizerVolume=${value}`);
    }

    public get isMediaEnabled(): boolean {
        return this._isMediaEnabled;
    }

    public set isMediaEnabled(value: boolean) {
        this._isMediaEnabled = value;
        this.log.push(`isMediaEnabled=${value}`);
    }

    public get mediaVolume(): number {
        return this._mediaVolume;
    }

    public set mediaVolume(value: number) {
        this._mediaVolume = value;
        this.log.push(`mediaVolume=${value}`);
    }

    public async enumerateOutputDevices(): Promise<ISynthOutputDevice[]> {
        this.log.push('enumerateOutputDevices');
        const devices: ISynthOutputDevice[] = [new PlayerContractTestDevice('speakers')];
        return devices;
    }

    public async setOutputDevice(device: ISynthOutputDevice | null): Promise<void> {
        this.log.push(`setOutputDevice=${device ? device.deviceId : 'default'}`);
        this._device = device;
    }

    public async getOutputDevice(): Promise<ISynthOutputDevice | null> {
        this.log.push('getOutputDevice');
        return this._device;
    }

    public createAudioExporter(): IAudioExporterWorker {
        this.log.push('createAudioExporter');
        return new PlayerContractTestExporter(this);
    }

    public releaseOneTimeSynthesizer(): void {
        this.log.push('releaseOneTimeSynthesizer');
    }

    public destroy(): void {
        this.log.push('destroy');
    }

    public play(): boolean {
        return false;
    }

    public pause(): void {}

    public playPause(): void {}

    public stop(): void {}

    public playOneTimeMidiFile(_midi: MidiFile): void {}

    public loadSoundFont(_data: Uint8Array, _append: boolean): void {}

    public resetSoundFonts(): void {}

    public loadMidiFile(_midi: MidiFile): void {}

    public loadBackingTrack(_score: Score): void {}

    public updateSyncPoints(_syncPoints: BackingTrackSyncPoint[]): void {}

    public applyTranspositionPitches(_transpositionPitches: Map<number, number>): void {}

    public setChannelTranspositionPitch(_channel: number, _semitones: number): void {}

    public setChannelMute(_channel: number, _mute: boolean): void {}

    public resetChannelStates(): void {}

    public setChannelSolo(_channel: number, _solo: boolean): void {}

    public setChannelVolume(_channel: number, _volume: number): void {}
    public setChannelProgram(_channel: number, _program: number | null): void {}
    public setChannelBalance(_channel: number, _balance: number | null): void {}
}

/**
 * A song as the API generates it for the player.
 * @internal
 */
class PlayerContractSong {
    public readonly midi: MidiFile = new MidiFile();
    public readonly syncPoints: BackingTrackSyncPoint[];
    public readonly transpositionPitches: Map<number, number>;

    public constructor(score: Score) {
        const generator = new MidiFileGenerator(score, new Settings(), new AlphaSynthMidiFileHandler(this.midi));
        generator.applyTranspositionPitches = false;
        generator.generate();
        this.syncPoints = generator.syncPoints;
        this.transpositionPitches = generator.transpositionPitches;
    }
}

/**
 * A test platform whose players are {@link PlayerContractTestPlayer}s.
 * @internal
 */
class PlayerContractTestFacade {
    public readonly facade: TestPlatformFacade = new TestPlatformFacade();
    public readonly players: PlayerContractTestPlayer[] = [];

    public constructor() {
        this.facade.createCustomPlayer = () => {
            const player = new PlayerContractTestPlayer();
            this.players.push(player);
            return player;
        };
    }
}

/**
 * The 1.10 members of {@link IAlphaSynth}: the API drives any player through them, and
 * {@link AlphaSynth} and alphaTab's players implement them.
 */
describe('PlayerContractTests', () => {
    async function createApi(facade: TestPlatformFacade, mode: PlayerMode): Promise<AlphaTabApiBase<unknown>> {
        const settings = new Settings();
        settings.core.engine = 'svg';
        settings.player.playerMode = mode;
        facade.host.width = 1300;
        const api = TestUiFacade.createTestApi(facade, settings);
        const score = ScoreLoader.loadAlphaTex('\\tempo 120 . C4.4 D4.4 E4.4 F4.4 | G4.4 A4.4 B4.4 C5.4', settings);
        const rendered = new Completion<Score>();
        api.postRenderFinished.on(() => {
            rendered.resolve(score);
        });
        api.error.on(e => rendered.reject(e));
        api.renderScore(score);
        await rendered.promise;
        return api;
    }

    it('api-drives-switches-devices-and-export-of-a-custom-player', async () => {
        const facade = new PlayerContractTestFacade();
        const api = await createApi(facade.facade, PlayerMode.EnabledExternalMedia);
        expect(facade.players.length).toBe(1);
        const player = facade.players[0];
        // the switches of the mode reach the new player
        expect(player.log).toEqual([
            'synthesizerVolume=1',
            'mediaVolume=1',
            'isMediaEnabled=true',
            'isSynthesizerEnabled=false'
        ]);
        player.log.splice(0, player.log.length);

        api.isSynthesizerEnabled = true;
        api.synthesizerVolume = 0.5;
        api.mediaVolume = 0.25;
        api.isMediaEnabled = false;
        expect(api.isSynthesizerEnabled).toBe(true);
        expect(api.synthesizerVolume).toBe(0.5);
        expect(api.mediaVolume).toBe(0.25);
        expect(api.isMediaEnabled).toBe(false);

        const devices = await api.enumerateOutputDevices();
        expect(devices.length).toBe(1);
        await api.setOutputDevice(devices[0]);
        expect((await api.getOutputDevice())!.deviceId).toBe('speakers');
        api.releaseOneTimeSynthesizer();
        expect(player.log).toEqual([
            'isSynthesizerEnabled=true',
            'synthesizerVolume=0.5',
            'mediaVolume=0.25',
            'isMediaEnabled=false',
            'enumerateOutputDevices',
            'setOutputDevice=speakers',
            'getOutputDevice',
            'releaseOneTimeSynthesizer'
        ]);
        player.log.splice(0, player.log.length);

        // a mode of the same media kind keeps the player and applies its preset
        api.settings.player.playerMode = PlayerMode.EnabledExternalMediaWithSynthesizer;
        api.updateSettings();
        expect(facade.players.length).toBe(1);
        expect(player.log).toEqual(['isMediaEnabled=true', 'isSynthesizerEnabled=true']);
        player.log.splice(0, player.log.length);

        const options = new AudioExportOptions();
        options.trackVolume.set(0, 0.5);
        options.trackProgram.set(0, 30);
        options.trackBalance.set(0, 4);
        options.trackTranspositionPitches.set(0, 2);
        const exporter = await api.exportAudio(options);
        expect(await exporter.render(500)).toBeTruthy();
        exporter.destroy();
        expect(player.log).toEqual(['createAudioExporter']);
        expect(facade.facade.workerAudioExporters).toBe(0);
        // the player gets the options keyed by MIDI channel
        const track = api.score!.tracks[0];
        const exportOptions = player.exportOptions[0];
        expect(exportOptions.trackVolume.get(track.playbackInfo.primaryChannel)).toBe(0.5);
        expect(exportOptions.trackVolume.get(track.playbackInfo.secondaryChannel)).toBe(0.5);
        expect(exportOptions.trackProgram.get(track.playbackInfo.primaryChannel)).toBe(30);
        expect(exportOptions.trackProgram.get(track.playbackInfo.secondaryChannel)).toBe(30);
        expect(exportOptions.trackBalance.get(track.playbackInfo.primaryChannel)).toBe(4);
        expect(exportOptions.trackBalance.get(track.playbackInfo.secondaryChannel)).toBe(4);
        expect(exportOptions.trackTranspositionPitches.get(track.playbackInfo.primaryChannel)).toBe(2);
        // the API passes the song generated from its score
        expect(player.exportMidis[0].events.length).toBeGreaterThan(0);
        player.log.splice(0, player.log.length);

        // a different media kind creates a new player with the switches of its mode
        api.settings.player.playerMode = PlayerMode.EnabledSynthesizer;
        api.updateSettings();
        expect(facade.players.length).toBe(2);
        expect(player.log).toEqual(['destroy']);
        expect(facade.players[1].log).toEqual([
            'synthesizerVolume=0.5',
            'mediaVolume=0.25',
            'isMediaEnabled=true',
            'isSynthesizerEnabled=true'
        ]);
        api.destroy();
    });

    it('api-switches-before-the-player-exists-reach-the-player', async () => {
        const facade = new PlayerContractTestFacade();
        const settings = new Settings();
        settings.core.engine = 'svg';
        settings.player.playerMode = PlayerMode.Disabled;
        const api = TestUiFacade.createTestApi(facade.facade, settings);
        expect(api.isSynthesizerEnabled).toBe(false);
        settings.player.playerMode = PlayerMode.EnabledExternalMediaWithSynthesizer;
        // the preset of the configured mode before the player exists
        expect(api.isSynthesizerEnabled).toBe(true);
        api.isSynthesizerEnabled = false;
        api.mediaVolume = 0.5;
        api.updateSettings();
        expect(facade.players.length).toBe(1);
        expect(facade.players[0].isSynthesizerEnabled).toBe(false);
        expect(facade.players[0].mediaVolume).toBe(0.5);
        expect(api.isSynthesizerEnabled).toBe(false);
        api.destroy();
    });

    it('api-exports-on-the-facade-without-a-player', async () => {
        const facade = new PlayerContractTestFacade();
        const api = await createApi(facade.facade, PlayerMode.Disabled);
        const options = new AudioExportOptions();
        options.soundFonts = [await TestPlatform.loadFile('test-data/audio/default.sf2')];
        const exporter = await api.exportAudio(options);
        const chunk = await exporter.render(500);
        exporter.destroy();
        expect(chunk).toBeTruthy();
        expect(facade.facade.workerAudioExporters).toBe(1);
        expect(facade.players.length).toBe(0);
        api.destroy();
    });

    const noBackingTrack = (_outputs: ISynthPlayerOutputFactory, _settings: Settings): IAlphaSynth | null => null;

    async function renderAll(exporter: IAudioExporter): Promise<number[]> {
        const samples: number[] = [];
        for (let i = 0; i < 100; i++) {
            const chunk = await exporter.render(500);
            if (!chunk) {
                break;
            }
            for (let j = 0; j < chunk.samples.length; j++) {
                samples.push(chunk.samples[j]);
            }
        }
        exporter.destroy();
        return samples;
    }

    function expectSameSamples(actual: number[], expected: number[]) {
        expect(actual.length).toBe(expected.length);
        let peak = 0;
        let differing = 0;
        for (let i = 0; i < actual.length; i++) {
            peak = Math.max(peak, Math.abs(actual[i]));
            if (actual[i] !== expected[i]) {
                differing++;
            }
        }
        expect(differing).toBe(0);
        expect(peak).toBeGreaterThan(0.0125);
    }

    /** The samples of an export of `song` on an own synthesis thread of the facade. */
    async function exportOnFacade(
        soundFont: Uint8Array,
        song: PlayerContractSong,
        useSyncPoints: boolean = false
    ): Promise<number[]> {
        const options = new AudioExportOptions();
        options.soundFonts = [soundFont];
        options.useSyncPoints = useSyncPoints;
        const exporter = SynthPlayerFactory.createAudioExporter(new InProcessSynthOutputFactory(), null);
        await exporter.initialize(options, song.midi, song.syncPoints, song.transpositionPitches);
        return await renderAll(exporter);
    }

    /** An API in `EnabledSynthesizer` with the in-process player of `facade`. */
    function createSynthesizerApi(
        facade: TestPlatformFacade,
        prepare: (api: AlphaTabApiBase<unknown>) => void
    ): AlphaTabApiBase<unknown> {
        const settings = new Settings();
        settings.core.engine = 'svg';
        settings.player.playerMode = PlayerMode.EnabledSynthesizer;
        facade.host.width = 1300;
        const api = TestUiFacade.createTestApi(facade, settings);
        prepare(api);
        return api;
    }

    async function renderOnApi(api: AlphaTabApiBase<unknown>, score: Score): Promise<void> {
        const rendered = new Completion<Score>();
        const unregister = api.postRenderFinished.on(() => {
            rendered.resolve(score);
        });
        api.renderScore(score);
        await rendered.promise;
        unregister();
    }

    /** The samples of `api.exportAudio` with the given sound font. */
    async function exportOnApi(
        api: AlphaTabApiBase<unknown>,
        soundFont: Uint8Array,
        useSyncPoints: boolean = false
    ): Promise<number[]> {
        const options = new AudioExportOptions();
        options.soundFonts = [soundFont];
        options.useSyncPoints = useSyncPoints;
        return await renderAll(await api.exportAudio(options));
    }

    it('api-export-ignores-midi-load-edits', async () => {
        const soundFont = await TestPlatform.loadFile('test-data/audio/default.sf2');
        const facade = new TestPlatformFacade();
        const api = createSynthesizerApi(facade, a => {
            // the played song loses all events, the export plays the score
            a.midiLoad.on(midi => {
                for (const track of midi.tracks) {
                    track.events.splice(0, track.events.length);
                }
            });
        });
        const score = ScoreLoader.loadAlphaTex('\\tempo 120 . C4.4 D4.4 E4.4 F4.4', api.settings);
        await renderOnApi(api, score);

        const expected = await exportOnFacade(soundFont, new PlayerContractSong(score));
        expectSameSamples(await exportOnApi(api, soundFont), expected);
        expect(facade.workerAudioExporters).toBe(0);
        api.destroy();
    });

    it('api-export-uses-sync-points-the-player-does-not-get', async () => {
        const soundFont = await TestPlatform.loadFile('test-data/audio/default.sf2');
        const facade = new TestPlatformFacade();
        const api = createSynthesizerApi(facade, a => {
            a.useSyncPoints = false;
        });
        const score = ScoreLoader.loadScoreFromBytes(
            await TestPlatform.loadFile('test-data/audio/syncpoints-testfile.gp'),
            api.settings
        );
        await renderOnApi(api, score);

        const song = new PlayerContractSong(score);
        const synced = await exportOnApi(api, soundFont, true);
        expectSameSamples(synced, await exportOnFacade(soundFont, song, true));
        // the sync points shorten the song (48 s sheet, 42 s synced)
        expect(synced.length).toBeLessThan((await exportOnFacade(soundFont, song, false)).length);
        api.destroy();
    });

    it('api-export-in-score-loaded-exports-the-new-score', async () => {
        const soundFont = await TestPlatform.loadFile('test-data/audio/default.sf2');
        const facade = new TestPlatformFacade();
        const api = createSynthesizerApi(facade, _a => {});
        const first = ScoreLoader.loadAlphaTex('\\tempo 120 . C4.4 D4.4 E4.4 F4.4', api.settings);
        const second = ScoreLoader.loadAlphaTex('\\tempo 90 . G4.2 A4.2 | B4.1', api.settings);
        await renderOnApi(api, first);
        expect(api.player!.isReady).toBe(true);

        // the API loads the new song into the player only after the scoreLoaded handlers ran
        const exports: Promise<IAudioExporter>[] = [];
        api.scoreLoaded.on(score => {
            if (score === second) {
                const options = new AudioExportOptions();
                options.soundFonts = [soundFont];
                exports.push(api.exportAudio(options));
            }
        });
        await renderOnApi(api, second);
        expect(exports.length).toBe(1);
        const samples = await renderAll(await exports[0]);
        expectSameSamples(samples, await exportOnFacade(soundFont, new PlayerContractSong(second)));
        api.destroy();
    });

    it('player-of-mode-exports-its-song-like-the-facade-exporter', async () => {
        const score = ScoreLoader.loadAlphaTex('\\tempo 120 . C4.4 D4.4 E4.4 F4.4');
        const soundFont = await TestPlatform.loadFile('test-data/audio/default.sf2');
        const song = new PlayerContractSong(score);
        const expected = await exportOnFacade(soundFont, song);

        const outputs = new InProcessSynthOutputFactory();
        const modes = [PlayerMode.EnabledSynthesizer, PlayerMode.EnabledExternalMediaWithSynthesizer];
        for (const mode of modes) {
            const settings = new Settings();
            settings.player.playerMode = mode;
            const player = SynthPlayerFactory.createForPlayerMode(() => outputs, settings, noBackingTrack);
            expect(player.isReady).toBe(true);
            player.loadSoundFont(soundFont, false);
            // without sound fonts in the options the player's are used
            const exporter = player.createAudioExporter();
            await exporter.initialize(new AudioExportOptions(), song.midi, song.syncPoints, song.transpositionPitches);
            expectSameSamples(await renderAll(exporter), expected);
            // an exporter destroyed before it is initialized does not affect the player
            player.createAudioExporter().destroy();
            expect(player.isReady).toBe(true);
            player.destroy();
        }
    });

    it('player-of-mode-follows-the-player-mode', () => {
        const outputs = new InProcessSynthOutputFactory();
        const settings = new Settings();

        settings.player.playerMode = PlayerMode.EnabledAutomatic;
        const synthesizer = SynthPlayerFactory.createForPlayerMode(() => outputs, settings, noBackingTrack);
        expect(synthesizer.isSynthesizerEnabled).toBe(true);
        expect(synthesizer.output instanceof ExternalMediaSynthOutput).toBe(false);
        synthesizer.destroy();

        settings.player.playerMode = PlayerMode.EnabledExternalMedia;
        const media = SynthPlayerFactory.createForPlayerMode(() => outputs, settings, noBackingTrack);
        expect(media.isSynthesizerEnabled).toBe(false);
        expect(media.output instanceof ExternalMediaSynthOutput).toBe(true);
        media.destroy();

        let created = 0;
        const unused = (): InProcessSynthOutputFactory => {
            created++;
            return outputs;
        };
        settings.player.playerMode = PlayerMode.Disabled;
        expect(() => SynthPlayerFactory.createForPlayerMode(unused, settings, noBackingTrack)).toThrow(AlphaTabError);
        expect(created).toBe(0);
        settings.player.playerMode = PlayerMode.EnabledBackingTrack;
        expect(() => SynthPlayerFactory.createForPlayerMode(unused, settings, noBackingTrack)).toThrow(AlphaTabError);
    });

    it('create-with-platform-output-rejects-disabled-mode', () => {
        const settings = new Settings();
        settings.player.playerMode = PlayerMode.Disabled;
        expect(() => AlphaSynth.createWithPlatformOutput(settings)).toThrow(AlphaTabError);
    });

    it('constructed-alpha-synth-exports-and-selects-devices-on-its-output', async () => {
        const score = ScoreLoader.loadAlphaTex('\\tempo 120 . C4.4 D4.4 E4.4 F4.4');
        const soundFont = await TestPlatform.loadFile('test-data/audio/default.sf2');
        const song = new PlayerContractSong(score);
        const expected = await exportOnFacade(soundFont, song);

        const output = new TestOutput();
        const synth = new AlphaSynth(output, 500);
        synth.loadSoundFont(soundFont, false);
        const exporter = synth.createAudioExporter();
        await exporter.initialize(new AudioExportOptions(), song.midi, song.syncPoints, song.transpositionPitches);
        expectSameSamples(await renderAll(exporter), expected);

        expect((await synth.enumerateOutputDevices()).length).toBe(0);
        await synth.setOutputDevice(new PlayerContractTestDevice('speakers'));
        expect(await synth.getOutputDevice()).toBe(null);
        expect(synth.isSynthesizerEnabled).toBe(true);
        synth.synthesizerVolume = 0.5;
        expect(synth.synthesizerVolume).toBe(0.5);
        synth.releaseOneTimeSynthesizer();
        synth.destroy();
    });
});

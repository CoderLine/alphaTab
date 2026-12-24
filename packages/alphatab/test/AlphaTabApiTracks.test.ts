import type { AlphaTabApiBase } from '@coderline/alphatab/AlphaTabApiBase';
import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { Logger } from '@coderline/alphatab/Logger';
import type { Score } from '@coderline/alphatab/model/Score';
import type { Track } from '@coderline/alphatab/model/Track';
import { PlayerMode } from '@coderline/alphatab/PlayerSettings';
import { Settings } from '@coderline/alphatab/Settings';
import { TestPlatform } from 'test/TestPlatform';
import { TestPlatformFacade } from 'test/TestPlatformFacade';
import { TestUiFacade } from 'test/visualTests/TestUiFacade';
import { WarningCollectingLogger } from 'test/WarningCollectingLogger';
import { describe, expect, it } from 'vitest';

describe('AlphaTabApiTracksTests', () => {
    it('track-indexes-outside-the-score-are-ignored', () => {
        const settings = new Settings();
        settings.core.engine = 'svg';
        settings.player.playerMode = PlayerMode.Disabled;
        const platform = new TestPlatformFacade();
        platform.host.width = 800;
        const api = TestUiFacade.createTestApi(platform, settings);
        const score = ScoreLoader.loadAlphaTex('\\track "A" C4 \\track "B" D4', settings);

        api.renderScore(score, [1, 2, -1, 5]);
        expect(api.tracks.length).toBe(1);
        expect(api.tracks[0]).toBe(score.tracks[1]);

        api.destroy();
    });

    /** The mix factor the synthesizer of `platform` got last for `channel`; 1 without any. */
    function mixFactor(platform: TestPlatformFacade, channel: number): number {
        let factor = 1;
        for (const msg of platform.synthOutputs.last.sentOf('alphasynth.setVolume')) {
            if (msg.cmd === 'alphasynth.setVolume' && msg.channel === channel) {
                factor = msg.volume;
            }
        }
        return factor;
    }

    it('track-mix-factor-starts-at-1-and-survives-reloads-of-the-same-score', async () => {
        const settings = new Settings();
        settings.core.engine = 'svg';
        settings.player.playerMode = PlayerMode.EnabledSynthesizer;
        const platform = new TestPlatformFacade();
        platform.host.width = 800;
        const api = TestUiFacade.createTestApi(platform, settings);
        const score = ScoreLoader.loadAlphaTex('\\track "A" { volume 8 } C4 \\track "B" D4', settings);
        const soundFont = await TestPlatform.loadFile('test-data/audio/default.sf2');
        api.renderScore(score);
        api.loadSoundFont(soundFont, false);
        platform.synthOutputs.last.runPending();
        expect(api.isReadyForPlayback).toBe(true);

        // the notated volume reaches the synthesizer as MIDI volume only
        const info = score.tracks[0].playbackInfo;
        expect(info.volume).toBe(8);
        expect(mixFactor(platform, info.primaryChannel)).toBe(1);
        expect(mixFactor(platform, info.secondaryChannel)).toBe(1);

        api.changeTrackVolume([score.tracks[0]], 0.25);
        api.loadMidiForScore();
        api.loadSoundFont(soundFont, false);
        platform.synthOutputs.last.runPending();
        expect(api.isReadyForPlayback).toBe(true);
        expect(mixFactor(platform, info.primaryChannel)).toBe(0.25);
        expect(mixFactor(platform, info.secondaryChannel)).toBe(0.25);

        // the next file starts at its notated level
        const next = ScoreLoader.loadAlphaTex('\\track "A" C4', settings);
        api.renderScore(next);
        expect(next.tracks[0].playbackInfo.primaryChannel).toBe(info.primaryChannel);
        expect(mixFactor(platform, info.primaryChannel)).toBe(1);
        expect(mixFactor(platform, info.secondaryChannel)).toBe(1);
        api.destroy();
    });

    /** Expects the mixer state the last synthesizer of `platform` has for both channels of `track`. */
    function expectMix(
        platform: TestPlatformFacade,
        track: Track,
        volume: number,
        mute: boolean,
        solo: boolean,
        semitones: number,
        program: number,
        pan: number
    ) {
        for (const channel of [track.playbackInfo.primaryChannel, track.playbackInfo.secondaryChannel]) {
            let actualMute = false;
            let actualSolo = false;
            let actualSemitones = 0;
            let actualProgram = -1;
            let actualPan = -1;
            for (const msg of platform.synthOutputs.last.sent) {
                if (msg.cmd === 'alphasynth.resetChannelStates') {
                    actualMute = false;
                    actualSolo = false;
                    actualSemitones = 0;
                    actualProgram = -1;
                    actualPan = -1;
                } else if (msg.cmd === 'alphasynth.setMute' && msg.channel === channel) {
                    actualMute = msg.muted;
                } else if (msg.cmd === 'alphasynth.setSolo' && msg.channel === channel) {
                    actualSolo = msg.solo;
                } else if (msg.cmd === 'alphasynth.setChannelTranspositionPitch' && msg.channel === channel) {
                    actualSemitones = msg.semitones;
                } else if (msg.cmd === 'alphasynth.setProgram' && msg.channel === channel) {
                    actualProgram = msg.program;
                } else if (msg.cmd === 'alphasynth.setPan' && msg.channel === channel) {
                    actualPan = msg.pan;
                }
            }
            expect(mixFactor(platform, channel), `volume ${channel}`).toBe(volume);
            expect(actualMute, `mute ${channel}`).toBe(mute);
            expect(actualSolo, `solo ${channel}`).toBe(solo);
            expect(actualSemitones, `transposition ${channel}`).toBe(semitones);
            expect(actualProgram, `program ${channel}`).toBe(program);
            expect(actualPan, `pan ${channel}`).toBe(pan);
        }
    }

    function createMixApi(platform: TestPlatformFacade, mode: PlayerMode): AlphaTabApiBase<unknown> {
        const settings = new Settings();
        settings.core.engine = 'svg';
        settings.player.playerMode = mode;
        platform.host.width = 800;
        return TestUiFacade.createTestApi(platform, settings);
    }

    function createMixScore(): Score {
        return ScoreLoader.loadAlphaTex('\\track "A" C4 \\track "B" D4', new Settings());
    }

    function changeMix(api: AlphaTabApiBase<unknown>, track: Track) {
        api.changeTrackVolume([track], 0.25);
        api.changeTrackMute([track], true);
        api.changeTrackSolo([track], true);
        api.changeTrackTranspositionPitch([track], 3);
        api.changeTrackProgram([track], 30);
        api.changeTrackBalance([track], 4);
    }

    function switchPlayer(api: AlphaTabApiBase<unknown>, mode: PlayerMode) {
        api.settings.player.playerMode = mode;
        api.updateSettings();
    }

    it('track-mix-set-in-score-loaded-applies-to-the-first-song-of-an-automatic-player', () => {
        const platform = new TestPlatformFacade();
        const api = createMixApi(platform, PlayerMode.EnabledAutomatic);
        api.scoreLoaded.on(score => changeMix(api, score.tracks[0]));
        const score = createMixScore();
        expect(api.player).toBe(null);
        api.renderScore(score);
        expect(api.player !== null).toBe(true);
        expectMix(platform, score.tracks[0], 0.25, true, true, 3, 30, 32);
        expectMix(platform, score.tracks[1], 1, false, false, 0, -1, -1);

        api.loadMidiForScore();
        expectMix(platform, score.tracks[0], 0.25, true, true, 3, 30, 32);
        api.destroy();
    });

    it('track-mix-survives-a-player-change', async () => {
        const soundFont = await TestPlatform.loadFile('test-data/audio/default.sf2');
        const platform = new TestPlatformFacade();
        const api = createMixApi(platform, PlayerMode.EnabledSynthesizer);
        const score = createMixScore();
        api.renderScore(score);
        changeMix(api, score.tracks[0]);
        expectMix(platform, score.tracks[0], 0.25, true, true, 3, 30, 32);

        const modes = [
            PlayerMode.EnabledExternalMedia,
            PlayerMode.EnabledSynthesizer,
            PlayerMode.EnabledExternalMediaWithSynthesizer,
            PlayerMode.Disabled,
            PlayerMode.EnabledSynthesizer
        ];
        // external media alone and the disabled player have no synthesizer
        const outputs = [1, 2, 3, 3, 4];
        for (let i = 0; i < modes.length; i++) {
            switchPlayer(api, modes[i]);
            if (modes[i] !== PlayerMode.Disabled) {
                api.loadSoundFont(soundFont, false);
            }
            expect(platform.synthOutputs.outputs.length).toBe(outputs[i]);
            expectMix(platform, score.tracks[0], 0.25, true, true, 3, 30, 32);
            expectMix(platform, score.tracks[1], 1, false, false, 0, -1, -1);
        }

        // changed while the media plays alone
        switchPlayer(api, PlayerMode.EnabledExternalMedia);
        api.changeTrackVolume([score.tracks[0]], 0.5);
        api.changeTrackMute([score.tracks[0]], false);
        api.changeTrackProgram([score.tracks[0]], null);
        api.changeTrackBalance([score.tracks[0]], 16);
        switchPlayer(api, PlayerMode.EnabledSynthesizer);
        expect(platform.synthOutputs.outputs.length).toBe(5);
        expectMix(platform, score.tracks[0], 0.5, false, true, 3, -1, 127);
        api.destroy();
    });

    it('a-new-score-resets-the-track-mix', () => {
        const platform = new TestPlatformFacade();
        const api = createMixApi(platform, PlayerMode.EnabledSynthesizer);
        const score = createMixScore();
        api.renderScore(score);
        changeMix(api, score.tracks[0]);

        const next = createMixScore();
        api.renderScore(next);
        expectMix(platform, next.tracks[0], 1, false, false, 0, -1, -1);

        // also for a player created later
        switchPlayer(api, PlayerMode.Disabled);
        switchPlayer(api, PlayerMode.EnabledSynthesizer);
        expect(platform.synthOutputs.outputs.length).toBe(2);
        expectMix(platform, next.tracks[0], 1, false, false, 0, -1, -1);
        api.destroy();
    });

    it('a-new-score-resets-the-track-mix-without-a-player', () => {
        const platform = new TestPlatformFacade();
        const api = createMixApi(platform, PlayerMode.Disabled);
        const score = createMixScore();
        api.renderScore(score);
        changeMix(api, score.tracks[0]);
        const next = createMixScore();
        api.renderScore(next);
        api.changeTrackSolo([next.tracks[1]], true);

        switchPlayer(api, PlayerMode.EnabledSynthesizer);
        expectMix(platform, next.tracks[0], 1, false, false, 0, -1, -1);
        expectMix(platform, next.tracks[1], 1, false, true, 0, -1, -1);
        api.destroy();
    });

    it('live-program-and-balance-reach-one-shots-but-not-the-model', async () => {
        const platform = new TestPlatformFacade();
        const api = createMixApi(platform, PlayerMode.EnabledSynthesizer);
        const score = createMixScore();
        api.renderScore(score);
        api.loadSoundFont(await TestPlatform.loadFile('test-data/audio/default.sf2'), false);
        const output = platform.synthOutputs.last;
        output.runPending();
        const track = score.tracks[0];
        const program = track.playbackInfo.program;
        const balance = track.playbackInfo.balance;
        // out of range values are limited, null returns to the song
        api.changeTrackProgram([track], 200);
        api.changeTrackBalance([track], -3);
        expectMix(platform, track, 1, false, false, 0, 127, 0);
        changeMix(api, track);
        api.changeTrackProgram([score.tracks[1]], 30);
        api.changeTrackProgram([score.tracks[1]], null);
        expect(track.playbackInfo.program).toBe(program);
        expect(track.playbackInfo.balance).toBe(balance);

        api.playBeat(track.staves[0].bars[0].voices[0].beats[0]);
        const oneShots = output.sentOf('alphasynth.playOneShot');
        expect(oneShots.length).toBe(1);
        const oneShot = oneShots[0];
        if (oneShot.cmd === 'alphasynth.playOneShot') {
            expect(oneShot.options.channelPrograms.get(track.playbackInfo.primaryChannel)).toBe(30);
            expect(oneShot.options.channelPans.get(track.playbackInfo.primaryChannel)).toBe(32);
            expect(oneShot.options.channelPrograms.get(score.tracks[1].playbackInfo.primaryChannel)).toBe(-1);
        }
        api.destroy();
    });

    it('a-sound-font-without-a-player-logs-a-warning', () => {
        const logger = new WarningCollectingLogger();
        const original = Logger.log;
        Logger.log = logger;
        try {
            const api = createMixApi(new TestPlatformFacade(), PlayerMode.Disabled);
            expect(api.loadSoundFont(new Uint8Array(4), false)).toBe(false);
            api.destroy();
        } finally {
            Logger.log = original;
        }
        const warnings = logger.warnings;
        expect(warnings.length).toBe(1);
        expect(warnings[0]).toContain('SoundFont');
    });
});

/** @target web */
import fs from 'node:fs';
import path from 'node:path';
import { AlphaTabError, AlphaTabErrorType } from '@coderline/alphatab/AlphaTabError';
import { ScoreSerializer } from '@coderline/alphatab/generated/model/ScoreSerializer';
import { ScoreLoader } from '@coderline/alphatab/importer/ScoreLoader';
import { MessagePackObjectWriter } from '@coderline/alphatab/io/MessagePackObjectWriter';
import { Logger } from '@coderline/alphatab/Logger';
import { LogLevel } from '@coderline/alphatab/LogLevel';
import { Color } from '@coderline/alphatab/model/Color';
import { JsonConverter } from '@coderline/alphatab/model/JsonConverter';
import { NoteStyle, NoteSubElement } from '@coderline/alphatab/model/Note';
import type { Score } from '@coderline/alphatab/model/Score';
import { AlphaTabWebWorker } from '@coderline/alphatab/platform/worker/AlphaTabWebWorker';
import type {
    IAlphaTabRenderingWorker,
    IAlphaTabWorkerGlobalScope,
    IAlphaTabWorkerMessage
} from '@coderline/alphatab/platform/worker/AlphaTabWorkerProtocol';
import { AlphaTabWorkerScoreRenderer } from '@coderline/alphatab/platform/worker/AlphaTabWorkerScoreRenderer';
import { WorkerScoreEncoding } from '@coderline/alphatab/platform/worker/WorkerScoreEncoding';
import { Settings } from '@coderline/alphatab/Settings';
import { describe, expect, it } from 'vitest';
import { ScoreCorpus } from '../ScoreCorpus';

/**
 * The score hand-off to the rendering worker as one transferred binary buffer.
 */
describe('WorkerBinaryScoreTests', () => {
    interface Posted {
        message: IAlphaTabWorkerMessage;
        transfer: unknown[] | undefined;
    }

    function postFromMainThread(settings: Settings, score: Score): Posted[] {
        const posted: Posted[] = [];
        const worker = {
            postMessage: (message: IAlphaTabWorkerMessage, transfer?: unknown[]) => posted.push({ message, transfer }),
            addEventListener: () => {},
            removeEventListener: () => {},
            terminate: () => {}
        };
        const renderer = new AlphaTabWorkerScoreRenderer(settings, worker as unknown as IAlphaTabRenderingWorker);
        renderer.width = 1300;
        renderer.renderScore(
            score,
            score.tracks.map(t => t.index)
        );
        return posted;
    }

    function runWorker(messages: Posted[]): IAlphaTabWorkerMessage[] {
        const received: IAlphaTabWorkerMessage[] = [];
        let handler: ((e: MessageEvent<IAlphaTabWorkerMessage>) => void) | null = null;
        const scope: IAlphaTabWorkerGlobalScope<IAlphaTabWorkerMessage> = {
            postMessage: m => received.push(m),
            addEventListener: (_, h) => {
                handler = h;
            },
            removeEventListener: () => {}
        };
        // the worker applies the settings' log level to the global logger, which this process shares
        const previousLogLevel = Logger.logLevel;
        try {
            new AlphaTabWebWorker(scope);
            for (const p of messages) {
                handler!({ data: structuredClone(p.message) } as MessageEvent<IAlphaTabWorkerMessage>);
            }
        } finally {
            Logger.logLevel = previousLogLevel;
        }
        return received;
    }

    it('rerender-fits-the-buffer', () => {
        const settings = new Settings();
        settings.core.logLevel = LogLevel.None;
        const score = ScoreLoader.loadScoreFromBytes(
            new Uint8Array(fs.readFileSync(path.join(process.cwd(), 'test-data/guitarpro5/canon.gp5'))),
            settings
        );
        const posted: Posted[] = [];
        const worker = {
            postMessage: (message: IAlphaTabWorkerMessage, transfer?: unknown[]) => posted.push({ message, transfer }),
            addEventListener: () => {},
            removeEventListener: () => {},
            terminate: () => {}
        };
        const renderer = new AlphaTabWorkerScoreRenderer(settings, worker as unknown as IAlphaTabRenderingWorker);
        renderer.renderScore(score, [0]);
        renderer.renderScore(score, [0]);
        const scores = posted.filter(p => p.message.cmd === 'alphaTab.renderScore');
        const first = (scores[0].message as { score: Uint8Array }).score;
        const second = (scores[1].message as { score: Uint8Array }).score;
        expect(second.byteLength).toBe(first.byteLength);
        // the second score is written into a buffer sized from the first one, without growing it
        expect(second.buffer.byteLength).toBeLessThanOrEqual(Math.ceil(first.byteLength * 1.125));
    });

    it('score-is-transferred-as-msgpack', () => {
        const settings = new Settings();
        settings.core.engine = 'svg';
        settings.core.logLevel = LogLevel.None;
        const score = ScoreLoader.loadScoreFromBytes(
            new Uint8Array(fs.readFileSync(path.join(process.cwd(), ScoreCorpus.referenceScores[0].file))),
            settings
        );

        const binary = postFromMainThread(settings, score);
        const message = binary.find(p => p.message.cmd === 'alphaTab.renderScore')!;
        const data = (message.message as { score: unknown }).score as Uint8Array;
        expect(data).toBeInstanceOf(Uint8Array);
        expect(message.transfer).toEqual([data.buffer]);

        const decoded = WorkerScoreEncoding.decode(data, settings);
        expect(JsonConverter.scoreToJson(decoded)).toBe(JsonConverter.scoreToJson(score));

        // the worker renders the same as from the Map tree that C# and Kotlin send
        const fromBinary = runWorker(binary);
        const mapTree = binary.map(p =>
            p === message
                ? { message: { ...p.message, score: JsonConverter.scoreToJsObject(score) }, transfer: undefined }
                : p
        );
        const fromObjects = runWorker(mapTree);
        expect(fromBinary.some(m => m.cmd === 'alphaTab.error')).toBe(false);
        // result ids are random
        const finished = (messages: IAlphaTabWorkerMessage[]) =>
            JSON.stringify(
                messages.filter(m => m.cmd === 'alphaTab.renderFinished' || m.cmd === 'alphaTab.partialLayoutFinished'),
                (k, v) => (k === 'id' ? '' : v)
            );
        expect(finished(fromBinary).length).toBeGreaterThan(2);
        expect(finished(fromBinary)).toBe(finished(fromObjects));
        const bounds = (messages: IAlphaTabWorkerMessage[]) =>
            Array.from(
                (messages.find(m => m.cmd === 'alphaTab.postRenderFinishedWire') as { boundsLookup: Float64Array })
                    .boundsLookup
            );
        expect(bounds(fromBinary)).toEqual(bounds(fromObjects));
    });

    function loadReferenceScore(settings: Settings): Score {
        return ScoreLoader.loadScoreFromBytes(
            new Uint8Array(fs.readFileSync(path.join(process.cwd(), ScoreCorpus.referenceScores[0].file))),
            settings
        );
    }

    /**
     * Scores as other builds write them: with field ids of other generator output, and without the format as
     * builds before field ids sent them.
     */
    function scoresOfOtherBuilds(score: Score): Uint8Array[] {
        const otherFormat = new MessagePackObjectWriter(1024);
        otherFormat.startArray(2);
        otherFormat.writeNumber(1);
        ScoreSerializer.write(score, otherFormat);
        otherFormat.endArray();
        const noFormat = new MessagePackObjectWriter(1024);
        ScoreSerializer.write(score, noFormat);
        return [otherFormat.toUint8Array(), noFormat.toUint8Array()];
    }

    function expectOtherBuildError(error: unknown) {
        expect(error).toBeInstanceOf(AlphaTabError);
        expect((error as AlphaTabError).type).toBe(AlphaTabErrorType.Format);
        expect((error as AlphaTabError).message).toContain('another alphaTab build');
    }

    it('score-of-another-build-is-rejected', () => {
        const settings = new Settings();
        settings.core.logLevel = LogLevel.None;
        const score = loadReferenceScore(settings);
        for (const data of scoresOfOtherBuilds(score)) {
            let error: unknown = null;
            try {
                WorkerScoreEncoding.decode(data, settings);
            } catch (e) {
                error = e;
            }
            expectOtherBuildError(error);
        }
    });

    it('decoding-errors-are-reported', () => {
        const settings = new Settings();
        settings.core.engine = 'svg';
        settings.core.logLevel = LogLevel.None;
        const score = loadReferenceScore(settings);
        for (const data of scoresOfOtherBuilds(score)) {
            const posted = postFromMainThread(settings, score).map(p =>
                p.message.cmd === 'alphaTab.renderScore'
                    ? { message: { ...p.message, score: data }, transfer: [data.buffer] }
                    : p
            );
            const received = runWorker(posted);
            const error = received.find(m => m.cmd === 'alphaTab.error') as { error: Error } | undefined;
            expect(error).toBeDefined();
            expectOtherBuildError(error!.error);
            expect(received.some(m => m.cmd === 'alphaTab.renderFinished')).toBe(false);
        }
    });

    it('css-colors-reach-the-svg-of-the-worker', () => {
        const settings = new Settings();
        settings.core.engine = 'svg';
        settings.core.enableLazyLoading = false;
        settings.core.logLevel = LogLevel.None;
        settings.display.resources.mainGlyphColor = Color.fromJson('var(--ink)')!;
        const score = ScoreLoader.loadAlphaTex('C4 D4 E4 F4', settings);
        const note = score.tracks[0].staves[0].bars[0].voices[0].beats[0].notes[0];
        note.style = new NoteStyle();
        note.style.colors.set(NoteSubElement.StandardNotationNoteHead, Color.fromJson('oklch(0.7 0.2 30)'));

        const messages = runWorker(postFromMainThread(settings, score));
        const svg = JSON.stringify(messages.filter(m => m.cmd === 'alphaTab.partialRenderFinished'));
        expect(svg).toContain('fill=\\"var(--ink)\\"');
        expect(svg).toContain('fill=\\"oklch(0.7 0.2 30)\\"');
    });
});

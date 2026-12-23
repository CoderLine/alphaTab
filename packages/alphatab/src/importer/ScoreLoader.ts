import { Environment } from '@coderline/alphatab/Environment';
import { FileDownload } from '@coderline/alphatab/FileDownload';
import { AlphaTexImporter } from '@coderline/alphatab/importer/AlphaTexImporter';
import type { ScoreImporter } from '@coderline/alphatab/importer/ScoreImporter';
import { UnsupportedFormatError } from '@coderline/alphatab/importer/UnsupportedFormatError';
import { ByteBuffer } from '@coderline/alphatab/io/ByteBuffer';
import { ThrowingReadable } from '@coderline/alphatab/io/IReadable';
import { Logger } from '@coderline/alphatab/Logger';
import type { Score } from '@coderline/alphatab/model/Score';
import { Settings } from '@coderline/alphatab/Settings';

/**
 * The ScoreLoader enables you easy loading of Scores using all
 * available importers
 * @public
 */
export class ScoreLoader {
    /**
     * Loads the given alphaTex string.
     * @param tex The alphaTex string.
     * @param settings The settings to use for parsing.
     * @returns The parsed {@see Score}.
     */
    public static loadAlphaTex(tex: string, settings?: Settings): Score {
        const parser = new AlphaTexImporter();
        parser.logErrors = true;
        parser.initFromString(tex, settings ?? new Settings());
        return parser.readScore();
    }

    /**
     * Loads a score asynchronously from the given datasource
     * @param path the source path to load the binary file from
     * @param success this function is called if the Score was successfully loaded from the datasource
     * @param error this function is called if any error during the loading occured.
     * @param settings settings for the score import
     * @target web
     */
    public static loadScoreAsync(
        path: string,
        success: (score: Score) => void,
        error: (error: any) => void,
        settings?: Settings
    ): void {
        FileDownload.start(
            path,
            data => {
                try {
                    success(ScoreLoader.loadScoreFromBytes(data, settings));
                } catch (e) {
                    error(e);
                }
            },
            error
        );
    }

    /**
     * Loads the score from the given binary data.
     * @param data The binary data containing a score in any known file format.
     * @param settings The settings to use during importing.
     * @returns The loaded score.
     */
    public static loadScoreFromBytes(data: Uint8Array, settings?: Settings): Score {
        if (!settings) {
            settings = new Settings();
        }

        const importers: ScoreImporter[] = Environment.buildImporters();
        Logger.debug('ScoreLoader', `Loading score from ${data.length} bytes using ${importers.length} importers`);
        let score: Score | null = null;
        const readable = new ThrowingReadable(ByteBuffer.fromBuffer(data));
        for (const importer of importers) {
            readable.reset();
            try {
                Logger.debug('ScoreLoader', `Importing using importer ${importer.name}`);
                importer.init(readable, settings);
                score = importer.readScore();
                Logger.debug('ScoreLoader', `Score imported using ${importer.name}`);
                break;
            } catch (e) {
                if (e instanceof UnsupportedFormatError) {
                    Logger.debug('ScoreLoader', `${importer.name} does not support the file`);
                } else {
                    Logger.error('ScoreLoader', 'Score import failed due to unexpected error: ', e);
                    throw e;
                }
            }
        }
        if (score) {
            return score;
        }
        throw new UnsupportedFormatError('No compatible importer found for file');
    }
}

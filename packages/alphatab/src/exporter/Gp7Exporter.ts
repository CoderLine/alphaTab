import { Logger } from '@coderline/alphatab/Logger';
import { JsonConverter } from '@coderline/alphatab/model/JsonConverter';
import type { Score } from '@coderline/alphatab/model/Score';
import type { Settings } from '@coderline/alphatab/Settings';
import { ZipEntry } from '@coderline/alphatab/zip/ZipEntry';
import { ScoreExporter } from '@coderline/alphatab/exporter/ScoreExporter';
import { Gp7ExporterSettings } from '@coderline/alphatab/exporter/Gp7ExporterSettings';
import type { Gp7ExporterSettingsJson } from '@coderline/alphatab/generated/exporter/Gp7ExporterSettingsJson';
import { Gp7ExporterSettingsSerializer } from '@coderline/alphatab/generated/exporter/Gp7ExporterSettingsSerializer';
import { GpifWriter } from '@coderline/alphatab/exporter//GpifWriter';
import { IOHelper } from '@coderline/alphatab/io/IOHelper';
import { BinaryStylesheet } from '@coderline/alphatab/importer/BinaryStylesheet';
import { PartConfiguration } from '@coderline/alphatab/importer/PartConfiguration';
import { ZipWriter } from '@coderline/alphatab/zip/ZipWriter';
import { LayoutConfiguration } from '@coderline/alphatab/importer/LayoutConfiguration';
/**
 * This ScoreExporter can write Guitar Pro 7+ (gp) files.
 * @public
 */
export class Gp7Exporter extends ScoreExporter {
    /**
     * The settings this exporter writes with.
     */
    public readonly exporterSettings: Gp7ExporterSettings;

    /**
     * Initializes a new instance of the {@link Gp7Exporter} class.
     * @param settings The settings to export with. An instance is used as-is, a JSON object is filled
     * into new settings with default values.
     */
    public constructor(settings: Gp7ExporterSettingsJson | Gp7ExporterSettings | null = null) {
        super();
        if (settings instanceof Gp7ExporterSettings) {
            this.exporterSettings = settings;
        } else {
            this.exporterSettings = new Gp7ExporterSettings();
            Gp7ExporterSettingsSerializer.fromJson(this.exporterSettings, settings);
        }
    }

    public get name(): string {
        return 'Guitar Pro 7-8';
    }

    public writeScore(score: Score): void {
        // GP7+ requires string and fret information for all notes which we might need to assign
        // during export. We work on a copy to keep the input score untouched.
        score = Gp7Exporter._cloneScore(score, this.settings);

        Logger.trace(this.name, 'Writing data entries');
        const gpifWriter: GpifWriter = new GpifWriter();
        const gpifXml = gpifWriter.writeXml(score);
        // Guitar Pro shows the dynamics of all beats or none: none if no marking is written
        if (!gpifWriter.hasDynamics) {
            score.stylesheet.hideDynamics = true;
        }
        const binaryStylesheet = BinaryStylesheet.writeForScore(score);
        const partConfiguration = PartConfiguration.writeForScore(score);
        const layoutConfiguration = LayoutConfiguration.writeForScore(score);

        Logger.trace(this.name, 'Writing ZIP entries');
        const fileSystem: ZipWriter = new ZipWriter(this.data);
        fileSystem.writeEntry(new ZipEntry('VERSION', IOHelper.stringToBytes('7.0')));
        fileSystem.writeEntry(new ZipEntry('Content/', new Uint8Array(0)));
        fileSystem.writeEntry(new ZipEntry('Content/BinaryStylesheet', binaryStylesheet));
        fileSystem.writeEntry(new ZipEntry('Content/PartConfiguration', partConfiguration));
        fileSystem.writeEntry(new ZipEntry('Content/LayoutConfiguration', layoutConfiguration));
        fileSystem.writeEntry(new ZipEntry('Content/score.gpif', IOHelper.stringToBytes(gpifXml)));

        if (gpifWriter.backingTrackAssetFileName) {
            fileSystem.writeEntry(
                new ZipEntry(gpifWriter.backingTrackAssetFileName!, score.backingTrack!.rawAudioFile!)
            );
            fileSystem.writeEntry(new ZipEntry('Content/Preferences.json', this._writePreferences()));
        }

        fileSystem.end();
    }

    /**
     * The content of `Content/Preferences.json`: the Guitar Pro UI state stored with the file.
     */
    private _writePreferences(): Uint8Array {
        const backingTrackVisible = this.exporterSettings.showBackingTrackPanel ? 'true' : 'false';
        return IOHelper.stringToBytes(`{"view":{"backingTrackVisible":${backingTrackVisible}}}`);
    }

    private static _cloneScore(score: Score, settings: Settings): Score {
        const clone = JsonConverter.jsObjectToScore(JsonConverter.scoreToJsObject(score), settings);
        // the raw audio is not serialized, we only read it during export so we can share it
        if (score.backingTrack && clone.backingTrack) {
            clone.backingTrack.rawAudioFile = score.backingTrack.rawAudioFile;
        }
        return clone;
    }
}

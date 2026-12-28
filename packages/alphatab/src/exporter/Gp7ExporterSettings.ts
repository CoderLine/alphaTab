import type { Gp7ExporterSettingsJson } from '@coderline/alphatab/generated/exporter/Gp7ExporterSettingsJson';
import { Gp7ExporterSettingsSerializer } from '@coderline/alphatab/generated/exporter/Gp7ExporterSettingsSerializer';

/**
 * The settings of the {@link Gp7Exporter}.
 * @since 1.10.0
 * @json
 * @json_root
 * @json_declaration
 * @public
 */
export class Gp7ExporterSettings {
    /**
     * Whether Guitar Pro opens the exported file with the audio track panel shown.
     * @remarks
     * Only has an effect when the score has a backing track with embedded audio.
     * @since 1.10.0
     * @defaultValue `false`
     * @category Exporter
     */
    public showBackingTrackPanel: boolean = false;

    /**
     * @target web
     */
    public fillFromJson(json: Gp7ExporterSettingsJson): void {
        Gp7ExporterSettingsSerializer.fromJson(this, json);
    }
}

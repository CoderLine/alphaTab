import type { AlphaTexExporterSettingsJson } from '@coderline/alphatab/generated/exporter/AlphaTexExporterSettingsJson';
import { AlphaTexExporterSettingsSerializer } from '@coderline/alphatab/generated/exporter/AlphaTexExporterSettingsSerializer';

/**
 * The settings of the {@link AlphaTexExporter}.
 * @since 1.10.0
 * @json
 * @json_root
 * @json_declaration
 * @public
 */
export class AlphaTexExporterSettings {
    /**
     * How many characters should be indented on formatted outputs. If set to negative values
     * formatted outputs are disabled.
     * @since 1.10.0
     * @defaultValue `2`
     * @category Exporter
     */
    public indent: number = 2;

    /**
     * Whether to write extended comments into the exported file (e.g. to mark where certain metadata or bars start).
     * @since 1.10.0
     * @defaultValue `false`
     * @category Exporter
     */
    public comments: boolean = false;

    /**
     * @target web
     */
    public fillFromJson(json: AlphaTexExporterSettingsJson): void {
        AlphaTexExporterSettingsSerializer.fromJson(this, json);
    }
}

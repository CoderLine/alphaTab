import { EngravingSettings } from '@coderline/alphatab/EngravingSettings';
import { BarSubElement } from '@coderline/alphatab/model/Bar';
import { TimeSignatureGlyph } from '@coderline/alphatab/rendering/glyphs/TimeSignatureGlyph';
import type { TabBarRenderer } from '@coderline/alphatab/rendering/TabBarRenderer';

/**
 * @internal
 */
export class TabTimeSignatureGlyph extends TimeSignatureGlyph {
    public override doLayout(): void {
        this.barSubElement = BarSubElement.GuitarTabsTimeSignature;
        super.doLayout();
    }

    private static readonly _commonScale: number = 1;

    protected get commonScale(): number {
        return TabTimeSignatureGlyph._commonScale;
    }

    protected get numberScale(): number {
        const renderer: TabBarRenderer = this.renderer as TabBarRenderer;
        return TabTimeSignatureGlyph._getNumberScale(renderer.bar.staff.tuning.length);
    }

    /**
     * The height of the time signatures on a tab staff with the given number of strings.
     */
    public static getHeightForStrings(metrics: EngravingSettings, stringCount: number): number {
        return TimeSignatureGlyph.getHeight(
            metrics,
            TabTimeSignatureGlyph._getNumberScale(stringCount),
            TabTimeSignatureGlyph._commonScale
        );
    }

    private static _getNumberScale(stringCount: number): number {
        return stringCount <= 4 ? EngravingSettings.GraceScale : 1;
    }
}

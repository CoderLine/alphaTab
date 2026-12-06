using System.Text;
using AlphaTab.Collections;

namespace AlphaTab.Platform.Svg;

partial class FontSizes
{
    public static void GenerateFontLookup(string family)
    {
        if (FontSizeLookupTables.Has(family))
        {
            return;
        }

        using var canvas = new AlphaSkiaCanvas();
        canvas.BeginRender(10, 10);
        using var style = new AlphaSkiaTextStyle(
            new [] {family},
            400,
            false
        );
        var widths = new List<int>();
        var ascents = new List<double>();
        var descents = new List<double>();
        for (var i = ControlChars; i < 255; i++)
        {
            var s = $"{(char)i}";
            using var metrics = canvas.MeasureText(s, style, MeasureSize, AlphaSkiaTextAlign.Left, AlphaSkiaTextBaseline.Alphabetic);
            widths.Add((int)metrics.Width);
            ascents.Add(metrics.ActualBoundingBoxAscent);
            descents.Add(metrics.ActualBoundingBoxDescent);
        }

        double fontAscent;
        double fontDescent;
        using (var fontMetrics = canvas.MeasureText("H", style, MeasureSize, AlphaSkiaTextAlign.Left, AlphaSkiaTextBaseline.Alphabetic))
        {
            fontAscent = fontMetrics.FontBoundingBoxAscent;
            fontDescent = fontMetrics.FontBoundingBoxDescent;
        }

        canvas.EndRender().Dispose();

        var data = new FontSizeDefinition(new Uint8Array(widths), new Float32Array(ascents), new Float32Array(descents),
            fontAscent, fontDescent);
        FontSizeLookupTables.Set(family, data);
    }
}

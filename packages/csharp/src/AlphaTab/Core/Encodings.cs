using System;
using System.Text;

namespace AlphaTab.Core;

internal partial class Encodings
{
    private static readonly DecoderFallback Replacement = new DecoderReplacementFallback("\uFFFD");

    public static string? Decode(string name, byte[] bytes, int start, int count)
    {
        return _find(name)?.GetString(bytes, start, count);
    }

    private static Encoding? _find(string name)
    {
        if (name == "utf-8")
        {
            return Encoding.UTF8;
        }

        try
        {
            return
#if !NETSTANDARD2_0
                CodePagesEncodingProvider.Instance.GetEncoding(name, EncoderFallback.ReplacementFallback, Replacement) ??
#endif
                Encoding.GetEncoding(name, EncoderFallback.ReplacementFallback, Replacement);
        }
        catch (ArgumentException)
        {
            return null;
        }
    }

    public static byte[] Encode(string text)
    {
        return Encoding.UTF8.GetBytes(text);
    }
}

using System;
using System.ComponentModel;
using System.Globalization;

namespace AlphaTab;

/// <remarks>
/// In XAML a string converts to a URI source (<see cref="FromUri"/>).
/// </remarks>
[TypeConverter(typeof(AlphaTabSourceConverter))]
public partial class AlphaTabSource
{
    /// <summary>
    /// A file behind a URI, read and parsed on the thread pool, compared by the URI string. Every control reads
    /// absolute <c>file:</c> and <c>http(s):</c> URIs; controls add their own schemes and relative URIs (e.g.
    /// <c>pack:</c> in WPF, <c>avares:</c> in Avalonia, <c>content:</c> on Android).
    /// </summary>
    /// <param name="uri">The URI of the file.</param>
    public static AlphaTabSource FromUri(System.Uri uri)
    {
        return Url(uri.OriginalString);
    }

    /// <summary>
    /// The content of a file opened by <paramref name="open"/>, e.g. an embedded resource, read and parsed on the
    /// UI thread; the stream is disposed afterwards. Two sources are equal when they hold the same delegate
    /// instance.
    /// </summary>
    /// <param name="open">Opens the stream to read.</param>
    public static AlphaTabSource FromStream(Func<System.IO.Stream> open)
    {
        return Platform(open);
    }
}

/// <summary>
/// Converts strings and <see cref="System.Uri"/>s to URI sources (<see cref="AlphaTabSource.FromUri"/>), e.g. for
/// XAML attributes. Absolute and relative URIs are accepted; controls resolve relative ones against their own base.
/// </summary>
/// <since>1.10.0</since>
public sealed class AlphaTabSourceConverter : TypeConverter
{
    /// <inheritdoc />
    public override bool CanConvertFrom(ITypeDescriptorContext? context, Type sourceType)
    {
        return sourceType == typeof(string) || sourceType == typeof(System.Uri) ||
               base.CanConvertFrom(context, sourceType);
    }

    /// <inheritdoc />
    public override bool CanConvertTo(ITypeDescriptorContext? context, Type? destinationType)
    {
        return destinationType == typeof(string) || base.CanConvertTo(context, destinationType);
    }

    /// <inheritdoc />
    public override object? ConvertFrom(ITypeDescriptorContext? context, CultureInfo? culture, object value)
    {
        switch (value)
        {
            case System.Uri uri:
                return AlphaTabSource.FromUri(uri);
            case string text:
                var trimmed = text.Trim();
                if (trimmed.Length == 0)
                {
                    return null;
                }

                return AlphaTabSource.FromUri(new System.Uri(trimmed, UriKind.RelativeOrAbsolute));
            default:
                return base.ConvertFrom(context, culture, value);
        }
    }

    /// <inheritdoc />
    public override object? ConvertTo(ITypeDescriptorContext? context, CultureInfo? culture, object? value,
        Type destinationType)
    {
        if (destinationType == typeof(string) && value is AlphaTabSource { Kind: AlphaTabSourceKind.Url } source)
        {
            return (string?)source.Value;
        }

        return base.ConvertTo(context, culture, value, destinationType);
    }
}

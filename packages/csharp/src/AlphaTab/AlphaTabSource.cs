using System;
using System.ComponentModel;
using System.Globalization;
using System.Linq;

namespace AlphaTab;

/// <summary>
/// The score a control displays. Sources are compared by value: setting an equal source again does not
/// reload the score.
/// </summary>
/// <remarks>
/// In XAML a string converts to a <see cref="Uri"/> source.
/// </remarks>
/// <since>1.10.0</since>
[TypeConverter(typeof(AlphaTabSourceConverter))]
public abstract record AlphaTabSource
{
    private AlphaTabSource()
    {
    }

    /// <summary>
    /// A file behind a URI, read and parsed on the thread pool. Every host reads <c>file:</c> and
    /// <c>http(s):</c>; hosts add their own schemes (e.g. <c>pack:</c> in WPF, <c>avares:</c> in
    /// Avalonia, <c>content:</c> on Android).
    /// </summary>
    public sealed record Uri(System.Uri Value) : AlphaTabSource;

    /// <summary>
    /// A file in the assets of the app (e.g. the MAUI app package, Avalonia resources, WPF pack
    /// resources), resolved by the host and read and parsed on the thread pool.
    /// </summary>
    public sealed record Asset(string Path) : AlphaTabSource;

    /// <summary>
    /// The content of a file in any format alphaTab reads (Guitar Pro, MusicXML, Capella, …), parsed on
    /// the UI thread. Two sources are equal when their bytes are equal; the array must not change
    /// afterwards.
    /// </summary>
    public sealed record Bytes(byte[] Data) : AlphaTabSource
    {
        /// <inheritdoc />
        public bool Equals(Bytes? other)
        {
            return other is not null && (ReferenceEquals(Data, other.Data) || Data.SequenceEqual(other.Data));
        }

        /// <inheritdoc />
        public override int GetHashCode()
        {
            var hash = Data.Length;
            foreach (var b in Data)
            {
                hash = unchecked(hash * 31 + b);
            }

            return hash;
        }

        /// <inheritdoc />
        public override string ToString()
        {
            return $"Bytes({Data.Length} bytes)";
        }
    }

    /// <summary>A score already loaded or built by the app, compared by identity.</summary>
    public sealed record Score(Model.Score Value) : AlphaTabSource
    {
        /// <inheritdoc />
        public bool Equals(Score? other)
        {
            return other is not null && ReferenceEquals(Value, other.Value);
        }

        /// <inheritdoc />
        public override int GetHashCode()
        {
            return System.Runtime.CompilerServices.RuntimeHelpers.GetHashCode(Value);
        }
    }

    /// <summary>A score written in alphaTex, parsed on the UI thread.</summary>
    public sealed record Tex(string Text) : AlphaTabSource;

    /// <summary>
    /// The content of a file opened by <paramref name="Open"/>, e.g. an embedded resource, read and
    /// parsed on the UI thread; the stream is disposed afterwards. Two sources are equal when they hold
    /// the same delegate instance.
    /// </summary>
    public sealed record Stream(Func<System.IO.Stream> Open) : AlphaTabSource
    {
        /// <inheritdoc />
        public bool Equals(Stream? other)
        {
            return other is not null && ReferenceEquals(Open, other.Open);
        }

        /// <inheritdoc />
        public override int GetHashCode()
        {
            return System.Runtime.CompilerServices.RuntimeHelpers.GetHashCode(Open);
        }
    }
}

/// <summary>
/// Converts strings to <see cref="AlphaTabSource.Uri"/> sources, e.g. for XAML attributes. Absolute and
/// relative URIs are accepted; hosts resolve relative ones against their own base.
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
                return new AlphaTabSource.Uri(uri);
            case string text:
                var trimmed = text.Trim();
                if (trimmed.Length == 0)
                {
                    return null;
                }

                return new AlphaTabSource.Uri(new System.Uri(trimmed, UriKind.RelativeOrAbsolute));
            default:
                return base.ConvertFrom(context, culture, value);
        }
    }

    /// <inheritdoc />
    public override object? ConvertTo(ITypeDescriptorContext? context, CultureInfo? culture, object? value,
        Type destinationType)
    {
        if (destinationType == typeof(string) && value is AlphaTabSource.Uri uri)
        {
            return uri.Value.OriginalString;
        }

        return base.ConvertTo(context, culture, value, destinationType);
    }
}

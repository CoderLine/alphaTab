using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Globalization;
using System.Linq;

namespace AlphaTab;

/// <remarks>
/// In XAML, <c>"all"</c> converts to <see cref="All"/>, comma separated indexes (<c>"0,2"</c>) to
/// <see cref="Indexes(int[])"/> and an empty string to <see cref="First"/>.
/// </remarks>
[TypeConverter(typeof(TrackSelectionConverter))]
public partial class TrackSelection
{
    /// <inheritdoc cref="Indexes(IList{double})"/>
    public static TrackSelection Indexes(params int[] indexes)
    {
        return Indexes(indexes.Select(i => (double)i).ToList());
    }

    /// <inheritdoc cref="Tracks(IList{Model.Track})"/>
    public static TrackSelection Tracks(IEnumerable<Model.Track> tracks)
    {
        return Tracks(tracks.ToList());
    }

    /// <inheritdoc cref="Tracks(IList{Model.Track})"/>
    public static TrackSelection Tracks(params Model.Track[] tracks)
    {
        return Tracks((IList<Model.Track>)tracks);
    }
}

/// <summary>
/// Converts strings to <see cref="TrackSelection"/>s and back: <c>"all"</c>, comma separated track
/// indexes such as <c>"0,2"</c>, and an empty string for the first track.
/// </summary>
/// <since>1.10.0</since>
public sealed class TrackSelectionConverter : TypeConverter
{
    /// <inheritdoc />
    public override bool CanConvertFrom(ITypeDescriptorContext? context, Type sourceType)
    {
        return sourceType == typeof(string) || base.CanConvertFrom(context, sourceType);
    }

    /// <inheritdoc />
    public override bool CanConvertTo(ITypeDescriptorContext? context, Type? destinationType)
    {
        return destinationType == typeof(string) || base.CanConvertTo(context, destinationType);
    }

    /// <inheritdoc />
    /// <exception cref="FormatException">A part of the string is no track index.</exception>
    public override object? ConvertFrom(ITypeDescriptorContext? context, CultureInfo? culture, object value)
    {
        if (value is not string text)
        {
            return base.ConvertFrom(context, culture, value);
        }

        var trimmed = text.Trim();
        if (trimmed.Length == 0 || trimmed.Equals("first", StringComparison.OrdinalIgnoreCase))
        {
            return TrackSelection.First;
        }

        if (trimmed.Equals("all", StringComparison.OrdinalIgnoreCase))
        {
            return TrackSelection.All;
        }

        var parts = trimmed.Split(',');
        var indexes = new int[parts.Length];
        for (var i = 0; i < parts.Length; i++)
        {
            if (!int.TryParse(parts[i].Trim(), NumberStyles.Integer, CultureInfo.InvariantCulture,
                    out indexes[i]))
            {
                throw new FormatException($"'{text}' is no track selection: expected 'all' or track indexes like '0,2'.");
            }
        }

        return TrackSelection.Indexes(indexes);
    }

    /// <inheritdoc />
    public override object? ConvertTo(ITypeDescriptorContext? context, CultureInfo? culture, object? value,
        Type destinationType)
    {
        if (destinationType == typeof(string) && value is TrackSelection selection)
        {
            if (selection.IsAll)
            {
                return "all";
            }

            return string.Join(",", selection.TrackIndexes.Select(i => ((int)i).ToString(CultureInfo.InvariantCulture)));
        }

        return base.ConvertTo(context, culture, value, destinationType);
    }
}

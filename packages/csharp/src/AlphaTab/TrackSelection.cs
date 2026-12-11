using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Globalization;
using System.Linq;

namespace AlphaTab;

/// <summary>
/// The tracks of the score a control renders. Selections are compared by value: setting an equal
/// selection again does not re-render.
/// </summary>
/// <remarks>
/// In XAML, <c>"all"</c> converts to <see cref="All"/>, comma separated indexes (<c>"0,2"</c>) to
/// <see cref="Indexes"/> and an empty string to <see cref="First"/>.
/// </remarks>
/// <since>1.10.0</since>
[TypeConverter(typeof(TrackSelectionConverter))]
public abstract record TrackSelection
{
    private TrackSelection()
    {
    }

    /// <summary>The first track of the score.</summary>
    public static TrackSelection First { get; } = new FirstTrack();

    /// <summary>All tracks of the score.</summary>
    public static TrackSelection All { get; } = new AllTracks();

    /// <summary>
    /// The tracks with the given indexes (<c>Track.Index</c>). Indexes outside the score are ignored; no
    /// index, or none inside the score, renders the first track.
    /// </summary>
    public static TrackSelection Indexes(params int[] indexes)
    {
        return indexes.Length == 0 ? First : new TrackIndexes(indexes.ToArray());
    }

    /// <summary>
    /// The given tracks, e.g. tracks picked from <c>Score.Tracks</c>: the selection of their indexes
    /// (<see cref="Indexes"/>), so it applies to every score with tracks at these indexes. No track renders
    /// the first track.
    /// </summary>
    public static TrackSelection Of(IEnumerable<Model.Track> tracks)
    {
        return Indexes(tracks.Select(t => (int)t.Index).ToArray());
    }

    /// <inheritdoc cref="Of(IEnumerable{Model.Track})"/>
    public static TrackSelection Of(params Model.Track[] tracks)
    {
        return Of((IEnumerable<Model.Track>)tracks);
    }

    /// <summary>
    /// The track indexes in the form <c>AlphaTabApiBase.RenderScore</c> takes, limited to the tracks of
    /// <paramref name="score"/>.
    /// </summary>
    internal abstract IList<double>? ToTrackIndexes(Model.Score score);

    private sealed record FirstTrack : TrackSelection
    {
        internal override IList<double>? ToTrackIndexes(Model.Score score)
        {
            return null;
        }

        public override string ToString()
        {
            return "First";
        }
    }

    private sealed record AllTracks : TrackSelection
    {
        internal override IList<double>? ToTrackIndexes(Model.Score score)
        {
            return new List<double> { -1 };
        }

        public override string ToString()
        {
            return "All";
        }
    }

    private sealed record TrackIndexes(int[] Values) : TrackSelection
    {
        public bool Equals(TrackIndexes? other)
        {
            return other is not null && Values.SequenceEqual(other.Values);
        }

        public override int GetHashCode()
        {
            var hash = Values.Length;
            foreach (var v in Values)
            {
                hash = unchecked(hash * 31 + v);
            }

            return hash;
        }

        internal override IList<double>? ToTrackIndexes(Model.Score score)
        {
            var indexes = new List<double>();
            foreach (var index in Values)
            {
                if (index >= 0 && index < score.Tracks.Count)
                {
                    indexes.Add(index);
                }
            }

            return indexes.Count == 0 ? null : indexes;
        }

        public override string ToString()
        {
            return string.Join(",", Values);
        }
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
            if (ReferenceEquals(selection, TrackSelection.First))
            {
                return string.Empty;
            }

            return ReferenceEquals(selection, TrackSelection.All) ? "all" : selection.ToString();
        }

        return base.ConvertTo(context, culture, value, destinationType);
    }
}

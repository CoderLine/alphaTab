using System.Collections.Generic;
using System.Linq;
using AlphaTab.Model;

namespace AlphaTab
{
    /// <summary>The <c>Tracks</c> property shared by the WPF and WinForms controls.</summary>
    internal static class ControlTracks
    {
        /// <summary>
        /// The score of the first track and the indexes of the given tracks belonging to it, or <c>null</c>
        /// without tracks.
        /// </summary>
        public static (Score Score, IList<double> Indexes)? Resolve(IEnumerable<Track>? tracks)
        {
            if (tracks == null)
            {
                return null;
            }

            Score? score = null;
            var indexes = new List<double>();
            foreach (var track in tracks)
            {
                score ??= track.Score;
                if (score == track.Score)
                {
                    indexes.Add(track.Index);
                }
            }

            return score == null ? null : (score, indexes);
        }

        /// <summary>Whether the engine renders exactly <paramref name="tracks"/>.</summary>
        public static bool AreRendered<TSettings>(AlphaTabApiBase<TSettings> api, IEnumerable<Track>? tracks)
        {
            return tracks != null && api.Score != null && api.Tracks.SequenceEqual(tracks);
        }

        /// <summary>Renders <paramref name="tracks"/> of their score with <paramref name="api"/>.</summary>
        public static void Render<TSettings>(AlphaTabApiBase<TSettings> api, IEnumerable<Track>? tracks)
        {
            var resolved = Resolve(tracks);
            if (resolved is { } r)
            {
                api.RenderScore(r.Score, r.Indexes);
            }
        }
    }
}

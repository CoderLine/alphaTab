using System.Collections.Generic;
using System.Linq;
using AlphaTab.Model;

namespace AlphaTab
{
    /// <summary>The <c>Tracks</c> property shared by the WPF and WinForms controls.</summary>
    internal static class ControlTracks
    {
        /// <summary>
        /// The score of the first track and the selection of the given tracks belonging to it, or <c>null</c>
        /// without tracks.
        /// </summary>
        public static (Score Score, TrackSelection Selection)? Resolve(IEnumerable<Track>? tracks)
        {
            if (tracks == null)
            {
                return null;
            }

            var list = tracks.ToList();
            var score = list.Count == 0 ? null : list[0].Score;
            return score == null ? null : (score, TrackSelection.Tracks(list.Where(t => t.Score == score)));
        }

        /// <summary>Whether the API object renders exactly <paramref name="tracks"/>.</summary>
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
                api.RenderScore(r.Score, r.Selection.Resolve(r.Score));
            }
        }
    }
}

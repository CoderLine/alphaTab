using System.Collections.Generic;
using System.Linq;
using AlphaTab.Model;
using AlphaTab.Platform.CSharp;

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

        /// <summary>
        /// Applies <paramref name="tracks"/> as a score source with their selection, through the same source applier
        /// as <c>Source</c> and <c>TrackSelection</c>: the input set last wins.
        /// </summary>
        public static void Render<TSettings>(AlphaTabApiBase<TSettings> api, IEnumerable<Track>? tracks)
        {
            var resolved = Resolve(tracks);
            if (resolved is { } r && api.Platform is ManagedPlatformFacade<TSettings> platform)
            {
                platform.Sources.Apply(AlphaTabSource.Score(r.Score), r.Selection);
            }
        }
    }
}

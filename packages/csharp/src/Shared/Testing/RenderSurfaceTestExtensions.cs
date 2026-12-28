using System.Collections.Generic;
using AlphaTab.Rendering.Utils;

namespace AlphaTab.Platform.Hosted;

/// <summary>Reads of the hosted models the tests of the .NET hosts share.</summary>
internal static class RenderSurfaceTestExtensions
{
    /// <summary>
    /// The result ids of the placeholders showing the image of the current layout and render scale, in layout order.
    /// </summary>
    public static IList<string> RenderedResultIds(this RenderSurfaceModel model)
    {
        var ids = new List<string>();
        for (var i = 0; i < model.Count; i++)
        {
            if (model.ImageAt(i) != null && !model.IsImageStale(i))
            {
                ids.Add(model.ResultIdAt(i));
            }
        }

        return ids;
    }

    /// <summary>The bounds of the selection block at <paramref name="index"/> in port units.</summary>
    public static Bounds SelectionAt(this CursorModel cursors, int index)
    {
        return cursors.SelectionInto(index, new Bounds());
    }
}

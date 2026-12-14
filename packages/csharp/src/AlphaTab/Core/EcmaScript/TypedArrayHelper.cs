namespace AlphaTab.Core.EcmaScript;

internal static class TypedArrayHelper
{
    /// <summary>
    /// Resolves a relative (negative = from end) JS index into the range [0, length].
    /// </summary>
    public static int ResolveIndex(double index, int length)
    {
        if (double.IsNaN(index))
        {
            return 0;
        }

        if (index < 0)
        {
            index += length;
            return index < 0 ? 0 : (int)index;
        }

        return index > length ? length : (int)index;
    }
}

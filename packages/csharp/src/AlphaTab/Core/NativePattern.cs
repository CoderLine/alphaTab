using System.Text.RegularExpressions;

namespace AlphaTab.Core;

internal class NativePattern
{
    private readonly Regex _regex;

    public NativePattern(string source, bool ignoresCase)
    {
        _regex = new Regex(source, RegexOptions.CultureInvariant | (ignoresCase ? RegexOptions.IgnoreCase : 0));
    }

    public int[]? Find(string text, int from)
    {
        var match = _regex.Match(text, from);
        var group = match.Groups[1];
        return match.Success
            ? new[] { match.Index, match.Index + match.Length, group.Index, group.Index + group.Length }
            : null;
    }
}

using System;
using System.Collections.Concurrent;
using System.Text.RegularExpressions;

namespace AlphaTab.Core;

internal class NativePattern
{
    private static readonly ConcurrentDictionary<string, NativePattern> Kept = new();

    private readonly Regex _regex;

    public NativePattern(string source, bool ignoresCase)
    {
        _regex = new Regex(source,
            RegexOptions.Compiled | RegexOptions.CultureInvariant | (ignoresCase ? RegexOptions.IgnoreCase : 0));
    }

    public static NativePattern Keep(string key, Func<NativePattern> create)
    {
        return Kept.GetOrAdd(key, _ => create());
    }

    public int[]? Find(string text, int from)
    {
        var match = _regex.Match(text, from);
        if (!match.Success)
        {
            return null;
        }

        var ranges = new int[match.Groups.Count * 2];
        for (var i = 0; i < match.Groups.Count; i++)
        {
            var group = match.Groups[i];
            ranges[i * 2] = group.Success ? group.Index : -1;
            ranges[i * 2 + 1] = group.Success ? group.Index + group.Length : -1;
        }

        return ranges;
    }
}

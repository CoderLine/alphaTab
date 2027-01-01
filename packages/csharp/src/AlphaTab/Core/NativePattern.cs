using System.Collections.Concurrent;
using System.Linq;
using System.Text.RegularExpressions;

namespace AlphaTab.Core;

internal class NativePattern
{
    private static readonly ConcurrentDictionary<(string Source, string Flags), Regex> Compiled = new();

    private readonly Regex _regex;

    public NativePattern(string source, string flags)
    {
        _regex = Compiled.GetOrAdd((source, flags), static key => _compile(key.Source, key.Flags));
    }

    private static Regex _compile(string source, string flags)
    {
        var options = RegexOptions.Compiled | RegexOptions.CultureInvariant;
        foreach (var flag in flags)
        {
            options |= flag switch
            {
                'i' => RegexOptions.IgnoreCase,
                'm' => RegexOptions.Multiline,
                's' => RegexOptions.Singleline,
                _ => RegexOptions.None
            };
        }

        return new Regex(source, options);
    }

    public int[]? Find(string text, int from)
    {
        var match = _regex.Match(text, from);
        return match.Success
            ? match.Groups.Cast<Group>()
                .SelectMany(g => g.Success ? new[] { g.Index, g.Index + g.Length } : new[] { -1, -1 })
                .ToArray()
            : null;
    }
}

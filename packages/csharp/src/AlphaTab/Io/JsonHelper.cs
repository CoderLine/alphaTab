using System;
using System.Collections;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using AlphaTab.Collections;

namespace AlphaTab.Io;

internal partial class JsonHelper
{
    private static IMap<string, object?>? _asMap(object? value)
    {
        return value switch
        {
            IMap<string, object?> map => map,
            IMap map => new Map<string, object?>(map.ObjectEntries()
                .Select(e => new MapEntry<string, object?>(_textOf(e.V0), e.V1))),
            IDictionary map => new Map<string, object?>(map.Keys.Cast<object>()
                .Select(key => new MapEntry<string, object?>(_textOf(key), map[key]))),
            IEnumerable<KeyValuePair<string, object?>> map => new Map<string, object?>(map),
            _ => null
        };
    }

    private static string _textOf(object? key)
    {
        return Convert.ToString(key, CultureInfo.InvariantCulture)!;
    }
}

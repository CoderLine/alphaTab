using System;
using System.Collections.Generic;
using System.Linq;

namespace AlphaTab.Core;

internal static class Enums
{
    public static T? ByName<T>(string name, object _, bool ignoresCase = false) where T : struct
    {
        // TryParse also takes numbers, several names with commas between them and spaces
        var isName = name.All(c => char.IsLetterOrDigit(c) || c == '_') && !char.IsDigit(name.FirstOrDefault());
        return isName && Enum.TryParse(name, ignoresCase, out T value) ? value : null;
    }

    public static T? ByNumber<T>(double value, object _) where T : struct
    {
        return (T)Enum.ToObject(typeof(T), (int)value);
    }

    public static IEnumerable<object> Values(Type type)
    {
        return Enum.GetValues(type).Cast<int>().Select(v => (object)(double)v);
    }
}

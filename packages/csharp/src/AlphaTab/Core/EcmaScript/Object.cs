using System;
using System.Collections.Generic;
using System.Linq;
using AlphaTab.Collections;

namespace AlphaTab.Core.EcmaScript;

internal static class Object
{
    public static IList<object> Values(Type type)
    {
        return Enums.Values(type).ToArray();
    }

    public static IList<ArrayTuple<TKey, TValue>> Entries<TKey, TValue>(
        Record<TKey, TValue> type)
    {
        return type.Select((MapEntry<TKey, TValue> e) =>
            new ArrayTuple<TKey, TValue>(e.Key, e.Value)).ToArray();
    }
}

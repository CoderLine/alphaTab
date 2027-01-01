using System.Collections;
using System.Collections.Generic;
using System.Linq;

namespace AlphaTab.Core.EcmaScript;

internal static class Array
{
    public static bool IsArray(object? o)
    {
        return o is not string and IList;
    }

    public static IList<T> From<T>(IEnumerable<T> x)
    {
        return AlphaTab.Collections.Lists.From(x);
    }

    public static IList<TOut> From<T, TOut>(IEnumerable<T> x, System.Func<T, double, TOut> map)
    {
        return AlphaTab.Collections.Lists.From(x).Map((item, index, _) => map(item, index));
    }

    public static IList<T> From<T>(IEnumerator<T> x)
    {
        var list = new AlphaTab.Collections.List<T>();
        while (x.MoveNext())
        {
            list.Add(x.Current);
        }

        return list;
    }

    /// <summary>
    /// The entries of a map as JavaScript gives them: <c>[key, value]</c>.
    /// </summary>
    public static IList<ArrayTuple<TKey, TValue>> From<TKey, TValue>(IEnumerable<AlphaTab.Collections.MapEntry<TKey, TValue>> x)
    {
        return AlphaTab.Collections.Lists.From(x.Select(e => new ArrayTuple<TKey, TValue>(e.Key, e.Value)));
    }

    public static IList<double> From(Uint8Array x) => x.ToList();
    public static IList<double> From(Int16Array x) => x.ToList();
    public static IList<double> From(Int32Array x) => x.ToList();
    public static IList<double> From(Float32Array x) => x.ToList();
    public static IList<double> From(Float64Array x) => x.ToList();
}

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
        return x.ToList();
    }

    public static IList<TOut> From<T, TOut>(IEnumerable<T> x, System.Func<T, double, TOut> map)
    {
        var list = new List<TOut>();
        var i = 0;
        foreach (var item in x)
        {
            list.Add(map(item, i++));
        }

        return list;
    }

    public static IList<double> From(Float32Array x)
    {
        var list = new List<double>((int)x.Length);
        for (var i = 0; i < x.Length; i++)
        {
            list.Add(x[i]);
        }

        return list;
    }

    public static IList<double> From(Float64Array x)
    {
        var list = new List<double>((int)x.Length);
        for (var i = 0; i < x.Length; i++)
        {
            list.Add(x[i]);
        }

        return list;
    }

    public static IList<double> From(Int16Array x)
    {
        var list = new List<double>((int)x.Length);
        for (var i = 0; i < x.Length; i++)
        {
            list.Add(x[i]);
        }

        return list;
    }

    public static IList<double> From(Int32Array x)
    {
        var list = new List<double>((int)x.Length);
        for (var i = 0; i < x.Length; i++)
        {
            list.Add(x[i]);
        }

        return list;
    }

    public static IList<double> From(Uint8Array x)
    {
        var list = new List<double>((int)x.Length);
        for (var i = 0; i < x.Length; i++)
        {
            list.Add(x[i]);
        }

        return list;
    }

    public static IList<T> From<T>(IEnumerator<T> x)
    {
        var list = new List<T>();
        foreach (var i in x)
        {
            list.Add(i);
        }
        return list;
    }
}

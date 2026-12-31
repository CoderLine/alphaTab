using System;
using System.Collections.Generic;
using System.Linq;
using System.Runtime.CompilerServices;

namespace AlphaTab.Collections;

/// <summary>
/// What the shared <see cref="List"/> needs from a list, for the lists of alphaTab and for those of apps.
/// </summary>
internal static class ListStorage
{
    public static T Missing<T>(this IList<T> list)
    {
        return NativeArrays.Missing(System.Array.Empty<T>());
    }

    [MethodImpl(MethodImplOptions.AggressiveInlining)]
    public static T GetAt<T>(this IList<T> list, int index)
    {
        return list[index];
    }

    public static void SetAt<T>(this IList<T> list, int index, T value)
    {
        if (index >= list.Count)
        {
            list.Resize(index + 1);
        }

        list[index] = value;
    }

    public static void AddRange<T>(this IList<T> list, IList<T> source, int start, int count)
    {
        if (list is System.Collections.Generic.List<T> l && start == 0 && count == source.Count)
        {
            l.AddRange(source);
            return;
        }

        for (var i = 0; i < count; i++)
        {
            list.Add(source[start + i]);
        }
    }

    public static void RemoveRange<T>(this IList<T> list, int index, int count)
    {
        if (list is System.Collections.Generic.List<T> l)
        {
            l.RemoveRange(index, count);
            return;
        }

        for (var i = index + count - 1; i >= index; i--)
        {
            list.RemoveAt(i);
        }
    }

    public static void Resize<T>(this IList<T> list, int length)
    {
        if (length < list.Count)
        {
            list.RemoveRange(length, list.Count - length);
        }

        while (list.Count < length)
        {
            list.Add(default!);
        }
    }

    public static void Reserve<T>(this IList<T> list, int count)
    {
        if (list is System.Collections.Generic.List<T> l && l.Capacity < count)
        {
            l.Capacity = count;
        }
    }

    public static int IndexFrom<T>(this IList<T> list, T item, int start)
    {
        if (list is System.Collections.Generic.List<T> l && (typeof(T).IsValueType || typeof(T) == typeof(string)))
        {
            // NaN is not equal to itself
            return Items.IsEqual(item, item) ? l.IndexOf(item, start) : -1;
        }

        for (var i = start; i < list.Count; i++)
        {
            if (Items.IsEqual(list[i], item))
            {
                return i;
            }
        }

        return -1;
    }

    /// <summary>
    /// <c>[...items]</c> in a collection initializer.
    /// </summary>
    public static void Add<T>(this IList<T> list, IEnumerable<T> items)
    {
        list.Push(items);
    }

    /// <summary>
    /// <c>list.push(...items)</c>
    /// </summary>
    public static void Push<T>(this IList<T> list, IEnumerable<T> items)
    {
        // the elements can be those of the list itself
        foreach (var item in Lists.From(items))
        {
            list.Add(item);
        }
    }

    /// <summary>
    /// <c>list.splice(start, deleteCount, ...items)</c>
    /// </summary>
    public static IList<T> Splice<T>(this IList<T> list, double start, double deleteCount, IEnumerable<T> items)
    {
        return list.Splice(start, deleteCount, Lists.From(items).ToArray());
    }

    public static void SpliceWithoutResult<T>(this IList<T> list, double start, double deleteCount, IEnumerable<T> items)
    {
        list.SpliceWithoutResult(start, deleteCount, Lists.From(items).ToArray());
    }

    /// <summary>
    /// A filter whose predicate narrows the type of the elements.
    /// </summary>
    public static IList<TResult> Filter<T, TResult>(this IList<T> list, Func<T, double, IList<T>, bool> test)
    {
        return list.Filter(test).Map((item, _, _) => (TResult)(object)item!);
    }

    /// <summary>
    /// Whole numbers become numbers of JavaScript: <c>texts.map(t => t.length)</c> is a <c>number[]</c>.
    /// </summary>
    public static IList<double> Map<T>(this IList<T> list, Func<T, double, IList<T>, int> convert)
    {
        return list.Map<T, double>((item, index, self) => convert(item, index, self));
    }

    /// <summary>
    /// The elements an app put into a list of <c>unknown</c>.
    /// </summary>
    public static bool Includes(this System.Collections.IList list, object item)
    {
        return list.Contains(item);
    }
}

using System;
using System.Collections;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;

namespace AlphaTab.Collections;

internal partial class Items
{
    public static bool IsEqual<T>(T a, T b)
    {
        if (typeof(T) == typeof(double))
        {
            return (double)(object)a! == (double)(object)b!;
        }

        if (typeof(T) == typeof(float))
        {
            return (float)(object)a! == (float)(object)b!;
        }

        return IsSame(a, b) && a is not (double.NaN or float.NaN);
    }

    public static bool IsSame<T>(T a, T b)
    {
        if (typeof(T).IsValueType)
        {
            return EqualityComparer<T>.Default.Equals(a, b);
        }

        // two delegates of one method are one function in JavaScript
        return ReferenceEquals(a, b) || (a is string or ValueType or Delegate && a.Equals(b));
    }

    public static bool HasUndefined()
    {
        return false;
    }

    public static string ToText<T>(T item)
    {
        return item switch
        {
            float f => ((double)f).ToInvariantString(),
            IList list => string.Join(",", list.Cast<object?>().Select(ToText)),
            _ => Convert.ToString(item.ToTemplate(), CultureInfo.InvariantCulture)!
        };
    }

    public static string JoinTexts(string[] texts, string separator)
    {
        return string.Join(separator, texts);
    }

    public static IEnumerator<T> Iterate<T>(Func<int> count, Func<int, T> item)
    {
        for (var i = 0; i < count(); i++)
        {
            yield return item(i);
        }
    }
}

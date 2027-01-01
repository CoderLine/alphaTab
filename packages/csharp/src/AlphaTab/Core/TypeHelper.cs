using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Runtime.CompilerServices;
using System.Threading.Tasks;

namespace AlphaTab.Core
{
    internal static class TypeHelper
    {
        public static IList<T> CreateList<T>(params T[] values)
        {
            return new List<T>(values);
        }

        public static IEnumerable<ArrayTuple<TKey, TValue>> Entries<TKey, TValue>(
            this AlphaTab.Collections.IValueTypeMap<TKey, TValue> map) where TValue : struct
        {
            foreach (var (key, value) in map)
            {
                yield return new ArrayTuple<TKey, TValue>(key, value);
            }
        }

        public static string ToLowerCase(this string s)
        {
            return s.ToLowerInvariant();
        }

        public static string ToUpperCase(this string s)
        {
            return s.ToUpperInvariant();
        }

        public static string ToInvariantString(this double num, double radix)
        {
            return Numbers.ToRadix(num, radix);
        }

        public static string ToInvariantString(this double num)
        {
            return Numbers.ToText(num);
        }

        public static string ToInvariantString(this int num)
        {
            return num.ToString(CultureInfo.InvariantCulture);
        }

        public static string ToInvariantString(this Enum num)
        {
            return ((IConvertible)num).ToInt32(CultureInfo.InvariantCulture)
                .ToString(CultureInfo.InvariantCulture);
        }
        public static string Replace(this string input, RegExp pattern, string replacement)
        {
            return pattern.Replace(input, (_, _) => replacement);
        }
        public static string Replace(this string input, RegExp pattern, Func<string, string, string> replacer)
        {
            return pattern.Replace(input, replacer);
        }
        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        public static bool IsTruthy(string? s)
        {
            return !string.IsNullOrEmpty(s);
        }

        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        public static bool IsTruthy(object? s)
        {
            return s != null;
        }

        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        public static bool IsTruthy(bool? b)
        {
            return b.GetValueOrDefault();
        }

        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        public static bool IsTruthy(double s)
        {
            return !double.IsNaN(s) && s != 0;
        }
        public static string ReplaceAll(this string s, RegExp before, Func<string, string> replacer)
        {
            return before.Replace(s, (match, _) => replacer(match));
        }

        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        public static object ToTemplate<T>(this T value)
        {
            return value switch
            {
                bool b => b.ToTemplate(),
                double b => b.ToTemplate(),
                Enum e => e.ToTemplate(),
                _ => value
            };
        }

        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        public static object ToTemplate(this Enum value)
        {
            return ((IConvertible)value).ToInt32(CultureInfo.InvariantCulture);
        }

        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        public static object ToTemplate(this bool value)
        {
            return value ? "true" : "false";
        }

        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        public static object ToTemplate(this double value)
        {
            return value.ToInvariantString();
        }

        public static double UnknownToNumber(object? value)
        {
            return value switch
            {
                null => throw new InvalidCastException("Cannot cast null to number"),
                double d => d,
                IConvertible c => c.ToDouble(CultureInfo.InvariantCulture),
                _ => throw new InvalidCastException(
                    $"Cannot cast {value.GetType().FullName} to number")
            };
        }

        public static string TypeOf(object? actual)
        {
            switch (actual)
            {
                case string _:
                    return "string";
                case bool _:
                    return "boolean";
                case byte _:
                case short _:
                case int _:
                case long _:
                case sbyte _:
                case ushort _:
                case uint _:
                case ulong _:
                case float _:
                case double _:
                case Enum _:
                    return "number";
                case null:
                    return "undefined";
                case Delegate _:
                    return "function";
                default:
                    return "object";
            }
        }

        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        public static IList<string> SplitBy(this string value, RegExp pattern)
        {
            return pattern.Split(value);
        }

        public static Task<T> CreatePromise<T>(Action<Action<T>, Action<Error>> run)
        {
            var taskCompletionSource = new TaskCompletionSource<T>();
            try
            {
                run(v => taskCompletionSource.TrySetResult(v),
                    e => taskCompletionSource.TrySetException(e));
            }
            catch (Exception e)
            {
                taskCompletionSource.TrySetException(e);
            }

            return taskCompletionSource.Task;
        }

        public static int LastIndexOfOrdinal(this string haystack, string needle)
        {
            return haystack.LastIndexOf(needle, StringComparison.Ordinal);
        }

        public static bool StartsWithOrdinal(this string s, string prefix)
        {
            return s.StartsWith(prefix, StringComparison.Ordinal);
        }

        public static bool EndsWithOrdinal(this string s, string suffix)
        {
            return s.EndsWith(suffix, StringComparison.Ordinal);
        }
    }
}

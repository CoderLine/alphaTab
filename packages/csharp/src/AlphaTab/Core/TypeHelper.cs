using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Runtime.CompilerServices;
using System.Text;
using System.Threading.Tasks;

namespace AlphaTab.Core
{
    internal static class TypeHelper
    {
        public static IList<T> CreateList<T>(params T[] values)
        {
            return new List<T>(values);
        }

        public static T ParseEnum<T>(string s, Type _) where T : struct
        {
            return Enum.TryParse(s, true, out T value) ? value : default;
        }

        public static IList<T> Concat<T>(this IList<T> list, IList<T> newItems)
        {
            var copy = new List<T>(list);
            copy.AddRange(newItems);
            return copy;
        }

        public static void Add<T>(this IList<T> list, IEnumerable<T> newItems)
        {
            if (list is List<T> l)
            {
                l.AddRange(newItems);
            }
            else
            {
                foreach (var i in newItems)
                {
                    list.Add(i);
                }
            }
        }

        public static void Add<T>(this IList<T> list, params T[] newItems)
        {
            if (list is List<T> l)
            {
                l.AddRange(newItems);
            }
            else
            {
                foreach (var i in newItems)
                {
                    list.Add(i);
                }
            }
        }

        public static void Add<T>(this IList<T> list, IEnumerator<T> newItems)
        {
            foreach (var i in newItems)
            {
                list.Add(i);
            }
        }

        public static T Find<T>(this IList<T> list, Func<T, bool> predicate)
        {
            return list.FirstOrDefault(predicate);
        }

        public static double FindIndex<T>(this IList<T> list, Func<T, bool> predicate)
        {
            var index = 0;
            foreach (var item in list)
            {
                if (predicate(item)) 
                {
                    return index;
                }
                index++;
            }
            return -1;
        }

        public static bool Includes<T>(this IList<T> list, T item)
        {
            return list.Contains(item);
        }

        public static bool Includes(this System.Collections.IList list, object item)
        {
            return list.Contains(item);
        }

        public static bool Some<T>(this IList<T> list, Func<T, bool> predicate)
        {
            return list.Any(predicate);
        }

        public static bool Every<T>(this IList<T> list, Func<T, bool> predicate)
        {
            return list.All(predicate);
        }

        public static IList<T> Splice<T>(this IList<T> data, double start)
        {
            var deleteCount = data.Count - (int)start;
            var items = data.GetRange((int)start, deleteCount);
            data.RemoveRange((int)start, deleteCount);
            return new List<T>(items);
        }

        public static IList<T> Splice<T>(this IList<T> data, double start, double deleteCount)
        {
            var items = data.GetRange((int)start, (int)deleteCount);
            data.RemoveRange((int)start, (int)deleteCount);
            return new List<T>(items);
        }

        public static IList<T> Splice<T>(this IList<T> data, double start, double deleteCount,
            params T[] newItems)
        {
            var items = data.GetRange((int)start, (int)deleteCount);
            data.RemoveRange((int)start, (int)deleteCount);
            data.InsertRange((int)start, newItems);

            return new List<T>(items);
        }

        public static IList<T> Splice<T>(this IList<T> data, double start, double deleteCount,
            IEnumerable<T> newItems)
        {
            var items = data.GetRange((int)start, (int)deleteCount);
            data.RemoveRange((int)start, (int)deleteCount);
            data.InsertRange((int)start, newItems);

            return new List<T>(items);
        }

        public static IList<T> Slice<T>(this IList<T> data)
        {
            return new AlphaTab.Collections.List<T>(data);
        }

        public static void Reverse<T>(this IList<T> data)
        {
            if (data is List<T> l)
            {
                l.Reverse();
            }
            else if (data is T[] array)
            {
                System.Array.Reverse(array);
            }
            else
            {
                throw new NotSupportedException("Cannot reverse list of type " +
                                                data.GetType().FullName);
            }
        }

        public static IList<T> Slice<T>(this IList<T> data, double start)
        {
            return new List<T>(data.GetRange((int)start, data.Count - (int)start));
        }

        public static IList<T> Slice<T>(this IList<T> data, double start, double end)
        {
            return new List<T>(data.GetRange((int)start, (int)end - (int)start));
        }

        public static IEnumerable<T> Concat<T>(this IEnumerable<T> a, IEnumerable<T> b)
        {
            return Enumerable.Concat(a, b);
        }

        public static IList<T> GetRange<T>(this IList<T> data, int index, int count)
        {
            if (data is List<T> l)
            {
                return l.GetRange(index, count);
            }

            var newList = new List<T>();
            newList.InsertRange(0, data.Skip(index).Take(count));
            return newList;
        }

        public static void RemoveRange<T>(this IList<T> data, int index, int count)
        {
            if (data is List<T> l)
            {
                l.RemoveRange(index, count);
            }
            else
            {
                while (count > 0 && index >= data.Count)
                {
                    data.RemoveAt(index);
                    count--;
                }
            }
        }

        public static string Join<T>(this IList<T> data, string separator)
        {
            return string.Join(separator, data);
        }

        public static IList<T> Filter<T>(this IList<T> data, Func<T, bool> func)
        {
            return data.Where(func).ToList();
        }

        /// <summary>
        /// Filter with a type-guard predicate: every element the predicate accepts is a <typeparamref name="TResult"/>.
        /// </summary>
        public static IList<TResult> Filter<T, TResult>(this IList<T> data, Func<T, bool> func)
        {
            return data.Where(func).Cast<TResult>().ToList();
        }

        public static void Unshift<T>(this IList<T> data, T item)
        {
            data.Insert(0, item);
        }

        public static T? Shift<T>(this IList<T> data)
        {
            var i = data[0];
            data.RemoveAt(0);
            return i;
        }

        public static double? Shift(this IList<double> data)
        {
            var i = data[0];
            data.RemoveAt(0);
            return i;
        }

        public static T Pop<T>(this IList<T> data)
        {
            if (data.Count > 0)
            {
                var last = data.Last();
                data.RemoveAt(data.Count - 1);
                return last;
            }

#pragma warning disable 8653
            return default;
#pragma warning restore 8653
        }


        public static IList<T> Fill<T>(this IList<T> data, T i)
        {
            for (var j = 0; j < data.Count; j++)
            {
                data[j] = i;
            }

            return data;
        }

        public static void InsertRange<T>(this IList<T> data, int index, IEnumerable<T> newItems)
        {
            if (data is List<T> l)
            {
                l.InsertRange(index, newItems);
            }
            else
            {
                foreach (var item in newItems)
                {
                    data.Insert(index, item);
                    index++;
                }
            }
        }

        public static IList<T> Sort<T>(this IList<T> data, Func<T, T, double> func)
        {
            // Sign-only conversion: a direct (int) cast truncates and can
            // overflow when the JS-style comparator returns values outside
            // int range (e.g. packed sort keys at 2^40).
            int Compare(T a, T b)
            {
                var d = func(a, b);
                return d < 0 ? -1 : d > 0 ? 1 : 0;
            }

            // Array.prototype.sort is stable (ES2019), List.Sort and Array.Sort are not;
            // OrderBy keeps elements that compare equal in their original order.
            switch (data)
            {
                case List<T> l:
                {
                    var sorted = l.OrderBy(x => x, Comparer<T>.Create(Compare)).ToArray();
                    for (var i = 0; i < sorted.Length; i++)
                    {
                        l[i] = sorted[i];
                    }
                    break;
                }
                case T[] array:
                {
                    var sorted = array.OrderBy(x => x, Comparer<T>.Create(Compare)).ToArray();
                    System.Array.Copy(sorted, array, sorted.Length);
                    break;
                }
                default:
                    throw new NotSupportedException("Cannot sort list of type " +
                                                    data.GetType().FullName);
            }

            return data;
        }

        public static IList<T> Sort<T>(this IList<T> data)
        {
            switch (data)
            {
                case List<T> l:
                    l.Sort();
                    break;
                case T[] array:
                    System.Array.Sort(array);
                    break;
                default:
                    throw new NotSupportedException("Cannot sort list of type " +
                                                    data.GetType().FullName);
            }
            return data;
        }

        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        public static TResult Reduce<TInput, TResult>(this IEnumerable<TInput> source,
            Func<TResult, TInput, TResult> func, TResult seed)
        {
            return source.Aggregate(seed, func);
        }

        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        public static IList<TResult> Map<TInput, TResult>(this IEnumerable<TInput> source,
            Func<TInput, TResult> func)
        {
            return source.Select(func).ToList();
        }

        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        public static IList<TInput> Reversed<TInput>(this IList<TInput> source)
        {
            if (source is List<TInput> list)
            {
                list.Reverse();
                return list;
            }

            throw new ArgumentException("Unsupported type for in-place reversing");
        }

        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        public static string Join<TInput>(this IEnumerable<TInput> source, string separator)
        {
            return string.Join(separator, source);
        }

        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        public static string Substr(this string s, double start, double length)
        {
            return s.Substring((int)start, (int)length);
        }

        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        public static string PadStart(this string s, double length, string pad)
        {
            // NOTE: we only need single char padding for now
            return s.PadLeft((int)length, pad[0]);
        }

        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        public static string Substr(this string s, double start)
        {
            return s.Substring((int)start);
        }

        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        public static double CharCodeAt(this string s, double index)
        {
            return s[(int)index];
        }

        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        public static string CharAt(this string s, double index)
        {
            return s.Substring((int)index, 1);
        }

        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        public static string ToLowerCase(this string s)
        {
            return s.ToLowerInvariant();
        }

        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        public static string ToUpperCase(this string s)
        {
            return s.ToUpperInvariant();
        }

        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        public static int LocaleCompare(this string a, string b)
        {
            return string.Compare(a, b, StringComparison.Ordinal);
        }

        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        public static IList<string> Split(this string s, string separator)
        {
            return new List<string>(s.Split(new[] { separator }, StringSplitOptions.None));
        }

        public static string ToInvariantString(this double num, int radix)
        {
            if (radix == 16)
            {
                return ((int)num).ToString("x");
            }

            if (radix == 36 && num >= 0)
            {
                var value = (long)num;
                var text = "";
                do
                {
                    text = "0123456789abcdefghijklmnopqrstuvwxyz"[(int)(value % radix)] + text;
                    value /= radix;
                } while (value > 0);

                return text;
            }

            return num.ToString(CultureInfo.InvariantCulture);
        }

        public static string ToInvariantString(this double num)
        {
            return num.ToString(CultureInfo.InvariantCulture);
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

        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        public static RegExp CreateRegex(string pattern, string flags)
        {
            return new RegExp(pattern, flags);
        }

        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        public static string Replace(this string input, RegExp pattern, string replacement)
        {
            return pattern.Replace(input, replacement);
        }

        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        public static string Replace(this string input, RegExp pattern,
            Func<string, string, string> replacer)
        {
            return pattern.Replace(input, replacer);
        }

        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        public static string Replace(this string input, RegExp pattern,
            Func<string, string> replacer)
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

        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        public static IList<TResult> Map<TSource, TResult>(this IList<TSource> source,
            Func<TSource, TResult> func)
        {
            return source.Select(func).ToList();
        }

        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        public static IList<TResult> Map<TSource, TResult>(this IList<TSource> source,
            Func<TSource, double, TResult> func)
        {
            return source.Select((v, i) => func(v, i)).ToList();
        }

        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        public static IList<double> Map<TSource>(this IList<TSource> source,
            Func<TSource, int> func)
        {
            return source.Select(i => (double)func(i)).ToList();
        }

        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        public static IList<TResult> FlatMap<TSource, TResult>(this IList<TSource> source,
            Func<TSource, IEnumerable<TResult>> func)
        {
            return source.SelectMany(func).ToList();
        }

        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        public static string SubstringIndex(this string s, double startIndex)
        {
            return s.Substring((int)startIndex);
        }

        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        public static IList<TResult> Map<TKey, TValue, TResult>(
            this IEnumerable<AlphaTab.Collections.MapEntry<TKey, TValue>> source,
            Func<ArrayTuple<TKey, TValue>, TResult> func)
        {
            return source.Select(i => func(new ArrayTuple<TKey, TValue>(i.Key, i.Value))).ToList();
        }

        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        public static string SubstringIndex(this string s, double startIndex, double endIndex)
        {
            return s.Substring((int)startIndex, (int)(endIndex - startIndex));
        }

        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        public static string Join(this IList<string> s, string separator)
        {
            return string.Join(separator, s);
        }

        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        public static string ReplaceAll(this string s, string before, string after)
        {
            return s.Replace(before, after);
        }

        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        public static string ReplaceAll(this string s, RegExp before, string after)
        {
            return s.Replace(before, after);
        }

        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        public static string ReplaceAll(this string s, RegExp before, Func<string, string> replacer)
        {
            return s.Replace(before, replacer);
        }

        // Promise.prototype.then: the returned task settles with the callback's result (a returned
        // task is flattened), faults when the callback throws, and a rejection skips onFulfilled.
        public static async Task Then<T>(this Task<T> s, Action<T> onFulfilled)
        {
            onFulfilled(await s.ConfigureAwait(false));
        }

        public static async Task<TResult> Then<T, TResult>(this Task<T> s, Func<T, TResult> onFulfilled)
        {
            return onFulfilled(await s.ConfigureAwait(false));
        }

        public static async Task Then<T>(this Task<T> s, Func<T, Task> onFulfilled)
        {
            await onFulfilled(await s.ConfigureAwait(false)).ConfigureAwait(false);
        }

        public static async Task<TResult> Then<T, TResult>(this Task<T> s, Func<T, Task<TResult>> onFulfilled)
        {
            return await onFulfilled(await s.ConfigureAwait(false)).ConfigureAwait(false);
        }

        public static async Task Then(this Task s, Action onFulfilled)
        {
            await s.ConfigureAwait(false);
            onFulfilled();
        }

        public static async Task<TResult> Then<TResult>(this Task s, Func<TResult> onFulfilled)
        {
            await s.ConfigureAwait(false);
            return onFulfilled();
        }

        public static async Task Then(this Task s, Func<Task> onFulfilled)
        {
            await s.ConfigureAwait(false);
            await onFulfilled().ConfigureAwait(false);
        }

        public static async Task<TResult> Then<TResult>(this Task s, Func<Task<TResult>> onFulfilled)
        {
            await s.ConfigureAwait(false);
            return await onFulfilled().ConfigureAwait(false);
        }

        // onRejected handles only the rejection of `s`, not an exception thrown by onFulfilled.
        public static async Task Then<T>(this Task<T> s, Action<T> onFulfilled, Action<Error> onRejected)
        {
            T value;
            try
            {
                value = await s.ConfigureAwait(false);
            }
            catch (Exception e)
            {
                onRejected(e);
                return;
            }

            onFulfilled(value);
        }

        public static async Task Then(this Task s, Action onFulfilled, Action<Error> onRejected)
        {
            try
            {
                await s.ConfigureAwait(false);
            }
            catch (Exception e)
            {
                onRejected(e);
                return;
            }

            onFulfilled();
        }

        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        public static Task<T> Catch<T>(this Task<T> s, Action<Error> after)
        {
            s.ContinueWith(x =>
            {
                if (x.Exception?.InnerExceptions.Count == 1)
                {
                    after(x.Exception.InnerExceptions[0]);
                }
                else
                {
                    after(new Error(x.Exception.Message, x.Exception));
                }
            }, TaskContinuationOptions.OnlyOnFaulted);
            return s;
        }

        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        public static Task<T> Catch<T>(this Task<T> s, Action<object> after)
        {
            s.Catch((Error e) => after(e));
            return s;
        }

        public static Task Catch(this Task s, Action<Error> after)
        {
            s.ContinueWith(x =>
            {
                if (x.Exception?.InnerExceptions.Count == 1)
                {
                    after(x.Exception.InnerExceptions[0]);
                }
                else
                {
                    after(new Error(x.Exception!.Message, x.Exception));
                }
            }, TaskContinuationOptions.OnlyOnFaulted);
            return s;
        }

        public static Task Catch(this Task s, Action<object> after)
        {
            s.Catch((Error e) => after(e));
            return s;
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
        public static IEnumerable<T> SetInitializer<T>(params T[] items)
        {
            return items;
        }

        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        public static string Stack(this Error e)
        {
            return e.StackTrace;
        }

        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        public static Error? Cause(this Error e)
        {
            return e.InnerException;
        }

        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        public static IList<T> MapInitializer<T>(params T[] items)
        {
            return items;
        }

        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        public static string ToFixed(this double value, int decimals)
        {
            return value.ToString("F" + decimals, CultureInfo.InvariantCulture);
        }

        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        public static string[] Split(this string value, RegExp pattern)
        {
            return pattern.Split(value);
        }

        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        public static string Repeat(this string value, double count)
        {
            var icount = (int)count;
            if (icount == 0)
            {
                return "";
            }

            var builder = new StringBuilder(value.Length * icount);
            for (var i = 0; i < icount; i++)
            {
                builder.Append(value);
            }

            return builder.ToString();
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

        public static Task CreatePromise(Action<Action, Action<object>> run)
        {
            var taskCompletionSource = new TaskCompletionSource<object?>();

            void Resolve()
            {
                taskCompletionSource.TrySetResult(null);
            }

            void Reject(object o)
            {
                switch (o)
                {
                    case Exception e:
                        taskCompletionSource.TrySetException(e);
                        break;
                    case string s:
                        taskCompletionSource.TrySetException(new PromiseRejectedError(s));
                        break;
                    default:
                        taskCompletionSource.TrySetException(
                            new PromiseRejectedError("Promise was rejected", o));
                        break;
                }
            }

            try
            {
                run(Resolve, Reject);
            }
            catch (Exception e)
            {
                taskCompletionSource.TrySetException(e);
            }

            return taskCompletionSource.Task;
        }


        public static IEnumerator<T> GetEnumerator<T>(this IEnumerator<T> enumerator)
        {
            return enumerator;
        }


        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        private static uint GetScalarFromUtf16SurrogatePair(char highSurrogateCodePoint,
            char lowSurrogateCodePoint)
        {
            return (((uint)highSurrogateCodePoint << 10) + lowSurrogateCodePoint -
                    ((0xD800U << 10) + 0xDC00U - (1 << 16)));
        }

        public static double? CodePointAt(this string s, double position)
        {
            if (position < 0 || position >= s.Length)
            {
                return null;
            }

            var i = (int)position;
            if (char.IsHighSurrogate(s, i) && i + 1 < s.Length &&
                char.IsLowSurrogate(s, i + 1))
            {
                return GetScalarFromUtf16SurrogatePair(
                    s[i], s[i + 1]
                );
            }

            return s[i];
        }

        public static int IndexOfOrdinal(this string haystack, string needle, double startPosition = 0)
        {
            return haystack.IndexOf(needle, (int)startPosition, StringComparison.Ordinal);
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

public class PromiseRejectedError : Error
{
    public object? RejectData { get; }

    public PromiseRejectedError()
    {
    }

    public PromiseRejectedError(string message) : base(message)
    {
    }

    public PromiseRejectedError(string message, object rejectData) : base(message)
    {
        RejectData = rejectData;
    }
}

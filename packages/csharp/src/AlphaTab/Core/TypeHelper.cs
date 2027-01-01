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

        public static IEnumerable<ArrayTuple<TKey, TValue>> Entries<TKey, TValue>(
            this AlphaTab.Collections.IValueTypeMap<TKey, TValue> map) where TValue : struct
        {
            foreach (var (key, value) in map)
            {
                yield return new ArrayTuple<TKey, TValue>(key, value);
            }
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
        public static IList<string> SplitBy(this string s, string separator)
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
        public static string SubstringIndex(this string s, double startIndex)
        {
            return s.Substring((int)startIndex);
        }

        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        public static string SubstringIndex(this string s, double startIndex, double endIndex)
        {
            return s.Substring((int)startIndex, (int)(endIndex - startIndex));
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
        public static string ToFixed(this double value, int decimals)
        {
            return value.ToString("F" + decimals, CultureInfo.InvariantCulture);
        }

        [MethodImpl(MethodImplOptions.AggressiveInlining)]
        public static IList<string> SplitBy(this string value, RegExp pattern)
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

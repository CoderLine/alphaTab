using System.Collections.Generic;
using System.Runtime.CompilerServices;
using System.Threading.Tasks;

namespace AlphaTab.Core.EcmaScript;

internal static class Promise
{
    [MethodImpl(MethodImplOptions.AggressiveInlining)]
    public static async Task Race(IList<Task> tasks)
    {
        var completed = await Task.WhenAny(tasks);
        await completed;
    }

    public static Task<T> Reject<T>(Error error)
    {
        var source = new TaskCompletionSource<T>();
        source.SetException(error);
        return source.Task;
    }

    public static Task Reject(Error error)
    {
        return Reject<object?>(error);
    }

    public static Task<T> Resolve<T>(T value)
    {
        return Task.FromResult(value);
    }

    public static Task Resolve()
    {
        return Task.CompletedTask;
    }

    public static PromiseWithResolvers<T> WithResolvers<T>()
    {
        return new PromiseWithResolvers<T>();
    }


    public static PromiseWithResolvers<object> WithResolvers()
    {
        return new PromiseWithResolvers<object>();
    }
}

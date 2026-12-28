using System;

namespace AlphaTab.AlphaSynth.Player;

/// <summary>Platform half of the transpiled <c>ThreadLock</c>.</summary>
internal partial class ThreadLock
{
    public static T Run<T>(object? owner, Func<T> action)
    {
        lock (owner!)
        {
            return action();
        }
    }
}

using System;
using Microsoft.Maui.Dispatching;

namespace AlphaTab.Maui;

/// <summary>The test thread acts as the UI thread: dispatched actions run at once.</summary>
internal sealed class ImmediateDispatcherProvider : IDispatcherProvider
{
    private readonly IDispatcher _dispatcher = new ImmediateDispatcher();

    public IDispatcher GetForCurrentThread()
    {
        return _dispatcher;
    }

    private sealed class ImmediateDispatcher : IDispatcher
    {
        public bool IsDispatchRequired => false;

        public bool Dispatch(Action action)
        {
            action();
            return true;
        }

        public bool DispatchDelayed(TimeSpan delay, Action action)
        {
            throw new NotSupportedException();
        }

        public IDispatcherTimer CreateTimer()
        {
            throw new NotSupportedException();
        }
    }
}

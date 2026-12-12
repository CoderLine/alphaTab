using System;
using System.Collections.Generic;

namespace AlphaTab.Platform.Shim;

partial class SurfaceMouseEmitter
{
    private readonly Dictionary<Action, Action<IMouseEventArgs>> _wrappers = new();

    [Obsolete("Use event registration overload with parameter.", false)]
    public Action On(Action value)
    {
        var wrapper = new Action<IMouseEventArgs>(_ => value());
        _wrappers[value] = wrapper;
        On(wrapper);
        return () => Off(value);
    }

    [Obsolete("Use event unregistration with parameter.", false)]
    public void Off(Action value)
    {
        if (_wrappers.TryGetValue(value, out var wrapper))
        {
            Off(wrapper);
            _wrappers.Remove(value);
        }
    }
}

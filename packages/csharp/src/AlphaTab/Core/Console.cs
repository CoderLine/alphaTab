using System.Diagnostics;

namespace AlphaTab.Core;

internal class Console
{
    public virtual void Debug(string format, object?[]? details)
    {
        var message = details != null && details.Length > 0 ? string.Format(format, details) : format;
        Trace.WriteLine(message, "AlphaTab Debug");
    }

    public virtual void Warn(string format, object?[]? details)
    {
        var message = details != null && details.Length > 0 ? string.Format(format, details) : format;
        Trace.WriteLine(message, "AlphaTab Warn");
    }

    public virtual void Info(string format, object?[]? details)
    {
        var message = details != null && details.Length > 0 ? string.Format(format, details) : format;
        Trace.WriteLine(message, "AlphaTab Info");
    }

    public virtual void Log(object? value, params object?[]? details)
    {
        var message = System.Convert.ToString(value, System.Globalization.CultureInfo.InvariantCulture) ?? "";
        if (details != null && details.Length > 0)
        {
            message += " " + string.Join(" ", details);
        }
        Trace.WriteLine(message, "AlphaTab Log");
    }

    public virtual void Error(string format, object?[]? details)
    {
        var message = details != null && details.Length > 0 ? string.Format(format, details) : format;
        Trace.WriteLine(message, "AlphaTab Error");
    }
}

using System.Threading.Tasks;

namespace AlphaTab.Core.EcmaScript;

internal static class Promise
{
    public static Task<T> Reject<T>(Error error)
    {
        return Task.FromException<T>(error);
    }
}

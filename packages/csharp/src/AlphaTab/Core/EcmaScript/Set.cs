using System.Collections;
using System.Collections.Generic;
using System.Linq;
using AlphaTab.Collections;

namespace AlphaTab.Core.EcmaScript;

public abstract class Set
{
}

public partial class Set<T> : Set, ICollection
{
    int ICollection.Count => (int)Size;
    bool ICollection.IsSynchronized => false;
    object ICollection.SyncRoot => this;

    void ICollection.CopyTo(System.Array array, int index)
    {
        this.ToArray().CopyTo(array, index);
    }
}

/// <summary>
/// An item as the key of a dictionary, which has no key <c>null</c>.
/// </summary>
internal readonly struct SetKey<T> : System.IEquatable<SetKey<T>>
{
    private readonly T _item;

    private SetKey(T item) => _item = Map<T, bool>.Normalize(item);

    public bool Equals(SetKey<T> other) => Items.IsSame(_item, other._item);
    public override int GetHashCode() => KeyComparer<T>.HashOf(_item);

    public static implicit operator SetKey<T>(T item) => new(item);
    public static implicit operator T(SetKey<T> key) => key._item;
}

internal sealed class SetItems<T> : Map<SetKey<T>, bool>
{
    public new SetCursor<T> Cursor() => new(this);
    public new IEnumerable<T> KeyItems() => base.KeyItems().Select(key => (T)key);
}

internal sealed class SetCursor<T> : MapCursor<SetKey<T>, bool>
{
    public SetCursor(SetItems<T> items) : base(items)
    {
    }
}

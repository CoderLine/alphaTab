using System.Collections;
using System.Linq;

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

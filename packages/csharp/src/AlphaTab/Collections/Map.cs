using System.Collections.Generic;
using System.Linq;
using System.Runtime.CompilerServices;

namespace AlphaTab.Collections;

public interface IMap
{
    double Size { get; }
    void Clear();
}
public interface IMap<TKey, TValue> : IMap, IEnumerable<MapEntry<TKey, TValue>>
{
    IEnumerable<TKey> Keys();
    IEnumerable<TValue> Values();
    IEnumerable<ArrayTuple<TKey, TValue>> Entries();

    bool Has(TKey key);
    TValue? Get(TKey key);
    void Set(TKey key, TValue value);
    void Delete(TKey key);
}

public partial class Map<K, V> : Dictionary<K, V>, IMap<K, V>, IDictionary<K, V>
{
    private bool _hasGaps;

    public Map() : base(KeyComparer<K>.Instance)
    {
    }

    public Map(IEnumerable<MapEntry<K, V>> entries) : this()
    {
        foreach (var entry in entries)
        {
            Set(entry.Key, entry.Value);
        }
    }

    public Map(params ArrayTuple<K, V>[] entries) : this((IEnumerable<ArrayTuple<K, V>>)entries)
    {
    }

    public Map(IEnumerable<KeyValuePair<K, V>> entries) : this(entries.Select(e => new MapEntry<K, V>(e)))
    {
    }

    public bool Has(K key)
    {
        return ContainsKey(key);
    }

    public V? Get(K key)
    {
        TryGetValue(key, out var value);
        return value;
    }

    IEnumerable<K> IMap<K, V>.Keys() => KeyItems();
    IEnumerable<V> IMap<K, V>.Values() => ValueItems();
    IEnumerable<ArrayTuple<K, V>> IMap<K, V>.Entries() => TupleItems();
    IEnumerator<MapEntry<K, V>> IEnumerable<MapEntry<K, V>>.GetEnumerator() => EntryItems();

    // The members of Dictionary that change the map, by the rules of the map.

    public new void Clear()
    {
        RemoveEntries();
    }

    public new V this[K key]
    {
        get => base[key];
        set => Set(key, value);
    }

    public new void Add(K key, V value)
    {
        if (!TryAdd(key, value))
        {
            throw new System.ArgumentException($"An item with the same key has already been added. Key: {key}");
        }
    }

#if NETSTANDARD2_0
    internal bool TryAdd(K key, V value)
#else
    public new bool TryAdd(K key, V value)
#endif
    {
        if (Has(key))
        {
            return false;
        }

        Set(key, value);
        return true;
    }

    public new bool Remove(K key)
    {
        var isRemoved = Has(key);
        Delete(key);
        return isRemoved;
    }

#if !NETSTANDARD2_0
    public new bool Remove(K key, out V value)
    {
        value = Get(key)!;
        return Remove(key);
    }
#endif

    // The storage of the shared Map: the entries of the dictionary in the order their keys were added. A dictionary has
    // no key null, so that key stays an error, unlike in JavaScript.

    /// <summary>
    /// A new key goes to the end. <see cref="Dictionary{TKey,TValue}"/> would give it the place of a removed one, so
    /// the first new key after a removal copies all entries.
    /// </summary>
    internal void Put(K key, V value)
    {
        if (_hasGaps && !ContainsKey(key))
        {
            CloseGaps();
        }

        base[Normalize(key)] = value;
    }

    internal bool RemoveKey(K key)
    {
        _hasGaps = true;
        return base.Remove(key);
    }

    private void RemoveAll()
    {
        base.Clear();
        _hasGaps = false;
    }

    /// <summary>
    /// <c>-0</c> is stored as 0.
    /// </summary>
    [MethodImpl(MethodImplOptions.AggressiveInlining)]
    internal static K Normalize(K key)
    {
        return typeof(K) == typeof(double) ? (K)(object)((double)(object)key! + 0.0) : key;
    }

    private void CloseGaps()
    {
        var entries = new KeyValuePair<K, V>[Count];
        ((ICollection<KeyValuePair<K, V>>)this).CopyTo(entries, 0);
        RemoveAll();
        foreach (var entry in entries)
        {
            base.Add(entry.Key, entry.Value);
        }
    }
}

/// <summary>
/// Keys that are objects are equal if they are the same object, whatever their <c>Equals</c> says.
/// </summary>
internal sealed class KeyComparer<K> : IEqualityComparer<K>
{
    /// <summary>
    /// <c>null</c> for texts and value types: their own equality is the right one, and the dictionary is faster with it.
    /// </summary>
    public static readonly IEqualityComparer<K>? Instance =
        typeof(K).IsValueType || typeof(K) == typeof(string) ? null : new KeyComparer<K>();

    public bool Equals(K? a, K? b)
    {
        return Items.IsSame(a, b);
    }

    public int GetHashCode(K key)
    {
        return HashOf(key);
    }

    public static int HashOf(K key)
    {
        return key is string or System.ValueType or System.Delegate
            ? key.GetHashCode()
            : RuntimeHelpers.GetHashCode(key);
    }
}

/// <summary>
/// A position in the entries of a <see cref="Map{K,V}"/>, before the first one at the start.
/// </summary>
internal struct MapEntries<K, V>
{
#if NETSTANDARD2_0
    // on .NET Framework an iterator ends with an error when a value is overwritten
    private readonly Dictionary<K, V> _storage;
    private readonly K[] _keys;
    private int _index;

    public MapEntries(Dictionary<K, V> storage)
    {
        _storage = storage;
        _keys = new K[storage.Count];
        storage.Keys.CopyTo(_keys, 0);
        _index = -1;
    }

    public K Key => _keys[_index];
    public V Value => _storage[Key];

    public bool MoveNext()
    {
        _index++;
        return _index < _keys.Length;
    }
#else
    private Dictionary<K, V>.Enumerator _entries;

    public MapEntries(Dictionary<K, V> storage)
    {
        _entries = storage.GetEnumerator();
    }

    public K Key => _entries.Current.Key;
    public V Value => _entries.Current.Value;

    public bool MoveNext()
    {
        return _entries.MoveNext();
    }
#endif
}

using System;
using System.Collections;
using System.Collections.Generic;
using System.Linq;
using System.Runtime.CompilerServices;

namespace AlphaTab.Collections;

public interface IMap
{
    double Size { get; }
    void Clear();
    internal IEnumerable<ArrayTuple<object?, object?>> ObjectEntries();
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

/// <summary>
/// The members of a .NET dictionary, for apps.
/// </summary>
public partial class Map<K, V> : IMap<K, V>, IDictionary<K, V>, IReadOnlyDictionary<K, V>
{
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

    public V this[K key]
    {
        get => TryGetValue(key, out var value) ? value : throw new KeyNotFoundException($"The key '{key}' does not exist.");
        set => Set(key, value);
    }

    /// <summary>
    /// A copy of the keys.
    /// </summary>
    public ICollection<K> Keys => KeyItems().ToArray();

    /// <summary>
    /// A copy of the values.
    /// </summary>
    public ICollection<V> Values => ValueItems().ToArray();

    public bool ContainsKey(K key) => Has(key);
    public bool ContainsValue(V value) => ValueItems().Contains(value);

    public bool TryGetValue(K key, out V value)
    {
        var index = _find(MapKeys.Normalize(key));
        value = index < 0 ? default! : ValueAt(index);
        return index >= 0;
    }

    public void Add(K key, V value)
    {
        if (!TryAdd(key, value))
        {
            throw new ArgumentException($"The key '{key}' already exists.");
        }
    }

    public bool TryAdd(K key, V value)
    {
        var isNew = !Has(key);
        if (isNew)
        {
            Set(key, value);
        }

        return isNew;
    }

    public bool Remove(K key)
    {
        var count = Count;
        Delete(key);
        return Count != count;
    }

    public bool Remove(K key, out V value) => TryGetValue(key, out value) && Remove(key);

    public IEnumerator<KeyValuePair<K, V>> GetEnumerator()
    {
        var cursor = Cursor();
        while (cursor.MoveNext())
        {
            yield return new KeyValuePair<K, V>(cursor.Key, cursor.Value);
        }
    }

    IEnumerator IEnumerable.GetEnumerator() => GetEnumerator();
    IEnumerator<MapEntry<K, V>> IEnumerable<MapEntry<K, V>>.GetEnumerator() => EntryItems();
    IEnumerable<K> IMap<K, V>.Keys() => KeyItems();
    IEnumerable<V> IMap<K, V>.Values() => ValueItems();
    IEnumerable<ArrayTuple<object?, object?>> IMap.ObjectEntries() =>
        this.Select((KeyValuePair<K, V> e) => new ArrayTuple<object?, object?>(e.Key, e.Value));
    IEnumerable<K> IReadOnlyDictionary<K, V>.Keys => KeyItems();
    IEnumerable<V> IReadOnlyDictionary<K, V>.Values => ValueItems();

    bool ICollection<KeyValuePair<K, V>>.IsReadOnly => false;
    void ICollection<KeyValuePair<K, V>>.Add(KeyValuePair<K, V> item) => Add(item.Key, item.Value);
    bool ICollection<KeyValuePair<K, V>>.Remove(KeyValuePair<K, V> item) => Enumerable.Contains(this, item) && Remove(item.Key);
    bool ICollection<KeyValuePair<K, V>>.Contains(KeyValuePair<K, V> item) =>
        TryGetValue(item.Key, out var value) && EqualityComparer<V>.Default.Equals(value, item.Value);

    void ICollection<KeyValuePair<K, V>>.CopyTo(KeyValuePair<K, V>[] array, int arrayIndex)
    {
        foreach (var entry in this)
        {
            array[arrayIndex++] = entry;
        }
    }
}

internal partial class MapKeys
{
    [MethodImpl(MethodImplOptions.AggressiveInlining)]
    public static K Normalize<K>(K key)
    {
        return typeof(K) == typeof(double) ? (K)(object)((double)(object)key! + 0.0) : key;
    }

    /// <summary>
    /// The <c>GetHashCode</c> of an object of an app can change with its content, which must not hide the key.
    /// </summary>
    [MethodImpl(MethodImplOptions.AggressiveInlining)]
    public static int Hash<K>(K key)
    {
        return 0x7fffffff & (typeof(K).IsValueType || key is string or ValueType or Delegate
            ? key!.GetHashCode()
            : RuntimeHelpers.GetHashCode(key));
    }
}

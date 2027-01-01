using System.Collections.Generic;

namespace AlphaTab.Collections;

public interface IValueTypeMap<TKey, TValue> : IEnumerable<MapEntry<TKey, TValue>>
    where TValue : struct
{
    double Size { get; }
    IEnumerable<TKey> Keys();
    IEnumerable<TValue> Values();
    bool Has(TKey key);
    TValue? Get(TKey key);
    void Set(TKey key, TValue value);
    void Delete(TKey key);
    void Clear();
}

public class ValueTypeMap<TKey, TValue> : Map<TKey, TValue>, IValueTypeMap<TKey, TValue>
    where TValue : struct
{
    public ValueTypeMap()
    {
    }

    public ValueTypeMap(IEnumerable<MapEntry<TKey, TValue>> entries) : base(entries)
    {
    }

    public ValueTypeMap(IEnumerable<ArrayTuple<TKey, TValue>> entries) : base(entries)
    {
    }

    public ValueTypeMap(IEnumerable<KeyValuePair<TKey, TValue>> entries) : base(entries)
    {
    }

    public new TValue? Get(TKey key)
    {
        return TryGetValue(key, out var value) ? value : null;
    }

    IEnumerable<TKey> IValueTypeMap<TKey, TValue>.Keys() => KeyItems();
    IEnumerable<TValue> IValueTypeMap<TKey, TValue>.Values() => ValueItems();
}

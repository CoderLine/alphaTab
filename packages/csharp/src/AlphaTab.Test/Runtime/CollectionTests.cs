using System;
using System.Collections.Generic;
using System.Collections.ObjectModel;
using System.Linq;
using AlphaTab.Collections;
using Microsoft.VisualStudio.TestTools.UnitTesting;

namespace AlphaTab.Runtime;

/// <summary>
/// What apps do with the lists and maps of the API. The rules of JavaScript are tested by the tests of the shared runtime.
/// </summary>
[Microsoft.VisualStudio.TestTools.UnitTesting.TestClass]
public class CollectionTests
{
    [Microsoft.VisualStudio.TestTools.UnitTesting.TestMethod]
    public void ListsOfAppsWorkLikeOurOwn()
    {
        foreach (IList<double> list in new IList<double>[]
                 {
                     new System.Collections.Generic.List<double> { 3, 1, 2 }, new Collection<double> { 3, 1, 2 }
                 })
        {
            Assert.AreEqual("1,2", list.Splice(1).Join());
            list.Push(5, 4);
            list.SetAt(3, 9);
            Assert.AreEqual("3,4,5,9", list.Sort((a, b) => a - b).Join());
            Assert.AreEqual(9.0, list.Pop());
            Assert.AreEqual(3.0, list.Shift());
            list.Clear();
            Assert.IsNull(list.Pop());
        }

        var array = new[] { 3.0, 1, 2 };
        array.Sort((a, b) => a - b).Reverse();
        Assert.AreEqual("3,2,1", array.Join());
    }

    [Microsoft.VisualStudio.TestTools.UnitTesting.TestMethod]
    public void MapsKeepTheOrderWithTheMembersOfDictionary()
    {
        var map = new Map<string, string> { ["a"] = "1", ["b"] = "2" };
        Assert.IsTrue(map.Remove("a"));
        Assert.IsFalse(map.Remove("a"));
        map["a"] = "3";
        map.Add("c", "4");
        Assert.AreEqual("b,a,c", string.Join(",", map.Keys));
        Assert.AreEqual("b,a,c", string.Join(",", ((IMap<string, string>)map).Keys()));
        Assert.ThrowsExactly<ArgumentException>(() => map.Add("c", "5"));

        IDictionary<string, string> dictionary = map;
        dictionary.Remove("b");
        dictionary["b"] = "6";
        Assert.AreEqual("a=3,c=4,b=6", string.Join(",", ((IMap<string, string>)map).Select(e => $"{e.Key}={e.Value}")));
        map.Clear();
        Assert.AreEqual(0.0, map.Size);
        Assert.IsNull(map.Get("a"));
    }

    [Microsoft.VisualStudio.TestTools.UnitTesting.TestMethod]
    public void ValueTypeMapsHaveNoValueForAMissingKey()
    {
        IValueTypeMap<double, bool> map = new ValueTypeMap<double, bool>(new Dictionary<double, bool> { [1] = false });
        Assert.AreEqual(false, map.Get(1));
        Assert.IsNull(map.Get(2));
        foreach (var key in map.Keys())
        {
            map.Set(key, true);
        }

        Assert.AreEqual(true, map.Get(1));
        Assert.AreEqual(1.0, map.Size);
    }

    private sealed record Key(int Id);

    [Microsoft.VisualStudio.TestTools.UnitTesting.TestMethod]
    public void ObjectsAreComparedByIdentity()
    {
        var key = new Key(1);
        var equal = new Key(1);
        IList<Key> list = new System.Collections.Generic.List<Key> { key };
        Assert.IsTrue(list.Includes(key));
        Assert.IsFalse(list.Includes(equal));
        Assert.AreEqual(-1.0, list.IndexOfItem(equal));

        foreach (var map in new[]
                 {
                     new Map<Key, double> { [key] = 1 },
                     new Map<Key, double>(new ArrayTuple<Key, double>(key, 1)),
                     new Map<Key, double>(new[] { new MapEntry<Key, double>(key, 1) }),
                     new Map<Key, double>(new Dictionary<Key, double> { [key] = 1 }),
                     new ValueTypeMap<Key, double> { [key] = 1 }
                 })
        {
            Assert.IsFalse(map.Has(equal));
            map.Set(equal, 2);
            Assert.AreEqual(2.0, map.Size);
            map.Delete(key);
            map.Set(key, 3);
            Assert.AreEqual(2.0, map.Get(equal));
            Assert.AreEqual(3.0, map.Get(key));
        }

        var set = new Set<Key>(new[] { key, equal, key });
        Assert.AreEqual(2.0, set.Size);
        Assert.IsFalse(set.Has(new Key(1)));
    }

    [Microsoft.VisualStudio.TestTools.UnitTesting.TestMethod]
    public void SetsAcceptNull()
    {
        var texts = new Set<string?>(new[] { "a", null, "b", null });
        Assert.AreEqual(3.0, texts.Size);
        Assert.IsTrue(texts.Has(null));
        Assert.AreEqual("a,-,b", string.Join(",", texts.Select(t => t ?? "-")));
        Assert.AreEqual(3, ((System.Collections.ICollection)texts).Count);
        texts.Delete(null);
        Assert.IsFalse(texts.Has(null));
        texts.Add(null);
        texts.Delete("a");
        Assert.AreEqual("b,-", string.Join(",", texts.Select(t => t ?? "-")));

        var numbers = new Set<double?>(new double?[] { null, 1, null });
        Assert.AreEqual(2.0, numbers.Size);
        Assert.IsTrue(numbers.Has(null));

        var key = new Key(1);
        var keys = new Set<Key?>();
        keys.Add(key);
        keys.Add(null);
        keys.Delete(new Key(1));
        keys.Add(new Key(1));
        keys.Delete(key);
        Assert.AreEqual("-,1", string.Join(",", keys.Select(k => k == null ? "-" : $"{k.Id}")));
    }

    [Microsoft.VisualStudio.TestTools.UnitTesting.TestMethod]
    public void TextsAndNumbersAreComparedByValueAlsoAsObjects()
    {
        var map = new Map<object, string> { ["ab"] = "text", [1.5] = "number", [DayOfWeek.Friday] = "enum" };
        Assert.AreEqual("text", map.Get(string.Concat("a", "b".ToLowerInvariant())));
        Assert.AreEqual("number", map.Get(3.0 / 2));
        Assert.AreEqual("enum", map.Get(DayOfWeek.Friday));
    }
}

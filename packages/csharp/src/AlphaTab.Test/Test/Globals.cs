using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Reflection;
using Microsoft.VisualStudio.TestTools.UnitTesting;

namespace AlphaTab.Test;
#pragma warning disable CS8981 // The type name only contains lower-cased ascii characters. Such names may become reserved for the language.
// ReSharper disable once InconsistentNaming
internal static class assert
#pragma warning restore CS8981 // The type name only contains lower-cased ascii characters. Such names may become reserved for the language.
{
    public static void Fail(string message)
    {
        Assert.Fail(message);
    }
}

internal static class TestGlobals
{
    public static Expector<T> Expect<T>(T actual)
    {
        return new Expector<T>(actual);
    }

    public static Expector<T> Expect<T>(T actual, string message)
    {
        return new Expector<T>(actual, message);
    }

    public static Expector<Action> Expect(Action actual)
    {
        return new Expector<Action>(actual);
    }

    public static Expector<Action> Expect(Action actual, string message)
    {
        return new Expector<Action>(actual, message);
    }

    public static void Fail(object? message)
    {
        Assert.Fail(Convert.ToString(message) ?? string.Empty);
    }

    private static readonly Dictionary<string, int> SnapshotAssertionCounters = new();
    public static string UseSnapshotValue(string baseName, string hint)
    {
        if (!string.IsNullOrEmpty(hint))
        {
            baseName += $" > {hint}";
        }

        var value = SnapshotAssertionCounters.GetValueOrDefault(baseName) + 1;
        SnapshotAssertionCounters[baseName] = value;
        return $"{baseName} {value}";
    }
}

/// <summary>
/// JS value semantics for expectations: every numeric type and enum is a number (double), and
/// `toEqual` compares sequences and object properties recursively.
/// </summary>
internal static class ExpectValues
{
    public static bool TryNumber(object? value, out double number)
    {
        switch (value)
        {
            case double d:
                number = d;
                return true;
            case Enum e:
                number = Convert.ToDouble(e, System.Globalization.CultureInfo.InvariantCulture);
                return true;
            case byte or sbyte or short or ushort or int or uint or long or ulong or float or decimal:
                number = Convert.ToDouble(value, System.Globalization.CultureInfo.InvariantCulture);
                return true;
            default:
                number = 0;
                return false;
        }
    }

    public static object? Normalize(object? value)
    {
        return TryNumber(value, out var d) ? d : value;
    }

    /// <summary>The number in <paramref name="value"/>; anything else fails the test.</summary>
    public static double Number(object? value)
    {
        if (!TryNumber(value, out var d))
        {
            Assert.Fail($"Expected a number, got {value ?? "null"}");
        }

        return d;
    }

    public static bool IsTruthy(object? value)
    {
        return Normalize(value) switch
        {
            null => false,
            bool b => b,
            string s => s.Length > 0,
            double d => d != 0 && !double.IsNaN(d),
            _ => true
        };
    }

    /// <summary>Fails if the values differ; unlike in .NET, 0 and -0 do.</summary>
    public static void AssertSame(object? expected, object? actual, string? message)
    {
        expected = Normalize(expected);
        actual = Normalize(actual);
        Assert.AreEqual(expected, actual, message);
        if (expected is double e and 0 && actual is double a)
        {
            Assert.AreEqual(double.IsNegative(e), double.IsNegative(a), message ?? "0 and -0 differ");
        }
    }

    public static void AssertDeepEqual(object? expected, object? actual, string? message, string path)
    {
        expected = Normalize(expected);
        actual = Normalize(actual);
        if (expected is null && actual is null)
        {
            return;
        }

        if (expected is null || actual is null)
        {
            Assert.Fail(message ?? $"{path}: expected {expected ?? "null"}, got {actual ?? "null"}");
            return;
        }

        if (expected is string || actual is string || expected is double || actual is double)
        {
            AssertSame(expected, actual, message ?? path);
            return;
        }

        if (expected is IEnumerable expectedSeq && actual is IEnumerable actualSeq)
        {
            var e = expectedSeq.GetEnumerator();
            var a = actualSeq.GetEnumerator();
            var i = 0;
            while (true)
            {
                var eNext = e.MoveNext();
                var aNext = a.MoveNext();
                if (!eNext && !aNext)
                {
                    return;
                }

                if (eNext != aNext)
                {
                    Assert.Fail(message ?? $"{path}: sequence length mismatch at index {i}");
                    return;
                }

                AssertDeepEqual(e.Current, a.Current, message, $"{path}[{i}]");
                i++;
            }
        }

        var expectedType = expected.GetType();
        var actualType = actual.GetType();
        if (expectedType == actualType)
        {
            Assert.AreEqual(expected, actual, message ?? path);
            return;
        }

        // Structural comparison: walk expected's properties (e.g. an anonymous object from a
        // TS object-literal `expect(x).toEqual({...})`) and match against the actual instance's
        // properties case-insensitively (TS source uses camelCase, C# properties are PascalCase).
        var expectedProps = expectedType.GetProperties(BindingFlags.Public | BindingFlags.Instance);
        if (expectedProps.Length == 0)
        {
            Assert.AreEqual(expected, actual, message ?? path);
            return;
        }

        foreach (var prop in expectedProps)
        {
            var actualProp = actualType.GetProperty(
                prop.Name,
                BindingFlags.Public | BindingFlags.Instance | BindingFlags.IgnoreCase
            );
            if (actualProp is null)
            {
                Assert.Fail(message ?? $"{path}: property '{prop.Name}' not found on {actualType.Name}");
                return;
            }

            AssertDeepEqual(prop.GetValue(expected), actualProp.GetValue(actual), message, $"{path}.{prop.Name}");
        }
    }
}

internal class NotExpector<T>
{
    private readonly T? _actual;
    private readonly string? _message;

    public NotExpector(T? actual, string? message = null)
    {
        _actual = actual;
        _message = message;
    }

    public void Equal(object? expected, string? message = null)
    {
        Assert.AreNotEqual(ExpectValues.Normalize(expected), ExpectValues.Normalize(_actual), message ?? _message);
    }

    public void Ok()
    {
        Assert.IsFalse(ExpectValues.IsTruthy(_actual), _message ?? $"Expected {_actual} to be falsy");
    }

    public void ToBe(object? expected)
    {
        Equal(expected);
    }

    public void ToEqual(object? expected, string? message = null)
    {
        Assert.ThrowsExactly<AssertFailedException>(
            () => ExpectValues.AssertDeepEqual(expected, _actual, null, "value"),
            message ?? _message ?? $"Expected {_actual} to differ");
    }

    public void ToBeCloseTo(double expected, int decimals = 2)
    {
        if (!ExpectValues.TryNumber(_actual, out var d))
        {
            Assert.Fail("ToBeCloseTo can only be used with numeric operands");
            return;
        }

        var delta = System.Math.Pow(10, -decimals) / 2;
        Assert.IsFalse(System.Math.Abs(d - expected) < delta, _message ?? $"Expected {d} not to be close to {expected}");
    }

    public void ToBeTruthy()
    {
        Ok();
    }

    public void ToBeFalsy()
    {
        Assert.IsTrue(ExpectValues.IsTruthy(_actual), _message ?? $"Expected {_actual} to be truthy");
    }

    public void ToContain(object element)
    {
        if (_actual is ICollection collection)
        {
            CollectionAssert.DoesNotContain(collection, element, _message);
        }
        else if (_actual is string str)
        {
            Assert.DoesNotContain((string)element, str);
        }
        else
        {
            Assert.Fail("Contain can only be used with collection operands");
        }
    }

    public void ToHaveLength(int length)
    {
        if (_actual is ICollection collection)
        {
            Assert.AreNotEqual(length, collection.Count, _message);
        }
        else
        {
            Assert.Fail("Length can only be used with collection operands");
        }
    }

    public void ToBeGreaterThan(double expected)
    {
        Assert.IsFalse(ExpectValues.Number(_actual) > expected, _message);
    }

    public void ToBeLessThan(double expected)
    {
        Assert.IsFalse(ExpectValues.Number(_actual) < expected, _message);
    }

    public void ToBeGreaterThanOrEqual(double expected)
    {
        Assert.IsFalse(ExpectValues.Number(_actual) >= expected, _message);
    }

    public void ToBeLessThanOrEqual(double expected)
    {
        Assert.IsFalse(ExpectValues.Number(_actual) <= expected, _message);
    }

    public void ToBeNull()
    {
        Assert.IsNotNull(_actual, _message);
    }

    public void ToBeUndefined()
    {
        Assert.IsNotNull(_actual, _message);
    }

    public void ToBeInstanceOf(Type expected)
    {
        Assert.IsNotInstanceOfType(_actual, expected, _message);
    }

    public void ToThrow()
    {
        ToThrow(typeof(Exception));
    }

    public void ToThrow(Type unexpected)
    {
        if (_actual is not Action d)
        {
            Assert.Fail("ToThrow can only be used with an action");
            return;
        }

        try
        {
            d();
        }
        catch (Exception e) when (unexpected.IsInstanceOfType(e))
        {
            Assert.Fail(_message ?? $"Expected no {unexpected.Name}, but got: {e.Message}");
        }
    }
}

internal class Expector<T>
{
    private readonly T? _actual;
    private readonly string? _message;

    public Expector(T? actual, string? message = null)
    {
        _actual = actual;
        _message = message;
    }

    public NotExpector<T> Not()
    {
        return new NotExpector<T>(_actual, _message);
    }

    public void Equal(object? expected, string? message = null)
    {
        ExpectValues.AssertSame(expected, _actual, message ?? _message);
    }

    public void LessThan(double expected)
    {
        Assert.IsTrue(ExpectValues.Number(_actual) < expected, _message ?? $"Expected {_actual} < {expected}");
    }

    public void GreaterThan(double expected, string? message = null)
    {
        Assert.IsTrue(ExpectValues.Number(_actual) > expected,
            _message ?? message ??
            $"Expected {_actual} to be greater than {expected}");
    }

    public void CloseTo(double expected, double delta, string? message = null)
    {
        if (_actual is IConvertible c)
        {
            Assert.AreEqual(expected,
                c.ToDouble(System.Globalization.CultureInfo.InvariantCulture), delta, message ?? _message);
        }
        else
        {
            Assert.Fail("ToBeCloseTo can only be used with numeric operands");
        }
    }

    public void ToBe(object expected)
    {
        Equal(expected);
    }

    public void ToBeTruthy()
    {
        Ok();
    }

    public void ToBeFalsy()
    {
        Assert.IsFalse(ExpectValues.IsTruthy(_actual), _message ?? $"Expected {_actual} to be falsy");
    }

    public void ToBeCloseTo(double expected, int decimals = 2)
    {
        var delta = System.Math.Pow(10, -decimals) / 2;
        CloseTo(expected, delta);
    }

    public void ToContain(object element)
    {
        Contain(element);
    }

    public void ToHaveLength(int length)
    {
        Length(length);
    }

    public void ToBeGreaterThan(double expected, string? message = null)
    {
        GreaterThan(expected, message);
    }

    public void ToBeLessThan(double expected, string? message = null)
    {
        Assert.IsTrue(ExpectValues.Number(_actual) < expected,
            _message ?? message ?? $"Expected {_actual} to be less than {expected}");
    }

    public void ToBeGreaterThanOrEqual(double expected, string? message = null)
    {
        Assert.IsTrue(ExpectValues.Number(_actual) >= expected,
            _message ?? message ?? $"Expected {_actual} to be greater than or equal to {expected}");
    }

    public void ToBeLessThanOrEqual(double expected, string? message = null)
    {
        Assert.IsTrue(ExpectValues.Number(_actual) <= expected,
            _message ?? message ?? $"Expected {_actual} to be less than or equal to {expected}");
    }

    public void ToBeInstanceOf(Type expected)
    {
        Assert.IsInstanceOfType(_actual, expected, _message);
    }

    public void ToBeNull()
    {
        Assert.IsNull(_actual, _message);
    }

    public void ToBeUndefined()
    {
        Assert.IsNull(_actual, _message);
    }

    public void ToBeDefined()
    {
        Assert.IsNotNull(_actual, _message);
    }

    public void ToEqual(object? expected, string? message = null)
    {
        ExpectValues.AssertDeepEqual(expected, _actual, message ?? _message, "value");
    }

    public void ToThrow(Type expected)
    {
        Throw(expected);
    }

    public void ToThrow()
    {
        Throw(typeof(Exception));
    }

    /// <summary>
    /// Expects the action to throw an exception whose message contains <paramref name="expectedMessage"/>.
    /// </summary>
    public void ToThrow(string expectedMessage)
    {
        if (_actual is not Action d)
        {
            Assert.Fail("ToThrow can only be used with an action");
            return;
        }

        try
        {
            d();
        }
        catch (Exception e)
        {
            Assert.Contains(expectedMessage, e.Message, _message);
            return;
        }

        Assert.Fail(_message ?? $"Did not throw an error containing '{expectedMessage}'");
    }

    public void Ok()
    {
        Assert.IsTrue(ExpectValues.IsTruthy(_actual), _message ?? $"Expected {_actual} to be truthy");
    }

    public void Length(int length)
    {
        if (_actual is ICollection collection)
        {
            Assert.AreEqual(length, collection.Count, _message);
        }
        else
        {
            Assert.Fail("Length can only be used with collection operands");
        }
    }

    public void Contain(object element)
    {
        if (_actual is ICollection collection)
        {
            CollectionAssert.Contains(collection, element, _message);
        }
        else if(_actual is string s)
        {
            Assert.Contains((string)element, s, _message);
        }
        else
        {
            Assert.Fail("Contain can only be used with collection operands");
        }
    }



    public void Throw(Type expected)
    {
        if (_actual is Action d)
        {
            try
            {
                d();
            }
            catch (Exception e)
            {
                if (expected.IsInstanceOfType(e))
                {
                    return;
                }

                Assert.Fail(_message ?? $"Exception type didn't match: expected {expected.Name}, got {e.GetType().Name}");
                return;
            }

            Assert.Fail(_message ?? "Did not throw error");
        }
        else
        {
            Assert.Fail("ToThrowError can only be used with an exception");
        }
    }

    public void ToMatchSnapshot(string hint = "")
    {
        var testMethodInfo = TestMethodAccessor.CurrentTest;
        Assert.IsNotNull(testMethodInfo,
            "No information about current test available, cannot find test snapshot");

        var file = testMethodInfo.MethodInfo.GetCustomAttribute<SnapshotFileAttribute>()?.Path;
        if (string.IsNullOrEmpty(file))
        {
            Assert.Fail("Missing SnapshotFileAttribute with path to .snap file");
        }

        var absoluteSnapFilePath = Path.GetFullPath(Path.Join(
            TestPlatform.AlphaTabProjectRoot.Value,
            file
        ));
        if (!File.Exists(absoluteSnapFilePath))
        {
            Assert.Fail("Could not find snapshot file at " + absoluteSnapFilePath);
        }

        var snapshotFile = SnapshotFileRepository.LoadSnapshotFile(absoluteSnapFilePath);

        var parts = new Collections.List<string>();
        CollectTestSuiteNames(parts, testMethodInfo.MethodInfo.DeclaringType!);
        var testName = testMethodInfo.MethodInfo.GetCustomAttribute<TestMethodAttribute>()!
            .DisplayName;
        parts.Add(testName ?? "");

        var snapshotName = TestGlobals.UseSnapshotValue(string.Join(" > ", parts), hint);

        var error = snapshotFile.Match(snapshotName, _actual);
        if (!string.IsNullOrEmpty(error))
        {
            Assert.Fail((_message ?? "") + error);
        }
    }

    private static void CollectTestSuiteNames(Collections.List<string> parts, Type testClass)
    {
        if (testClass.DeclaringType is not null)
        {
            CollectTestSuiteNames(parts, testClass.DeclaringType!);
        }

        var testSuiteName = testClass.GetCustomAttribute<TestClassAttribute>()?.DisplayName ??
                            testClass.Name;
        parts.Add(testSuiteName);
    }
}

using System;
using System.Collections.Generic;
using System.Linq;
using AlphaTab.Rendering;
using Microsoft.VisualStudio.TestTools.UnitTesting;
using TestClass = Microsoft.VisualStudio.TestTools.UnitTesting.TestClassAttribute;
using TestMethod = Microsoft.VisualStudio.TestTools.UnitTesting.TestMethodAttribute;

namespace AlphaTab.Platform.CSharp;

/// <summary>An image adapter recording its calls; images are the render results with an "image-" prefix.</summary>
internal sealed class RecordingImageAdapter : IRenderImageAdapter
{
    public readonly List<object> Created = new();
    public readonly List<object> Released = new();

    public object? Create(object renderResult)
    {
        Created.Add(renderResult);
        return "image-" + renderResult;
    }

    public void Release(object image)
    {
        Released.Add(image);
    }
}

[TestClass]
public class RenderSurfaceModelTests
{
    private RecordingImageAdapter _images = null!;
    private RenderSurfaceModel _model = null!;
    private List<string> _requested = null!;

    [TestInitialize]
    public void SetUp()
    {
        _images = new RecordingImageAdapter();
        _requested = new List<string>();
        _model = new RenderSurfaceModel(_images)
        {
            Scale = 2.0,
            RequestRender = id => _requested.Add(id)
        };
    }

    /// <summary>A partial of 100x50 units at the given position.</summary>
    private static RenderFinishedEventArgs Partial(string id, double x, double y)
    {
        return new RenderFinishedEventArgs
        {
            Id = id,
            X = x,
            Y = y,
            Width = 100,
            Height = 50,
            TotalWidth = 200,
            TotalHeight = 500
        };
    }

    private static RenderFinishedEventArgs Rendered(string id)
    {
        var result = Partial(id, 0, 0);
        result.RenderResult = id;
        return result;
    }

    private void AddColumn()
    {
        // a: 0..100 px, b: 100..200 px, c: 400..500 px (scale 2)
        _model.Add(Partial("a", 0, 0));
        _model.Add(Partial("b", 0, 50));
        _model.Add(Partial("c", 0, 200));
    }

    [TestMethod]
    public void WithoutViewportNothingIsRequested()
    {
        AddColumn();
        CollectionAssert.AreEqual(new string[0], _requested);
        Assert.AreEqual(400, _model.ContentWidth);
        Assert.AreEqual(1000, _model.ContentHeight);
    }

    [TestMethod]
    public void ViewportRequestsVisiblePartialsOnce()
    {
        AddColumn();
        _model.SetViewport(0, 0, 400, 150);
        _model.SetViewport(0, 10, 400, 150);
        CollectionAssert.AreEqual(new[] { "a", "b" }, _requested);
    }

    [TestMethod]
    public void PartialsAddedInsideTheViewportAreRequested()
    {
        _model.SetViewport(0, 0, 400, 150);
        AddColumn();
        CollectionAssert.AreEqual(new[] { "a", "b" }, _requested);
    }

    [TestMethod]
    public void ScrollingAwayReleasesAndScrollingBackRequestsAgain()
    {
        AddColumn();
        _model.SetViewport(0, 0, 400, 150);
        _model.Fill(Rendered("a"));
        _model.Fill(Rendered("b"));
        CollectionAssert.AreEqual(new[] { "a", "b" }, _model.RenderedResultIds.ToArray());

        _model.SetViewport(0, 380, 400, 150);
        CollectionAssert.AreEqual(new object[] { "image-a", "image-b" }, _images.Released);
        CollectionAssert.AreEqual(new string[0], _model.RenderedResultIds.ToArray());
        CollectionAssert.AreEqual(new[] { "a", "b", "c" }, _requested);

        _model.SetViewport(0, 0, 400, 150);
        CollectionAssert.AreEqual(new[] { "a", "b", "c", "a", "b" }, _requested);
    }

    [TestMethod]
    public void PartialsWithinOneViewportAroundTheViewportAreRequested()
    {
        AddColumn();
        // between b and c, neither visible
        _model.SetViewport(0, 220, 400, 100);
        CollectionAssert.AreEqual(new[] { "b", "c" }, _requested);

        // right of all partials, level with a and b
        _model.SetViewport(250, 0, 100, 100);
        CollectionAssert.AreEqual(new[] { "b", "c", "a" }, _requested);
    }

    [TestMethod]
    public void ImagesAreKeptUntilTheyLeaveTheRenderArea()
    {
        AddColumn();
        _model.SetViewport(0, 0, 400, 150);
        _model.Fill(Rendered("a"));
        _model.Fill(Rendered("b"));

        // b is scrolled out of view but stays within one viewport height
        _model.SetViewport(0, 210, 400, 100);
        CollectionAssert.AreEqual(new object[] { "image-a" }, _images.Released);
        CollectionAssert.AreEqual(new[] { "b" }, _model.RenderedResultIds.ToArray());
        CollectionAssert.AreEqual(new[] { "a", "b", "c" }, _requested);

        // c is rendered before it scrolls into view
        _model.Fill(Rendered("c"));
        CollectionAssert.AreEqual(new[] { "b", "c" }, _model.RenderedResultIds.ToArray());
    }

    [TestMethod]
    public void ResultsArrivingOutsideTheRenderAreaAreReleasedWithoutConversion()
    {
        AddColumn();
        _model.SetViewport(0, 0, 400, 150);
        _model.SetViewport(0, 380, 400, 150);
        var late = Rendered("a");
        _model.Fill(late);
        Assert.IsNull(late.RenderResult);
        CollectionAssert.AreEqual(new object[0], _images.Created);
        CollectionAssert.AreEqual(new string[0], _model.RenderedResultIds.ToArray());
    }

    [TestMethod]
    public void ResultsOfAnOlderRenderAreNeverConverted()
    {
        AddColumn();
        _model.SetViewport(0, 0, 400, 150);
        _model.Clear();
        var disposed = new DisposableResult();
        var stale = Partial("a", 0, 0);
        stale.RenderResult = disposed;
        _model.Fill(stale);
        Assert.IsTrue(disposed.IsDisposed);
        CollectionAssert.AreEqual(new object[0], _images.Created);
    }

    [TestMethod]
    public void ConvertedResultsAreDisposedAndDrawnInLayoutOrder()
    {
        AddColumn();
        _model.SetViewport(0, 0, 400, 150);
        var disposed = new DisposableResult();
        var b = Partial("b", 0, 50);
        b.RenderResult = disposed;
        _model.Fill(b);
        _model.Fill(Rendered("a"));
        Assert.IsTrue(disposed.IsDisposed);

        var drawn = new List<(object, ContentRect)>();
        _model.ForEachVisibleImage((image, bounds) => drawn.Add((image, bounds)));
        Assert.AreEqual(2, drawn.Count);
        Assert.AreEqual("image-a", drawn[0].Item1);
        Assert.AreEqual(new ContentRect(0, 0, 200, 100), drawn[0].Item2);
        Assert.AreEqual(new ContentRect(0, 100, 200, 200), drawn[1].Item2);
    }

    [TestMethod]
    public void ClearingTheViewportReleasesEverythingUntilTheNextViewport()
    {
        AddColumn();
        _model.SetViewport(0, 0, 400, 150);
        _model.Fill(Rendered("a"));
        _model.ClearViewport();
        CollectionAssert.AreEqual(new object[] { "image-a" }, _images.Released);

        // a request still in flight when the host detached
        _model.Fill(Rendered("b"));
        CollectionAssert.AreEqual(new object[] { "a" }, _images.Created);

        _requested.Clear();
        _model.SetViewport(0, 0, 400, 150);
        CollectionAssert.AreEqual(new[] { "a", "b" }, _requested);
    }

    [TestMethod]
    public void OverflowExtendsTheContent()
    {
        AddColumn();
        _model.SetOverflow(50, true);
        Assert.AreEqual(1100, _model.ContentHeight);
        _model.SetOverflow(30, false);
        Assert.AreEqual(460, _model.ContentWidth);
        _model.SetOverflow(0, true);
        Assert.AreEqual(400, _model.ContentWidth);
        Assert.AreEqual(1000, _model.ContentHeight);
    }

    [TestMethod]
    public void ClearDropsPlaceholdersAndNotifies()
    {
        var changes = 0;
        _model.AddChangeListener(() => changes++);
        AddColumn();
        _model.SetViewport(0, 0, 400, 150);
        _model.Fill(Rendered("a"));
        var before = changes;
        _model.Clear();
        Assert.AreEqual(0, _model.PlaceholderCount);
        CollectionAssert.AreEqual(new object[] { "image-a" }, _images.Released);
        Assert.AreEqual(before + 1, changes);
    }

    private sealed class DisposableResult : IDisposable
    {
        public bool IsDisposed { get; private set; }

        public void Dispose()
        {
            IsDisposed = true;
        }
    }
}

[TestClass]
public class CursorModelTests
{
    private TimeSpan _now = TimeSpan.Zero;
    private CursorModel _model = null!;

    [TestInitialize]
    public void SetUp()
    {
        _model = new CursorModel(() => _now) { Scale = 2.0 };
    }

    private static TimeSpan Ms(double ms)
    {
        return TimeSpan.FromMilliseconds(ms);
    }

    [TestMethod]
    public void PlacementSetsBoundsWithoutAnimation()
    {
        _model.Show();
        _model.PlaceBeatCursor(10, 5, 1, 20);
        Assert.IsTrue(_model.HasBeatCursor);
        Assert.AreEqual(20f, _model.BeatCursorX(Ms(100)));
        Assert.AreEqual(10f, _model.BeatCursorTop);
        Assert.AreEqual(50f, _model.BeatCursorBottom);
        Assert.AreEqual(6f, _model.BeatCursorWidth);
        Assert.IsFalse(_model.IsBeatCursorAnimating(_now));
    }

    [TestMethod]
    public void TransitionInterpolatesLinearlyFromTheCurrentPosition()
    {
        _model.PlaceBeatCursor(10, 0, 1, 20);
        _now = Ms(1000);
        _model.TransitionBeatCursorTo(100, 60);
        Assert.AreEqual(20f, _model.BeatCursorStartX);
        Assert.AreEqual(120f, _model.BeatCursorTargetX);
        Assert.AreEqual(Ms(1000), _model.BeatCursorTransitionStart);
        Assert.AreEqual(Ms(100), _model.BeatCursorTransitionDuration);
        Assert.AreEqual(70f, _model.BeatCursorX(Ms(1050)));
        Assert.IsTrue(_model.IsBeatCursorAnimating(Ms(1050)));
        Assert.AreEqual(120f, _model.BeatCursorX(Ms(1200)));
        Assert.IsFalse(_model.IsBeatCursorAnimating(Ms(1100)));

        // a new transition starts where the cursor is
        _now = Ms(1050);
        _model.TransitionBeatCursorTo(0, 30);
        Assert.AreEqual(70f, _model.BeatCursorStartX);
        Assert.AreEqual(60f, _model.BeatCursorX(Ms(1051)));
    }

    [TestMethod]
    public void StopKeepsTheCurrentPosition()
    {
        _model.PlaceBeatCursor(0, 0, 1, 20);
        _model.TransitionBeatCursorTo(100, 50);
        _now = Ms(40);
        _model.StopBeatCursor();
        Assert.AreEqual(40f, _model.BeatCursorX(Ms(500)));
        Assert.IsFalse(_model.IsBeatCursorAnimating(Ms(41)));
    }

    [TestMethod]
    public void SelectionAndBarCursorAreInContentPixels()
    {
        _model.Show();
        _model.PlaceBarCursor(1, 2, 3, 4);
        _model.AddSelection(10, 0, 5, 5);
        _model.AddSelection(0, 10, 5, 5);
        Assert.AreEqual(new ContentRect(2, 4, 8, 12), _model.BarCursor);
        Assert.AreEqual(2, _model.Selection.Count);
        Assert.AreEqual(20f, _model.Selection[0].Left);
        _model.ClearSelection();
        Assert.AreEqual(0, _model.Selection.Count);

        _model.Hide();
        Assert.IsFalse(_model.IsVisible);
        Assert.IsNull(_model.BarCursor);
    }

    [TestMethod]
    public void ListenersAreNotifiedAndRemovable()
    {
        var changes = 0;
        var remove = _model.AddChangeListener(() => changes++);
        _model.PlaceBarCursor(0, 0, 1, 1);
        remove();
        _model.PlaceBarCursor(0, 0, 1, 1);
        Assert.AreEqual(1, changes);
    }

    [TestMethod]
    public void DefaultClockAdvances()
    {
        var model = new CursorModel();
        var start = model.CurrentTime;
        System.Threading.Thread.Sleep(5);
        Assert.IsTrue(model.CurrentTime > start);
    }
}

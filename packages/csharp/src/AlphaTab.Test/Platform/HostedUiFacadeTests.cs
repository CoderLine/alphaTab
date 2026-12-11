using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using AlphaTab.Exporter;
using AlphaTab.Importer;
using AlphaTab.Model;
using AlphaTab.Synth;
using Microsoft.VisualStudio.TestTools.UnitTesting;
using TestClass = Microsoft.VisualStudio.TestTools.UnitTesting.TestClassAttribute;
using TestMethod = Microsoft.VisualStudio.TestTools.UnitTesting.TestMethodAttribute;

namespace AlphaTab.Platform.CSharp;

/// <summary>A host with a fixed viewport, as a control would implement it.</summary>
internal sealed class FakeScrollPort : IScrollPort
{
    public FakeScrollPort(int width, int height)
    {
        ViewportWidth = width;
        ViewportHeight = height;
    }

    public int ViewportWidth { get; set; }
    public int ViewportHeight { get; set; }
    public int ScrollX { get; set; }
    public int ScrollY { get; set; }
    public int ContentLeft => 0;
    public int ContentTop => 0;
    public readonly List<string> Scrolls = new();

    public void ScrollToX(int offset, int durationMs)
    {
        Scrolls.Add($"x={offset}/{durationMs}");
        ScrollX = offset;
    }

    public void ScrollToY(int offset, int durationMs)
    {
        Scrolls.Add($"y={offset}/{durationMs}");
        ScrollY = offset;
    }

    public void StopScrolling()
    {
        Scrolls.Add("stop");
    }
}

/// <summary>Runs queued tasks only when the test asks for it, to hold a load while the test acts.</summary>
internal sealed class ManualTaskScheduler : TaskScheduler
{
    private readonly Queue<Task> _tasks = new();

    public int Count
    {
        get
        {
            lock (_tasks)
            {
                return _tasks.Count;
            }
        }
    }

    public void RunAll()
    {
        while (true)
        {
            Task task;
            lock (_tasks)
            {
                if (_tasks.Count == 0)
                {
                    return;
                }

                task = _tasks.Dequeue();
            }

            TryExecuteTask(task);
        }
    }

    protected override void QueueTask(Task task)
    {
        lock (_tasks)
        {
            _tasks.Enqueue(task);
        }
    }

    protected override bool TryExecuteTaskInline(Task task, bool taskWasPreviouslyQueued)
    {
        return false;
    }

    protected override IEnumerable<Task> GetScheduledTasks()
    {
        lock (_tasks)
        {
            return _tasks.ToArray();
        }
    }
}

/// <summary>A facade whose player plays the test SoundFont on a headless device.</summary>
internal sealed class SoundFontTestFacade : HostedUiFacade<Settings>
{
    public SoundFontTestFacade(Action<Action> post) : base(s => s, new RecordingImageAdapter(), post)
    {
    }

    protected override Stream OpenDefaultSoundFont()
    {
        return File.OpenRead(Path.Combine(TestPlatform.AlphaTabProjectRoot.Value, "test-data", "audio",
            "default.sf2"));
    }

    protected override ISynthAudioDevice OpenSynthAudioDevice(AlphaTab.AlphaSynth.Platform.SpscAudioSink sink,
        int sampleRate)
    {
        return new NativeSynthHeadlessDevice(sink, sampleRate);
    }
}

/// <summary>
/// The facade with a fake host. The SVG engine renders on the UI thread without native libraries, so
/// render requests and results are observable through the models.
/// </summary>
[TestClass]
public class HostedUiFacadeTests
{
    private NativeSynthTestLoop _loop = null!;
    private RecordingImageAdapter _images = null!;
    private HostedUiFacade<Settings> _facade = null!;
    private AlphaTabApiBase<Settings> _api = null!;
    private int _scoresLoaded;
    private int _rendersStarted;
    private List<Exception> _errors = null!;

    private static readonly string Tex = "\\title \"Facade\" . " +
                                         string.Join(" | ", Enumerable.Repeat("C4.4 D4.4 E4.4 F4.4", 40));

    private static Settings TestSettings()
    {
        var settings = new Settings();
        settings.Core.Engine = "svg";
        settings.Core.UseWorkers = false;
        settings.Player.PlayerMode = PlayerMode.Disabled;
        settings.Display.LayoutMode = LayoutMode.Page;
        return settings;
    }

    [TestInitialize]
    public void SetUp()
    {
        Environment.HighDpiFactor = 1;
        _loop = new NativeSynthTestLoop();
        _images = new RecordingImageAdapter();
        _facade = new HostedUiFacade<Settings>(s => s, _images, _loop.Post);
        _api = new AlphaTabApiBase<Settings>(_facade, TestSettings());
        _scoresLoaded = 0;
        _rendersStarted = 0;
        _errors = new List<Exception>();
        _api.ScoreLoaded.On(_ => _scoresLoaded++);
        _api.RenderStarted.On(_ => _rendersStarted++);
        _api.Error.On(e => _errors.Add(e));
        Idle();
    }

    [TestCleanup]
    public void TearDown()
    {
        _api.Destroy();
        Idle();
        Environment.HighDpiFactor = 1;
    }

    private void Idle()
    {
        _loop.RunFor(20);
    }

    /// <summary>Lets the resize throttle elapse.</summary>
    private void IdleThrottle()
    {
        _loop.RunFor(150);
    }

    private AlphaTabSurface Surface => _facade.Surface;

    private void AttachAndRender(FakeScrollPort port, double scale = 1)
    {
        Surface.Attach(port, scale);
        Idle();
        IdleThrottle();
    }

    [TestMethod]
    public void RendersOnlyOnceAttachedAndRequestsTheVisiblePartials()
    {
        _api.Tex(Tex);
        Idle();
        Assert.IsFalse(_api.Container.IsVisible);
        Assert.AreEqual(0, Surface.RenderSurface.PlaceholderCount);

        // a short viewport: the partials within one viewport height around it are a part of the score
        AttachAndRender(new FakeScrollPort(800, 150));

        Assert.IsTrue(_api.Container.IsVisible);
        Assert.AreEqual(800.0, _api.Container.Width);
        Assert.IsTrue(Surface.RenderSurface.PlaceholderCount > 1);
        var visible = Surface.RenderSurface.RenderedResultIds;
        Assert.IsTrue(visible.Count > 0);
        Assert.IsTrue(visible.Count < Surface.RenderSurface.PlaceholderCount);
        Assert.AreEqual(visible.Count, _images.Created.Count);
    }

    [TestMethod]
    public void DetachReleasesImagesAndReattachRestoresWithoutReload()
    {
        _api.Tex(Tex);
        var port = new FakeScrollPort(800, 600);
        AttachAndRender(port);
        var visible = Surface.RenderSurface.RenderedResultIds.ToArray();
        var renders = _rendersStarted;
        Assert.AreEqual(1, _scoresLoaded);

        Surface.Detach(port);
        Idle();
        Assert.IsFalse(Surface.IsAttached);
        Assert.IsFalse(_api.Container.IsVisible);
        Assert.AreEqual(0, Surface.RenderSurface.RenderedResultIds.Count);
        Assert.AreEqual(visible.Length, _images.Released.Count);
        CollectionAssert.Contains(port.Scrolls, "stop");

        AttachAndRender(new FakeScrollPort(800, 600));
        CollectionAssert.AreEqual(visible, Surface.RenderSurface.RenderedResultIds.ToArray());
        Assert.AreEqual(renders, _rendersStarted);
        Assert.AreEqual(1, _scoresLoaded);
    }

    [TestMethod]
    public void DetachOfAHostThatLostTheEngineIsANoOp()
    {
        _api.Tex(Tex);
        var first = new FakeScrollPort(800, 600);
        AttachAndRender(first);
        var second = new FakeScrollPort(800, 600);
        AttachAndRender(second);
        CollectionAssert.Contains(first.Scrolls, "stop");
        var visible = Surface.RenderSurface.RenderedResultIds.ToArray();
        Assert.IsTrue(visible.Length > 0);

        Surface.Detach(first);
        Idle();
        Assert.IsTrue(Surface.IsAttached);
        Assert.IsTrue(_api.Container.IsVisible);
        CollectionAssert.AreEqual(visible, Surface.RenderSurface.RenderedResultIds.ToArray());
        CollectionAssert.DoesNotContain(second.Scrolls, "stop");
    }

    [TestMethod]
    public void ReattachWithAnotherWidthResizesWithoutReload()
    {
        _api.Tex(Tex);
        var port = new FakeScrollPort(800, 600);
        AttachAndRender(port);
        var renders = _rendersStarted;
        Surface.Detach(port);

        AttachAndRender(new FakeScrollPort(500, 900));
        Assert.AreEqual(500.0, _api.Renderer.Width);
        Assert.IsTrue(_rendersStarted > renders);
        Assert.AreEqual(1, _scoresLoaded);
        Assert.IsTrue(Surface.RenderSurface.RenderedResultIds.Count > 0);
    }

    [TestMethod]
    public void ResizeEndsWithTheSizeOfTheNewLayout()
    {
        _api.Tex(Tex);
        var port = new FakeScrollPort(1600, 600);
        AttachAndRender(port);
        var wideHeight = Surface.RenderSurface.ContentHeight;

        // the partials of a resize report the previous height, the end of the render the new one
        port.ViewportWidth = 400;
        Surface.ViewportChanged();
        Idle();
        IdleThrottle();
        Assert.AreEqual(400.0, _api.Renderer.Width);
        Assert.AreEqual((int)System.Math.Ceiling(_api.CanvasElement.Height), Surface.RenderSurface.ContentHeight);
        Assert.IsTrue(Surface.RenderSurface.ContentHeight > wideHeight);
    }

    [TestMethod]
    public void DensityChangeOnAttachRerenders()
    {
        _api.Tex(Tex);
        var port = new FakeScrollPort(800, 600);
        AttachAndRender(port);
        var renders = _rendersStarted;
        Surface.Detach(port);

        Surface.Attach(new FakeScrollPort(800, 600), 2);
        Idle();
        Assert.IsTrue(_rendersStarted > renders);
        Assert.AreEqual(1, _scoresLoaded);
        Assert.AreEqual(2.0, Environment.HighDpiFactor);
        Assert.AreEqual(400.0, _api.Container.Width);
    }

    [TestMethod]
    public void ReattachingTheSamePortAppliesANewScale()
    {
        _api.Tex(Tex);
        var port = new FakeScrollPort(800, 600);
        AttachAndRender(port);
        var renders = _rendersStarted;

        Surface.Attach(port, 2);
        Idle();
        Assert.IsTrue(_rendersStarted > renders);
        Assert.IsTrue(Surface.IsAttached);
        CollectionAssert.DoesNotContain(port.Scrolls, "stop");
    }

    [TestMethod]
    public void ScrollingGoesThroughThePortInDevicePixels()
    {
        var port = new FakeScrollPort(800, 600);
        Surface.Attach(port, 2);
        Idle();
        _facade.ScrollToY(_api.Container, 100, 300);
        _facade.ScrollToX(_api.Container, 10, 0);
        CollectionAssert.AreEqual(new[] { "y=200/300", "x=20/0" }, port.Scrolls);
        Assert.AreEqual(100.0, _api.Container.ScrollTop);
        var offset = _facade.GetOffset(null, _api.Container);
        Assert.AreEqual(400.0, offset.W);
        Assert.AreEqual(300.0, offset.H);
    }

    [TestMethod]
    public void RootContainerBecameVisibleFiresAtOnceWhenVisibleAndOtherwiseOnce()
    {
        var calls = 0;
        _facade.RootContainerBecameVisible.On(() => calls++);
        Assert.AreEqual(0, calls);
        var port = new FakeScrollPort(800, 600);
        Surface.Attach(port, 1);
        Assert.AreEqual(1, calls);
        Surface.ViewportChanged();
        Assert.AreEqual(1, calls);

        _facade.RootContainerBecameVisible.On(() => calls++);
        Assert.AreEqual(2, calls);
    }

    [TestMethod]
    public void ContainerEventsCanBeUnsubscribed()
    {
        var resizes = 0;
        void OnResize() => resizes++;
        _api.Container.Resize.On(OnResize);
        var port = new FakeScrollPort(800, 600);
        Surface.Attach(port, 1);
        Assert.AreEqual(1, resizes);
        _api.Container.Resize.Off(OnResize);
        port.ViewportWidth = 500;
        Surface.ViewportChanged();
        Assert.AreEqual(1, resizes);
    }

    [TestMethod]
    public void UpdateSettingsAppliesAndRendersOnce()
    {
        _api.Tex(Tex);
        AttachAndRender(new FakeScrollPort(800, 600));
        var renders = _rendersStarted;
        _api.UpdateSettings(s => s.Display.Scale = 0.5);
        Idle();
        Assert.AreEqual(0.5, _api.Settings.Display.Scale);
        Assert.AreEqual(renders + 1, _rendersStarted);
    }

    private byte[] ScoreBytes(string title = "Bytes")
    {
        var score = ScoreLoader.LoadAlphaTex($"\\title \"{title}\" . C4.4 D4.4", _api.Settings);
        return new Gp7Exporter().Export(score, _api.Settings).ToArray<byte>();
    }

    private string ScoreFile(string title = "Bytes")
    {
        var file = Path.Combine(Path.GetTempPath(), $"alphaTab-{Guid.NewGuid():N}.gp");
        File.WriteAllBytes(file, ScoreBytes(title));
        return file;
    }

    private bool LoadAndCount(object? data)
    {
        var before = _scoresLoaded;
        var accepted = _api.Load(data);
        if (accepted)
        {
            Assert.IsTrue(_loop.RunUntil(() => _scoresLoaded == before + 1), $"load of {data?.GetType()}");
            Assert.AreEqual("Bytes", _api.Score!.Title);
        }

        return accepted;
    }

    [TestMethod]
    public void LoadAcceptsAllSources()
    {
        var bytes = ScoreBytes();
        var file = ScoreFile();
        try
        {
            Assert.IsTrue(LoadAndCount(bytes));
            Assert.IsTrue(LoadAndCount(new MemoryStream(bytes)));
            Assert.IsTrue(LoadAndCount(new Uri(file)));
            Assert.IsTrue(LoadAndCount(new Uri(file).AbsoluteUri));
            Assert.IsTrue(LoadAndCount(file));
            Assert.IsTrue(LoadAndCount(new AlphaTabSource.Uri(new Uri(file))));
            Assert.IsTrue(LoadAndCount(new AlphaTabSource.Bytes(bytes)));
            Assert.IsTrue(LoadAndCount(new AlphaTabSource.Stream(() => new MemoryStream(bytes))));
            Assert.IsTrue(LoadAndCount(new AlphaTabSource.Tex("\\title \"Bytes\" . C4.4")));
            var score = _api.Score!;
            Assert.IsTrue(_api.Load(score));
            Assert.IsTrue(LoadAndCount(new AlphaTabSource.Score(ScoreLoader.LoadScoreFromBytes(bytes))));
            Assert.AreEqual(0, _errors.Count, string.Join("; ", _errors));
        }
        finally
        {
            File.Delete(file);
        }
    }

    [TestMethod]
    public void LoadRejectsUnsupportedSources()
    {
        Assert.IsFalse(_api.Load(42));
        Assert.IsFalse(_api.Load("not a uri"));
        Assert.IsFalse(_api.Load("ftp://example.com/song.gp"));
        Assert.IsFalse(_api.Load(new Uri("song.gp", UriKind.Relative)));
        Assert.IsFalse(_api.Load(new AlphaTabSource.Asset("song.gp")));
        Assert.IsFalse(_api.Load(null));
        Idle();
        Assert.AreEqual(0, _scoresLoaded);
    }

    [TestMethod]
    public void LoadErrorsReachTheErrorEvent()
    {
        Assert.IsTrue(_api.Load(new Uri("file:///does/not/exist.gp")));
        Assert.IsTrue(_loop.RunUntil(() => _errors.Count == 1));
        Assert.AreEqual(0, _scoresLoaded);
        Assert.IsInstanceOfType(_errors[0], typeof(IOException));
    }

    [TestMethod]
    public void UriLoadsAreReadOnTheLoadScheduler()
    {
        var scheduler = new ManualTaskScheduler();
        _facade.LoadScheduler = scheduler;
        var file = ScoreFile();
        try
        {
            Assert.IsTrue(_api.Load(new Uri(file)));
            Assert.IsTrue(_facade.IsLoadPending);
            Idle();
            Assert.AreEqual(0, _scoresLoaded);

            scheduler.RunAll();
            Idle();
            Assert.AreEqual(1, _scoresLoaded);
            Assert.IsFalse(_facade.IsLoadPending);
        }
        finally
        {
            File.Delete(file);
        }
    }

    [TestMethod]
    public void PendingUriLoadNeverOverwritesALaterTex()
    {
        var scheduler = new ManualTaskScheduler();
        _facade.LoadScheduler = scheduler;
        var file = ScoreFile("Late");
        try
        {
            // the read completes and posts its result, then the app displays another score
            Assert.IsTrue(_api.Load(new Uri(file)));
            scheduler.RunAll();
            _api.Tex("\\title \"Tex\" . C4.4");
            Idle();
            Assert.AreEqual("Tex", _api.Score!.Title);
            Assert.AreEqual(1, _scoresLoaded);
            Assert.IsFalse(_facade.IsLoadPending);
        }
        finally
        {
            File.Delete(file);
        }
    }

    [TestMethod]
    public void PendingUriLoadNeverOverwritesALaterScore()
    {
        var scheduler = new ManualTaskScheduler();
        _facade.LoadScheduler = scheduler;
        var file = ScoreFile("Late");
        try
        {
            Assert.IsTrue(_api.Load(new Uri(file)));
            var score = ScoreLoader.LoadAlphaTex("\\title \"Score\" . C4.4");
            _api.RenderScore(score);
            scheduler.RunAll();
            Idle();
            Assert.AreSame(score, _api.Score);

            Assert.IsTrue(_api.Load(new Uri(file)));
            Assert.IsTrue(_api.Load(ScoreBytes()));
            scheduler.RunAll();
            Idle();
            Assert.AreEqual("Bytes", _api.Score!.Title);
            Assert.AreEqual(2, _scoresLoaded);
        }
        finally
        {
            File.Delete(file);
        }
    }

    [TestMethod]
    public void LaterUriLoadWins()
    {
        var scheduler = new ManualTaskScheduler();
        _facade.LoadScheduler = scheduler;
        var first = ScoreFile("First");
        var second = ScoreFile("Second");
        try
        {
            Assert.IsTrue(_api.Load(new Uri(first)));
            Assert.IsTrue(_api.Load(new Uri(second)));
            scheduler.RunAll();
            Idle();
            Assert.AreEqual("Second", _api.Score!.Title);
            Assert.AreEqual(1, _scoresLoaded);
        }
        finally
        {
            File.Delete(first);
            File.Delete(second);
        }
    }

    private static string MultiTrackTex =>
        "\\track \"A\" C4.4 | \\track \"B\" D4.4 | \\track \"C\" E4.4";

    private void ApplySource(AlphaTabSource? source, TrackSelection tracks)
    {
        _facade.ApplySource(source, tracks);
        Idle();
    }

    [TestMethod]
    public void SourceAndTracksApplyLikeTheComposeControl()
    {
        AttachAndRender(new FakeScrollPort(800, 600));
        var source = new AlphaTabSource.Tex(MultiTrackTex);
        ApplySource(source, TrackSelection.First);
        Assert.AreEqual(1, _scoresLoaded);
        Assert.AreEqual(1, _api.Tracks.Count);

        ApplySource(new AlphaTabSource.Tex(MultiTrackTex), TrackSelection.First);
        Assert.AreEqual(1, _scoresLoaded);

        var renders = _rendersStarted;
        ApplySource(source, TrackSelection.Indexes(2, 0, 7));
        Assert.AreEqual(1, _scoresLoaded);
        Assert.AreEqual(renders + 1, _rendersStarted);
        CollectionAssert.AreEqual(new[] { 2.0, 0.0 }, _api.Tracks.Select(t => t.Index).ToArray());

        // removing the source keeps the displayed score; track changes still apply to it
        ApplySource(null, TrackSelection.All);
        Assert.AreEqual(3, _api.Tracks.Count);
        ApplySource(null, TrackSelection.First);
        Assert.AreEqual(1, _api.Tracks.Count);

        // the source applied before is still displayed
        ApplySource(source, TrackSelection.First);
        Assert.AreEqual(1, _scoresLoaded);
        Assert.AreEqual(0, _errors.Count);
    }

    [TestMethod]
    public void CallsOfOneTurnApplyAsOneCombination()
    {
        AttachAndRender(new FakeScrollPort(800, 600));
        var source = new AlphaTabSource.Tex(MultiTrackTex);
        ApplySource(source, TrackSelection.All);
        var renders = _rendersStarted;

        // a view created anew for the engine: the engine, the source and the tracks are set one by one
        _facade.ApplySource(null, TrackSelection.First);
        _facade.ApplySource(source, TrackSelection.First);
        _facade.ApplySource(source, TrackSelection.All);
        Assert.AreEqual(renders, _rendersStarted, "applied once the turn ends");
        Idle();
        Assert.AreEqual(1, _scoresLoaded);
        Assert.AreEqual(renders, _rendersStarted, "the combination equals the displayed one");

        // a source followed by null in the same turn still loads it
        var other = new AlphaTabSource.Tex("\\title \"Other\" . C4.4");
        _facade.ApplySource(other, TrackSelection.First);
        _facade.ApplySource(null, TrackSelection.First);
        Idle();
        Assert.AreEqual(2, _scoresLoaded);
        Assert.AreEqual("Other", _api.Score!.Title);
        Assert.AreEqual(0, _errors.Count);
    }

    [TestMethod]
    public void TracksChangedDuringAPendingLoadApplyWhenItCompletes()
    {
        var scheduler = new ManualTaskScheduler();
        _facade.LoadScheduler = scheduler;
        var file = Path.Combine(Path.GetTempPath(), $"alphaTab-{Guid.NewGuid():N}.gp");
        File.WriteAllBytes(file,
            new Gp7Exporter().Export(ScoreLoader.LoadAlphaTex(MultiTrackTex), _api.Settings).ToArray<byte>());
        try
        {
            _api.Tex("\\title \"Old\" . C4.4");
            var renders = _rendersStarted;
            var source = new AlphaTabSource.Uri(new Uri(file));
            ApplySource(source, TrackSelection.First);
            ApplySource(source, TrackSelection.All);
            Assert.AreEqual(renders, _rendersStarted, "the old score is not rendered again");

            scheduler.RunAll();
            Idle();
            Assert.AreEqual(2, _scoresLoaded);
            Assert.AreEqual(3, _api.Tracks.Count);
        }
        finally
        {
            File.Delete(file);
        }
    }

    [TestMethod]
    public void UnsupportedAndBrokenSourcesReachTheErrorEvent()
    {
        ApplySource(new AlphaTabSource.Asset("song.gp"), TrackSelection.First);
        Assert.AreEqual(1, _errors.Count);
        ApplySource(new AlphaTabSource.Bytes(new byte[] { 1, 2, 3 }), TrackSelection.First);
        Assert.AreEqual(2, _errors.Count);
        Assert.AreEqual(0, _scoresLoaded);
    }

    /// <summary>The facade of a host drawing images only, as every alphaTab control does.</summary>
    private sealed class ImageHostFacade : HostedUiFacade<Settings>
    {
        public ImageHostFacade(Action<Action> post) : base(s => s, new RecordingImageAdapter(), post)
        {
        }

        internal override bool DrawsImagesOnly => true;
    }

    [TestMethod]
    public void HostsDrawingImagesRejectTheSvgEngine()
    {
        var error = Assert.ThrowsExactly<NotSupportedException>(() =>
            new AlphaTabApiBase<Settings>(new ImageHostFacade(_loop.Post), TestSettings()));
        Assert.AreEqual(ControlDefaults.SvgEngineMessage, error.Message);

        var settings = TestSettings();
        settings.Core.Engine = "skia";
        var api = new AlphaTabApiBase<Settings>(new ImageHostFacade(_loop.Post), settings);
        try
        {
            var errors = new List<Exception>();
            api.Error.On(e => errors.Add(e));
            api.UpdateSettings(s => s.Core.Engine = "SVG");
            Idle();
            Assert.AreEqual(1, errors.Count);
            Assert.AreEqual(ControlDefaults.SvgEngineMessage, errors[0].Message);
        }
        finally
        {
            api.Destroy();
        }
    }

    [TestMethod]
    public void TheStateOfAnEngineIsTheStateOfItsFacade()
    {
        Assert.AreSame(_facade.State, _api.GetState());
        Assert.AreSame(_api.GetState(), _api.GetState());

#nullable disable
        var other = new AlphaTabApiBase<object>(new VisualTests.TestUiFacade(), TestSettings());
#nullable restore
        try
        {
            Assert.ThrowsExactly<InvalidOperationException>(() => other.GetState());
        }
        finally
        {
            other.Destroy();
        }
    }

    [TestMethod]
    public void StateFollowsScoresAndErrors()
    {
        var state = _facade.State;
        var changed = new List<string?>();
        state.PropertyChanged += (_, e) => changed.Add(e.PropertyName);
        Assert.IsNull(state.Score);
        Assert.IsFalse(state.IsReadyForPlayback);
        Assert.IsFalse(state.PlayPauseCommand.CanExecute(null));

        _api.Load(new byte[] { 1, 2, 3 });
        Assert.IsNotNull(state.Error);

        _api.Tex(Tex);
        Assert.AreSame(_api.Score, state.Score);
        Assert.IsNull(state.Error);
        CollectionAssert.AreEqual(new[] { "Error", "Score", "Error" }, changed);
    }

    [TestMethod]
    public void DestroyCancelsLoadsAndReleasesImages()
    {
        var scheduler = new ManualTaskScheduler();
        _facade.LoadScheduler = scheduler;
        _api.Tex(Tex);
        AttachAndRender(new FakeScrollPort(800, 600));
        var rendered = Surface.RenderSurface.RenderedResultIds.Count;
        var file = ScoreFile();
        try
        {
            _api.Load(new Uri(file));
            _api.Destroy();
            scheduler.RunAll();
            Idle();
            Assert.AreEqual(1, _scoresLoaded);
            Assert.IsFalse(Surface.IsAttached);
            Assert.AreEqual(0, Surface.RenderSurface.PlaceholderCount);
            Assert.AreEqual(rendered, _images.Released.Count);
        }
        finally
        {
            File.Delete(file);
        }
    }
}

[TestClass]
public class AlphaTabStateTests
{
    [TestMethod]
    public void HandlersOfTheAppReadTheStateOfTheEventTheyHandle()
    {
        Environment.HighDpiFactor = 1;
        var loop = new NativeSynthTestLoop();
        var facade = new HostedUiFacade<Settings>(s => s, new RecordingImageAdapter(), loop.Post);
        var settings = new Settings();
        settings.Core.Engine = "svg";
        settings.Core.UseWorkers = false;
        settings.Player.PlayerMode = PlayerMode.Disabled;
        var api = new AlphaTabApiBase<Settings>(facade, settings);
        try
        {
            var seenScores = new List<(Score Loaded, Score? State)>();
            var seenErrors = new List<(Exception Raised, Exception? State)>();
            api.ScoreLoaded.On(score => seenScores.Add((score, facade.State.Score)));
            api.Error.On(e => seenErrors.Add((e, facade.State.Error)));
            loop.RunFor(20);

            api.Tex("\\title \"First\" . C4.4 D4.4 E4.4 F4.4");
            api.Load(new byte[] { 1, 2, 3 });
            api.Tex("\\title \"Second\" . C4.4 D4.4 E4.4 F4.4");

            Assert.AreEqual(2, seenScores.Count);
            foreach (var (loaded, state) in seenScores)
            {
                Assert.AreSame(loaded, state, $"the state of the handler of {loaded.Title}");
            }

            Assert.AreEqual(1, seenErrors.Count);
            Assert.AreSame(seenErrors[0].Raised, seenErrors[0].State);
        }
        finally
        {
            api.Destroy();
            loop.RunFor(50);
        }
    }

    [TestMethod]
    public void ReadinessFollowsThePlayerAndEnablesTheCommands()
    {
        Environment.HighDpiFactor = 1;
        var loop = new NativeSynthTestLoop();
        var facade = new SoundFontTestFacade(loop.Post);
        var settings = new Settings();
        settings.Core.Engine = "svg";
        settings.Core.UseWorkers = false;
        settings.Player.PlayerMode = PlayerMode.EnabledSynthesizer;
        var api = new AlphaTabApiBase<Settings>(facade, settings);
        try
        {
            loop.RunFor(20);
            var state = facade.State;
            var canExecuteChanged = 0;
            state.PlayPauseCommand.CanExecuteChanged += (_, _) => canExecuteChanged++;
            var readiness = new List<bool>();
            state.PropertyChanged += (_, e) =>
            {
                if (e.PropertyName == nameof(AlphaTabState.IsReadyForPlayback))
                {
                    readiness.Add(state.IsReadyForPlayback);
                }
            };

            api.Tex("\\tempo 240 . C4.4 D4.4 E4.4 F4.4");
            Assert.IsTrue(loop.RunUntil(() => state.IsReadyForPlayback), "ready for playback");
            Assert.IsTrue(state.PlayPauseCommand.CanExecute(null));
            Assert.AreEqual(1, canExecuteChanged);
            CollectionAssert.AreEqual(new[] { true }, readiness);

            state.PlayPauseCommand.Execute(null);
            Assert.IsTrue(loop.RunUntil(() => state.PlayerState == PlayerState.Playing), "playing");
            Assert.IsTrue(loop.RunUntil(() => state.Position != null && state.Position.CurrentTime > 0), "position");
            state.Pause();
            Assert.IsTrue(loop.RunUntil(() => state.PlayerState == PlayerState.Paused), "paused");

            state.Dispose();
            api.Tex("\\tempo 240 . C4.4");
            Assert.AreNotSame(api.Score, state.Score);
        }
        finally
        {
            api.Destroy();
            loop.RunFor(50);
        }
    }
}

[TestClass]
public class HostedApiTypeTests
{
    [TestMethod]
    public void SourcesCompareByValue()
    {
        Assert.AreEqual(new AlphaTabSource.Bytes(new byte[] { 1, 2 }), new AlphaTabSource.Bytes(new byte[] { 1, 2 }));
        Assert.AreEqual(new AlphaTabSource.Bytes(new byte[] { 1, 2 }).GetHashCode(),
            new AlphaTabSource.Bytes(new byte[] { 1, 2 }).GetHashCode());
        Assert.AreNotEqual(new AlphaTabSource.Bytes(new byte[] { 1 }), new AlphaTabSource.Bytes(new byte[] { 2 }));
        Assert.AreEqual(new AlphaTabSource.Tex("C4"), new AlphaTabSource.Tex("C4"));
        Assert.AreEqual(new AlphaTabSource.Uri(new Uri("file:///a.gp")), new AlphaTabSource.Uri(new Uri("file:///a.gp")));

        var score = new Score();
        Assert.AreEqual(new AlphaTabSource.Score(score), new AlphaTabSource.Score(score));
        Assert.AreNotEqual(new AlphaTabSource.Score(score), new AlphaTabSource.Score(new Score()));

        Func<Stream> open = () => new MemoryStream();
        Assert.AreEqual(new AlphaTabSource.Stream(open), new AlphaTabSource.Stream(open));
        Assert.AreNotEqual(new AlphaTabSource.Stream(open), new AlphaTabSource.Stream(() => new MemoryStream()));
        Assert.AreNotEqual<AlphaTabSource>(new AlphaTabSource.Tex("a"), new AlphaTabSource.Asset("a"));
    }

    [TestMethod]
    public void TrackSelectionsCompareByValueAndResolveAgainstTheScore()
    {
        Assert.AreEqual(TrackSelection.Indexes(1, 2), TrackSelection.Indexes(1, 2));
        Assert.AreEqual(TrackSelection.Indexes(1, 2).GetHashCode(), TrackSelection.Indexes(1, 2).GetHashCode());
        Assert.AreNotEqual(TrackSelection.Indexes(1, 2), TrackSelection.Indexes(2, 1));
        Assert.AreSame(TrackSelection.First, TrackSelection.Indexes());

        var score = ScoreLoader.LoadAlphaTex("\\track \"A\" C4.4 | \\track \"B\" D4.4");
        Assert.IsNull(TrackSelection.First.ToTrackIndexes(score));
        CollectionAssert.AreEqual(new[] { -1.0 }, TrackSelection.All.ToTrackIndexes(score)!.ToArray());
        CollectionAssert.AreEqual(new[] { 1.0, 0.0 },
            TrackSelection.Indexes(1, 5, -1, 0).ToTrackIndexes(score)!.ToArray());
        Assert.IsNull(TrackSelection.Indexes(5).ToTrackIndexes(score));
    }

    [TestMethod]
    public void TrackSelectionsOfTracksSelectTheirIndexes()
    {
        var score = ScoreLoader.LoadAlphaTex("\\track \"A\" C4.4 | \\track \"B\" D4.4 | \\track \"C\" E4.4");
        Assert.AreEqual(TrackSelection.Indexes(2, 0), TrackSelection.Of(score.Tracks[2], score.Tracks[0]));
        Assert.AreEqual(TrackSelection.Indexes(0, 1, 2), TrackSelection.Of(score.Tracks));
        Assert.AreEqual(TrackSelection.Indexes(1), TrackSelection.Of(score.Tracks.Where(t => t.Name == "B")));
        Assert.AreSame(TrackSelection.First, TrackSelection.Of());
    }

    [TestMethod]
    public void TrackSelectionConverterReadsTheAndroidAttributeFormat()
    {
        var converter = TypeDescriptor.GetConverter(typeof(TrackSelection));
        Assert.IsInstanceOfType(converter, typeof(TrackSelectionConverter));
        Assert.IsTrue(converter.CanConvertFrom(typeof(string)));
        Assert.AreSame(TrackSelection.All, converter.ConvertFromInvariantString("all"));
        Assert.AreSame(TrackSelection.All, converter.ConvertFromInvariantString(" ALL "));
        Assert.AreSame(TrackSelection.First, converter.ConvertFromInvariantString(""));
        Assert.AreEqual(TrackSelection.Indexes(0, 2), converter.ConvertFromInvariantString("0, 2"));
        Assert.ThrowsExactly<FormatException>(() => converter.ConvertFromInvariantString("0,x"));

        Assert.AreEqual("all", converter.ConvertToInvariantString(TrackSelection.All));
        Assert.AreEqual("", converter.ConvertToInvariantString(TrackSelection.First));
        Assert.AreEqual("0,2", converter.ConvertToInvariantString(TrackSelection.Indexes(0, 2)));
    }

    [TestMethod]
    public void SourceConverterReadsUris()
    {
        var converter = TypeDescriptor.GetConverter(typeof(AlphaTabSource));
        Assert.IsInstanceOfType(converter, typeof(AlphaTabSourceConverter));
        Assert.AreEqual(new AlphaTabSource.Uri(new Uri("https://example.com/song.gp")),
            converter.ConvertFromInvariantString("https://example.com/song.gp"));
        var relative = (AlphaTabSource.Uri)converter.ConvertFromInvariantString("Assets/song.gp")!;
        Assert.IsFalse(relative.Value.IsAbsoluteUri);
        Assert.IsNull(converter.ConvertFromInvariantString(" "));
        Assert.AreEqual("Assets/song.gp", converter.ConvertToInvariantString(relative));
    }

    [TestMethod]
    public void ControlDefaultsMatchTheAndroidView()
    {
        var settings = ControlDefaults.CreateSettings();
        Assert.AreEqual(PlayerMode.EnabledAutomatic, settings.Player.PlayerMode);
        Assert.IsTrue(settings.Player.EnableCursor);
        Assert.IsTrue(settings.Player.EnableSeekToClick);
        Assert.IsTrue(settings.Player.EnablePlaybackRangeSelection);
        Assert.IsTrue(settings.Player.ResetPlaybackRangeOnClick);
    }
}

[TestClass]
public class SourceApplierTests
{
    private readonly AlphaTabSource _tex = new AlphaTabSource.Tex("C4.4");

    [TestMethod]
    public void FirstSourceLoads()
    {
        var applier = new SourceApplier();
        Assert.AreEqual(new SourceAction.Load(_tex), applier.Next(_tex, TrackSelection.All, false));
        Assert.AreEqual(TrackSelection.All, applier.Tracks);
    }

    [TestMethod]
    public void SameValuesAgainDoNothing()
    {
        var applier = new SourceApplier();
        applier.Next(_tex, TrackSelection.First, false);
        Assert.AreEqual(SourceAction.None, applier.Next(new AlphaTabSource.Tex("C4.4"), TrackSelection.First, true));
        Assert.AreEqual(SourceAction.None, applier.Next(_tex, TrackSelection.First, true));
    }

    [TestMethod]
    public void TracksOnlyChangeRendersTheDisplayedScore()
    {
        var applier = new SourceApplier();
        applier.Next(_tex, TrackSelection.First, false);
        Assert.AreEqual(new SourceAction.RenderTracks(TrackSelection.Indexes(1, 2)),
            applier.Next(_tex, TrackSelection.Indexes(1, 2), true));
        Assert.AreEqual(SourceAction.None, applier.Next(_tex, TrackSelection.Indexes(1, 2), true));
    }

    [TestMethod]
    public void TracksChangeWithoutScoreDoesNothing()
    {
        var applier = new SourceApplier();
        applier.Next(_tex, TrackSelection.First, false);
        Assert.AreEqual(SourceAction.None, applier.Next(_tex, TrackSelection.All, false));
    }

    [TestMethod]
    public void TracksChangeAppliesToScoresLoadedThroughTheApi()
    {
        var applier = new SourceApplier();
        Assert.AreEqual(SourceAction.None, applier.Next(null, TrackSelection.First, false));
        Assert.AreEqual(new SourceAction.RenderTracks(TrackSelection.All), applier.Next(null, TrackSelection.All, true));
    }

    [TestMethod]
    public void NewSourceLoadsAndRemovedSourceKeepsTheScoreAndTheSource()
    {
        var applier = new SourceApplier();
        applier.Next(_tex, TrackSelection.First, false);
        var other = new AlphaTabSource.Asset("song.gp");
        Assert.AreEqual(new SourceAction.Load(other), applier.Next(other, TrackSelection.All, true));
        Assert.AreEqual(SourceAction.None, applier.Next(null, TrackSelection.All, true));
        Assert.AreEqual(other, applier.Source);
        Assert.AreEqual(SourceAction.None, applier.Next(other, TrackSelection.All, true));
        Assert.AreEqual(new SourceAction.Load(_tex), applier.Next(_tex, TrackSelection.All, true));
    }

    [TestMethod]
    public void TracksWithoutSourceApplyToTheDisplayedScore()
    {
        var applier = new SourceApplier();
        applier.Next(_tex, TrackSelection.All, false);
        Assert.AreEqual(new SourceAction.RenderTracks(TrackSelection.First), applier.Next(null, TrackSelection.First, true));
        Assert.AreEqual(new SourceAction.RenderTracks(TrackSelection.All), applier.Next(_tex, TrackSelection.All, true));
    }

    [TestMethod]
    public void BytesCompareByContent()
    {
        var applier = new SourceApplier();
        applier.Next(new AlphaTabSource.Bytes(new byte[] { 1, 2, 3 }), TrackSelection.First, false);
        Assert.AreEqual(SourceAction.None,
            applier.Next(new AlphaTabSource.Bytes(new byte[] { 1, 2, 3 }), TrackSelection.First, true));
        Assert.AreEqual(new SourceAction.Load(new AlphaTabSource.Bytes(new byte[] { 4 })),
            applier.Next(new AlphaTabSource.Bytes(new byte[] { 4 }), TrackSelection.First, true));
    }
}

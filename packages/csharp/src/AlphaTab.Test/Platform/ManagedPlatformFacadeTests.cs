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
using AlphaTab.Platform.Hosted;
using AlphaTab.Platform.Shim;
using AlphaTab.Platform.Skia.AlphaSkiaBridge;
using AlphaTab.Rendering;
using AlphaTab.Synth;
using Microsoft.VisualStudio.TestTools.UnitTesting;
using TestClass = Microsoft.VisualStudio.TestTools.UnitTesting.TestClassAttribute;
using TestMethod = Microsoft.VisualStudio.TestTools.UnitTesting.TestMethodAttribute;

namespace AlphaTab.Platform.CSharp;

/// <summary>A host with a fixed viewport, as a control implements it; the viewport is also the root.</summary>
internal sealed class FakeHost : IHostRoot, IScrollPort
{
    public FakeHost(double width, double height)
    {
        ViewportWidth = width;
        ViewportHeight = height;
    }

    public double Width => ViewportWidth;
    public double Height => ViewportHeight;
    public bool IsVisible => ViewportWidth > 0;
    public double ViewportWidth { get; set; }
    public double ViewportHeight { get; set; }
    public double ScrollX { get; set; }
    public double ScrollY { get; set; }
    public double ContentLeft => 0;
    public double ContentTop => 0;
    public readonly List<string> Scrolls = new();

    public void ScrollToX(double offset, double durationMs)
    {
        Scrolls.Add($"x={offset}/{durationMs}");
        ScrollX = offset;
    }

    public void ScrollToY(double offset, double durationMs)
    {
        Scrolls.Add($"y={offset}/{durationMs}");
        ScrollY = offset;
    }

    public void StopScrolling()
    {
        Scrolls.Add("stop");
    }
}

/// <summary>Records the images it creates and releases; skia images are kept as their pixel sizes.</summary>
internal sealed class RecordingImageAdapter : RenderImageAdapter
{
    public readonly List<object> Created = new();
    public readonly List<object?> Released = new();

    protected override object? Convert(object raw)
    {
        var image = raw is AlphaSkiaImage skia ? (object)(skia.Image.Width, skia.Image.Height) : "image-" + raw;
        Created.Add(image);
        return image;
    }

    public override void Release(object? image)
    {
        Released.Add(image);
    }
}

/// <summary>Runs queued tasks only when the test asks for it, to hold a load while the test acts.</summary>
internal sealed class ManualTaskScheduler : TaskScheduler
{
    private readonly Queue<Task> _tasks = new();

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

/// <summary>A platform whose player plays the test SoundFont on a headless device.</summary>
internal sealed class SoundFontTestPlatform : ManagedPlatformFacade<Settings>
{
    public SoundFontTestPlatform(Action<Action> post) : base(post)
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

internal static class ManagedApi
{
    public static AlphaTabApiBase<Settings> Create(ManagedPlatformFacade<Settings> platform, Settings settings)
    {
        return new AlphaTabApiBase<Settings>(new PlatformBinding<Settings>(platform, s => s), settings);
    }

    /// <summary>The SVG engine renders on the UI thread without native libraries.</summary>
    public static Settings TestSettings()
    {
        var settings = new Settings();
        settings.Core.Engine = "svg";
        settings.Core.UseWorkers = false;
        settings.Player.PlayerMode = PlayerMode.Disabled;
        settings.Display.LayoutMode = LayoutMode.Page;
        return settings;
    }
}

/// <summary>
/// The .NET platform services: loading of the .NET source types, the read of URIs on the load scheduler and the
/// legacy scroll members through the UI facade.
/// </summary>
[TestClass]
public class ManagedPlatformFacadeTests
{
    private NativeSynthTestLoop _loop = null!;
    private ManagedPlatformFacade<Settings> _platform = null!;
    private AlphaTabApiBase<Settings> _api = null!;
    private int _scoresLoaded;
    private int _rendersStarted;
    private List<Exception> _errors = null!;

    private static readonly string Tex = "\\title \"Facade\" . " +
                                         string.Join(" | ", Enumerable.Repeat("C4.4 D4.4 E4.4 F4.4", 40));

    [TestInitialize]
    public void SetUp()
    {
        _loop = new NativeSynthTestLoop();
        _platform = new ManagedPlatformFacade<Settings>(_loop.Post);
        _api = ManagedApi.Create(_platform, ManagedApi.TestSettings());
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

    private void AttachAndRender(FakeHost host, IRenderImageAdapter images, double scale = 1)
    {
        new SurfaceConnection(host, host, images).Connect(_api.Surface, scale, scale);
        Idle();
        IdleThrottle();
        Idle();
    }

    [TestMethod]
    public void ApplySettingsAppliesAndRendersOnce()
    {
        _api.Tex(Tex);
        AttachAndRender(new FakeHost(800, 600), new RecordingImageAdapter());
        var renders = _rendersStarted;
        _api.ApplySettings(s => s.Display.Scale = 0.5);
        Idle();
        Assert.AreEqual(0.5, _api.Settings.Display.Scale);
        Assert.AreEqual(renders + 1, _rendersStarted);
    }

    [TestMethod]
    public void ScrollingThroughTheUiFacadeReachesThePortInDevicePixels()
    {
        var host = new FakeHost(800, 600);
        new SurfaceConnection(host, host, new RecordingImageAdapter()).Connect(_api.Surface, 2, 2);
        Idle();
#pragma warning disable CS0618
        var facade = _api.UiFacade;
        var scroll = facade.GetScrollContainer();
        facade.ScrollToY(scroll, 100, 300);
        facade.ScrollToX(scroll, 10, 0);
        CollectionAssert.AreEqual(new[] { "y=200/300", "x=20/0" }, host.Scrolls);
        Assert.AreEqual(100.0, scroll.ScrollTop);
        var offset = facade.GetOffset(null, scroll);
#pragma warning restore CS0618
        Assert.AreEqual(400.0, offset.W);
        Assert.AreEqual(300.0, offset.H);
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
            Assert.IsTrue(_loop.RunUntil(() => _scoresLoaded == before + 1), $"load of {data}");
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
            Assert.IsTrue(LoadAndCount(AlphaTabSource.Url(new Uri(file))));
            Assert.IsTrue(LoadAndCount(AlphaTabSource.Bytes(bytes)));
            Assert.IsTrue(LoadAndCount(AlphaTabSource.Open(() => new MemoryStream(bytes))));
            Assert.IsTrue(LoadAndCount(AlphaTabSource.Tex("\\title \"Bytes\" . C4.4")));
            var score = _api.Score!;
            Assert.IsTrue(_api.Load(score));
            Assert.IsTrue(LoadAndCount(AlphaTabSource.Score(ScoreLoader.LoadScoreFromBytes(bytes))));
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
        Assert.IsFalse(_api.Load(AlphaTabSource.Asset("song.gp")));
        Assert.IsFalse(_api.Load(null));
        Idle();
        Assert.AreEqual(0, _scoresLoaded);
    }

    [TestMethod]
    public void LoadOfATexSourceRendersLikeTexWithTheGivenTracks()
    {
        var scheduler = new ManualTaskScheduler();
        _platform.LoadScheduler = scheduler;
        var file = ScoreFile("Late");
        try
        {
            Assert.IsTrue(_api.Load(new Uri(file)));
            Assert.IsTrue(_api.Load(AlphaTabSource.Tex("\\track \"A\" C4.4 \\track \"B\" D4.4"),
                new double[] { 1 }));
            Assert.IsFalse(_api.IsLoadPending);
            Assert.AreEqual(1, _scoresLoaded);
            Assert.AreEqual(1, _api.Tracks.Count);
            Assert.AreEqual(1.0, _api.Tracks[0].Index);

            scheduler.RunAll();
            Idle();
            Assert.AreEqual(1, _scoresLoaded);
            Assert.AreEqual(0, _errors.Count, string.Join("; ", _errors));
        }
        finally
        {
            File.Delete(file);
        }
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
        _platform.LoadScheduler = scheduler;
        var file = ScoreFile();
        try
        {
            Assert.IsTrue(_api.Load(new Uri(file)));
            Assert.IsTrue(_api.IsLoadPending);
            Idle();
            Assert.AreEqual(0, _scoresLoaded);

            scheduler.RunAll();
            Idle();
            Assert.AreEqual(1, _scoresLoaded);
            Assert.IsFalse(_api.IsLoadPending);
        }
        finally
        {
            File.Delete(file);
        }
    }

    [TestMethod]
    public void StreamSourcesAreReadOnTheLoadScheduler()
    {
        var scheduler = new ManualTaskScheduler();
        _platform.LoadScheduler = scheduler;
        var bytes = ScoreBytes();
        var opened = 0;
        Assert.IsTrue(_api.Load(AlphaTabSource.Open(() =>
        {
            opened++;
            return new MemoryStream(bytes);
        })));
        Assert.IsTrue(_api.IsLoadPending);
        Idle();
        Assert.AreEqual(0, opened);

        scheduler.RunAll();
        Idle();
        Assert.AreEqual(1, opened);
        Assert.AreEqual(1, _scoresLoaded);
    }

    [TestMethod]
    public void LaterLoadCancelsAPendingAsyncStreamSource()
    {
        var scheduler = new ManualTaskScheduler();
        _platform.LoadScheduler = scheduler;
        var download = new TaskCompletionSource<Stream>();
        CancellationToken passed = default;
        Assert.IsTrue(_api.Load(AlphaTabSource.Open(token =>
        {
            passed = token;
            return download.Task;
        })));
        scheduler.RunAll();
        Assert.IsFalse(passed.IsCancellationRequested);

        Assert.IsTrue(_api.Load(AlphaTabSource.Open(() => new MemoryStream(ScoreBytes("Second")))));
        Assert.IsTrue(passed.IsCancellationRequested);
        download.SetResult(new MemoryStream(ScoreBytes("First")));
        scheduler.RunAll();
        Idle();
        Assert.AreEqual("Second", _api.Score!.Title);
        Assert.AreEqual(1, _scoresLoaded);
        Assert.AreEqual(0, _errors.Count, string.Join("; ", _errors));
    }

    [TestMethod]
    public void PendingUriLoadNeverOverwritesALaterTex()
    {
        var scheduler = new ManualTaskScheduler();
        _platform.LoadScheduler = scheduler;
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
            Assert.IsFalse(_api.IsLoadPending);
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
        _platform.LoadScheduler = scheduler;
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
        _platform.LoadScheduler = scheduler;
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

    [TestMethod]
    public void UnsupportedAndBrokenSourcesOfTheControlsReachTheErrorEvent()
    {
        _platform.Sources.Apply(AlphaTabSource.Asset("song.gp"), TrackSelection.First);
        Idle();
        Assert.AreEqual(1, _errors.Count);
        _platform.Sources.Apply(AlphaTabSource.Bytes(new byte[] { 1, 2, 3 }), TrackSelection.First);
        Idle();
        Assert.AreEqual(2, _errors.Count);
        Assert.AreEqual(0, _scoresLoaded);
    }

    [TestMethod]
    public void GetStateIsTheStateOfTheApiObject()
    {
        Assert.AreSame(_api.State, _api.GetState());
    }

    [TestMethod]
    public void StateRaisesPropertyChangedWithThePropertyNames()
    {
        var state = _api.GetState();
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
        _platform.LoadScheduler = scheduler;
        var images = new RecordingImageAdapter();
        _api.Tex(Tex);
        AttachAndRender(new FakeHost(800, 600), images);
        var rendered = _api.Surface.RenderSurface.RenderedResultIds().Count;
        Assert.IsTrue(rendered > 0);
        var file = ScoreFile();
        try
        {
            _api.Load(new Uri(file));
            _api.Destroy();
            scheduler.RunAll();
            Idle();
            Assert.AreEqual(1, _scoresLoaded);
            Assert.IsFalse(_api.Surface.IsAttached);
            Assert.AreEqual(0.0, _api.Surface.RenderSurface.Count);
            Assert.AreEqual(rendered, images.Released.Count);
        }
        finally
        {
            File.Delete(file);
        }
    }
}

/// <summary>
/// Two API objects at different render scales, one on the render thread of a <c>ManagedThreadWorker</c>: each
/// renders its images at its own scale and <c>Environment.HighDpiFactor</c> stays untouched.
/// </summary>
[TestClass]
public class RenderScalePerApiTests
{
    [TestMethod]
    public void TwoApiObjectsRenderAtTheirOwnScale()
    {
        var loop = new NativeSynthTestLoop();
        var highDpiFactor = Environment.HighDpiFactor;

        AlphaTabApiBase<Settings> Create(bool useWorkers)
        {
            var settings = ManagedApi.TestSettings();
            settings.Core.Engine = "skia";
            settings.Core.UseWorkers = useWorkers;
            settings.Core.EnableLazyLoading = false;
            return ManagedApi.Create(new ManagedPlatformFacade<Settings>(loop.Post), settings);
        }

        var single = Create(false);
        var worker = Create(true);
        try
        {
            var singleImages = new RecordingImageAdapter();
            var workerImages = new RecordingImageAdapter();
            var singleHost = new FakeHost(800, 600);
            var workerHost = new FakeHost(1600, 1200);
            new SurfaceConnection(singleHost, singleHost, singleImages).Connect(single.Surface, 1, 1);
            new SurfaceConnection(workerHost, workerHost, workerImages).Connect(worker.Surface, 2, 2);
            var singleRendered = 0;
            var workerRendered = 0;
            single.PostRenderFinished.On(() => singleRendered++);
            worker.PostRenderFinished.On(() => workerRendered++);
            single.Tex("\\title \"Scale\" . C4.4 D4.4 E4.4 F4.4");
            worker.Tex("\\title \"Scale\" . C4.4 D4.4 E4.4 F4.4");
            Assert.IsTrue(loop.RunUntil(() => singleRendered > 0 && workerRendered > 0, 30000), "both rendered");
            loop.RunFor(100);

            Assert.IsTrue(singleImages.Created.Count > 0);
            Assert.IsTrue(workerImages.Created.Count > 0);
            var singleWidth = ((ValueTuple<int, int>)singleImages.Created[0]).Item1;
            var workerWidth = ((ValueTuple<int, int>)workerImages.Created[0]).Item1;
            // the same layout width in alphaTab units: twice the pixels at scale 2
            Assert.AreEqual(singleWidth * 2, workerWidth, 2);
            Assert.AreEqual(highDpiFactor, Environment.HighDpiFactor);
        }
        finally
        {
            single.Destroy();
            worker.Destroy();
            loop.RunFor(50);
        }
    }
}

[TestClass]
public class AlphaTabStateTests
{
    [TestMethod]
    public void ReadinessFollowsThePlayerAndEnablesTheCommands()
    {
        var loop = new NativeSynthTestLoop();
        var settings = ManagedApi.TestSettings();
        settings.Player.PlayerMode = PlayerMode.EnabledSynthesizer;
        var api = ManagedApi.Create(new SoundFontTestPlatform(loop.Post), settings);
        try
        {
            loop.RunFor(20);
            var state = api.GetState();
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
            state.PauseCommand.Execute(null);
            Assert.IsTrue(loop.RunUntil(() => state.PlayerState == PlayerState.Paused), "paused");
        }
        finally
        {
            api.Destroy();
            loop.RunFor(50);
        }
    }
}

[TestClass]
public class ControlTypeTests
{
    [TestMethod]
    public void SourceFactoriesCompareByValue()
    {
        Assert.IsTrue(AlphaTabSource.Url(new Uri("file:///a.gp"))
            .IsSameAs(AlphaTabSource.Url(new Uri("file:///a.gp"))));
        Assert.IsTrue(AlphaTabSource.Bytes(new byte[] { 1, 2 }).IsSameAs(AlphaTabSource.Bytes(new byte[] { 1, 2 })));

        Func<Stream> open = () => new MemoryStream();
        Assert.IsTrue(AlphaTabSource.Open(open).IsSameAs(AlphaTabSource.Open(open)));
        Assert.IsFalse(AlphaTabSource.Open(open).IsSameAs(AlphaTabSource.Open(() => new MemoryStream())));
    }

    [TestMethod]
    public void TrackSelectionsOfIndexesAndTracks()
    {
        var score = ScoreLoader.LoadAlphaTex("\\track \"A\" C4.4 | \\track \"B\" D4.4 | \\track \"C\" E4.4");
        Assert.IsTrue(TrackSelection.Indexes(2, 0).IsSameAs(TrackSelection.Tracks(score.Tracks[2], score.Tracks[0])));
        Assert.IsTrue(TrackSelection.Indexes(0, 1, 2).IsSameAs(TrackSelection.Tracks(score.Tracks)));
        Assert.IsTrue(TrackSelection.Indexes(1).IsSameAs(TrackSelection.Tracks(score.Tracks.Where(t => t.Name == "B"))));
        Assert.AreSame(TrackSelection.First, TrackSelection.Tracks());
        Assert.AreSame(TrackSelection.First, TrackSelection.Indexes());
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
        Assert.IsTrue(TrackSelection.Indexes(0, 2)
            .IsSameAs((TrackSelection?)converter.ConvertFromInvariantString("0, 2")));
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
        Assert.IsTrue(AlphaTabSource.Url("https://example.com/song.gp")
            .IsSameAs((AlphaTabSource?)converter.ConvertFromInvariantString("https://example.com/song.gp")));
        var relative = (AlphaTabSource)converter.ConvertFromInvariantString("Assets/song.gp")!;
        Assert.AreEqual(AlphaTabSourceKind.Url, relative.Kind);
        Assert.AreEqual("Assets/song.gp", relative.Value);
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

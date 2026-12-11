using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Runtime.CompilerServices;
using AlphaTab.Platform.CSharp;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Maui;
using Microsoft.Maui.Controls;
using Microsoft.VisualStudio.TestTools.UnitTesting;

namespace AlphaTab.Maui;

[TestClass]
public class AlphaTabViewTests
{
    private const string Tex = "\\title \"Song\" \\artist \"Band\" . \\track \"A\" 3.3 5.3 7.3 8.3 | \\track \"B\" 5.2 7.2 8.2 5.1";

    private readonly List<AlphaTabApi> _engines = new();

    [ClassInitialize]
    public static void UseImmediateDispatcher(TestContext _)
    {
        Microsoft.Maui.Dispatching.DispatcherProvider.SetCurrent(new ImmediateDispatcherProvider());
    }

    [TestCleanup]
    public void Cleanup()
    {
        foreach (var e in _engines)
        {
            if (!e.IsDestroyed)
            {
                e.Destroy();
            }
        }
    }

    /// <summary>Settings laying out on the calling thread; the platform-neutral build attaches no view, so nothing renders.</summary>
    private static Settings TestSettings()
    {
        var settings = new Settings();
        settings.Core.UseWorkers = false;
        return settings;
    }

    private AlphaTabApi Engine()
    {
        var api = new AlphaTabApi(TestSettings());
        _engines.Add(api);
        return api;
    }

    private static AlphaTabView View()
    {
        return new AlphaTabView { Settings = TestSettings() };
    }

    private static AlphaTabViewHandler Connect(AlphaTabView view)
    {
        var handler = new AlphaTabViewHandler();
        handler.SetMauiContext(new MauiContext(new ServiceCollection().BuildServiceProvider()));
        view.Handler = handler;
        return handler;
    }

    private AlphaTabApi Track(AlphaTabApi? api)
    {
        Assert.IsNotNull(api);
        _engines.Add(api);
        return api;
    }

    [TestMethod]
    public void SettingsDefaultToTheControlDefaultsPerView()
    {
        var a = new AlphaTabView();
        var b = new AlphaTabView();
        Assert.AreNotSame(a.Settings, b.Settings);
        Assert.AreEqual(PlayerMode.EnabledAutomatic, a.Settings.Player.PlayerMode);
        Assert.IsTrue(a.Settings.Player.EnableCursor);
        Assert.IsTrue(a.Settings.Player.EnableSeekToClick);
        Assert.IsTrue(a.Settings.Player.EnablePlaybackRangeSelection);
        Assert.IsTrue(a.Settings.Player.ResetPlaybackRangeOnClick);
    }

    [TestMethod]
    public void NoEngineWithoutHandler()
    {
        var view = View();
        view.Source = new AlphaTabSource.Tex(Tex);
        Assert.IsNull(view.Api);
        Assert.IsNull(view.State);
    }

    [TestMethod]
    public void OwnedEngineLivesWhileTheViewHasAHandler()
    {
        var view = View();
        Connect(view);
        var owned = Track(view.Api);
        Assert.AreSame(view.Settings, owned.Settings);
        Assert.AreSame(owned.State, view.State);

        view.Handler = null;
        Assert.IsTrue(owned.IsDestroyed);
        Assert.IsNull(view.Api);
        Assert.IsNull(view.State);

        Connect(view);
        var second = Track(view.Api);
        Assert.AreNotSame(owned, second);
        Assert.IsFalse(second.IsDestroyed);
    }

    [TestMethod]
    public void HandlerSwapKeepsTheOwnedEngine()
    {
        var view = View();
        Connect(view);
        var owned = Track(view.Api);
        Connect(view);
        Assert.AreSame(owned, view.Api);
        Assert.IsFalse(owned.IsDestroyed);
    }

    [TestMethod]
    public void DestroyingTheWindowDestroysTheOwnedEngine()
    {
        var view = View();
        var window = new Window(new ContentPage { Content = view });
        Connect(view);
        var owned = Track(view.Api);
        ((IWindow)window).Destroying();
        Assert.IsTrue(owned.IsDestroyed);
        Assert.IsNull(view.Api, "no new engine for a view of a destroyed window");
    }

    [TestMethod]
    public void DestroyingTheWindowKeepsAnInjectedEngine()
    {
        var api = Engine();
        var view = View();
        view.Api = api;
        var window = new Window(new ContentPage { Content = view });
        Connect(view);
        ((IWindow)window).Destroying();
        Assert.IsFalse(api.IsDestroyed);
        Assert.AreSame(api, view.Api);
    }

    [TestMethod]
    public void InjectedEngineIsNeverDestroyed()
    {
        var api = Engine();
        var view = View();
        view.Api = api;
        Connect(view);
        Assert.AreSame(api, view.Api);
        view.Handler = null;
        Assert.IsFalse(api.IsDestroyed);
        Assert.AreSame(api, view.Api);
    }

    [TestMethod]
    public void InjectingReplacesAndDestroysTheOwnedEngine()
    {
        var view = View();
        Connect(view);
        var owned = Track(view.Api);
        var api = Engine();
        view.Api = api;
        Assert.IsTrue(owned.IsDestroyed);
        Assert.AreSame(api, view.Api);
        Assert.AreSame(api.State, view.State);
    }

    [TestMethod]
    public void RemovingTheInjectedEngineCreatesAnOwnedOneWhileConnected()
    {
        var api = Engine();
        var view = View();
        view.Api = api;
        Connect(view);
        view.Api = null;
        var owned = Track(view.Api);
        Assert.AreNotSame(api, owned);
        Assert.IsFalse(api.IsDestroyed);
    }

    private sealed class EngineViewModel : INotifyPropertyChanged
    {
        private AlphaTabApi? _engine;

        public AlphaTabApi? Engine
        {
            get => _engine;
            set
            {
                _engine = value;
                OnPropertyChanged();
            }
        }

        public event PropertyChangedEventHandler? PropertyChanged;

        private void OnPropertyChanged([CallerMemberName] string? name = null)
        {
            PropertyChanged?.Invoke(this, new PropertyChangedEventArgs(name));
        }
    }

    [TestMethod]
    public void OwnedEngineKeepsTheBindingOfTheApp()
    {
        var vm = new EngineViewModel();
        var view = View();
        view.SetBinding(AlphaTabView.ApiProperty, new Binding(nameof(EngineViewModel.Engine), source: vm));
        Connect(view);
        var owned = Track(view.Api);
        Assert.IsNull(vm.Engine, "a one-way binding is not written back");

        var first = Engine();
        vm.Engine = first;
        Assert.AreSame(first, view.Api);
        Assert.IsTrue(owned.IsDestroyed);

        var second = Engine();
        vm.Engine = second;
        Assert.AreSame(second, view.Api, "the binding is still active");
        Assert.IsFalse(first.IsDestroyed);
    }

    [TestMethod]
    public void SourceLoadsOnceAndTracksRenderAgain()
    {
        var api = Engine();
        var loads = 0;
        api.ScoreLoaded.On(_ => loads++);
        var view = View();
        view.Api = api;
        view.Source = new AlphaTabSource.Tex(Tex);
        Assert.AreEqual(1, loads);
        Assert.AreEqual("Song", api.Score!.Title);
        CollectionAssert.AreEqual(new[] { 0 }, TrackIndexes(api));

        view.Source = new AlphaTabSource.Tex(Tex);
        Assert.AreEqual(1, loads, "an equal source does not reload");

        view.TrackSelection = TrackSelection.All;
        Assert.AreEqual(1, loads);
        CollectionAssert.AreEqual(new[] { 0, 1 }, TrackIndexes(api));
    }

    [TestMethod]
    public void TracksOfAScoreLoadedThroughTheEngine()
    {
        var api = Engine();
        api.Tex(Tex);
        var view = View();
        view.Api = api;
        Assert.AreEqual("Song", api.Score!.Title, "no source keeps the displayed score");
        view.TrackSelection = TrackSelection.Indexes(1);
        CollectionAssert.AreEqual(new[] { 1 }, TrackIndexes(api));
    }

    [TestMethod]
    public void SourceIsAppliedToTheOwnedEngine()
    {
        var view = View();
        view.Source = new AlphaTabSource.Tex(Tex);
        view.TrackSelection = TrackSelection.Indexes(1);
        Connect(view);
        var owned = Track(view.Api);
        Assert.AreEqual("Song", owned.Score!.Title);
        CollectionAssert.AreEqual(new[] { 1 }, TrackIndexes(owned));
    }

    [TestMethod]
    public void TheSameEngineInASecondViewDoesNotReload()
    {
        var api = Engine();
        var loads = 0;
        api.ScoreLoaded.On(_ => loads++);
        var source = new AlphaTabSource.Tex(Tex);
        var first = View();
        first.Api = api;
        first.Source = source;
        var second = View();
        second.Source = source;
        second.Api = api;
        Assert.AreEqual(1, loads);
    }

    [TestMethod]
    public void RecreatedViewsOfAnEngineLoadItsSourceOnce()
    {
        var api = Engine();
        var loads = 0;
        api.ScoreLoaded.On(_ => loads++);
        for (var i = 0; i < 3; i++)
        {
            var view = new AlphaTabView { Api = api, Source = new AlphaTabSource.Tex(Tex) };
            Connect(view);
            view.Handler = null;
        }

        Assert.AreEqual(1, loads);
        Assert.AreEqual("Song", api.Score!.Title);
    }

    [TestMethod]
    public void SvgEngineIsRejected()
    {
        var settings = TestSettings();
        settings.Core.Engine = "svg";
        var error = Assert.ThrowsExactly<NotSupportedException>(() => new AlphaTabApi(settings));
        Assert.AreEqual(ControlDefaults.SvgEngineMessage, error.Message);

        var view = View();
        Assert.ThrowsExactly<NotSupportedException>(() => view.Settings = settings);

        var api = Engine();
        var errors = new List<Exception>();
        api.Error.On(e => errors.Add(e));
        api.UpdateSettings(s => s.Core.Engine = "svg");
        Assert.AreEqual(1, errors.Count);
        Assert.AreEqual(ControlDefaults.SvgEngineMessage, errors[0].Message);
    }

    [TestMethod]
    public void TheStateOfAnEngineIsTheStateOfItsViews()
    {
        var api = Engine();
        var view = View();
        view.Api = api;
        Assert.AreSame(api.State, api.GetState());
        Assert.AreSame(api.State, view.State);
    }

    [TestMethod]
    public void AssigningSettingsAppliesThemToTheEngine()
    {
        var api = Engine();
        var view = View();
        view.Api = api;
        var settings = TestSettings();
        settings.Display.Scale = 1.5;
        view.Settings = settings;
        Assert.AreSame(settings, api.Settings);
    }

    [TestMethod]
    public void DescriptionFollowsTheScoreUnlessTheAppSetsOne()
    {
        var api = Engine();
        var view = View();
        view.Api = api;
        view.Source = new AlphaTabSource.Tex(Tex);
        Assert.AreEqual("Song – Band", SemanticProperties.GetDescription(view));

        SemanticProperties.SetDescription(view, "My song");
        view.Source = new AlphaTabSource.Tex("\\title \"Other\" . 3.3");
        Assert.AreEqual("My song", SemanticProperties.GetDescription(view));
    }

    [TestMethod]
    public void HandleAudioFocusAppliesToOwnedAndExplicitly()
    {
        var api = Engine();
        var view = View();
        view.Api = api;
        Assert.IsTrue(api.HandleAudioFocus);
        api.HandleAudioFocus = false;
        view.Api = null;
        view.Api = api;
        Assert.IsFalse(api.HandleAudioFocus, "an engine of the app keeps its own value");
        view.HandleAudioFocus = false;
        api.HandleAudioFocus = true;
        view.Api = null;
        view.Api = api;
        Assert.IsFalse(api.HandleAudioFocus, "a value set on the view applies to every engine");

        var other = View();
        other.HandleAudioFocus = false;
        Connect(other);
        Assert.IsFalse(Track(other.Api).HandleAudioFocus);
    }

    [TestMethod]
    public void BeatClicksReachTheView()
    {
        var api = Engine();
        var view = View();
        view.Api = api;
        Connect(view);
        view.Source = new AlphaTabSource.Tex(Tex);
        var clicks = new List<Model.Beat>();
        view.BeatClicked += (_, beat) => clicks.Add(beat);
        var beat = api.Score!.Tracks[0].Staves[0].Bars[0].Voices[0].Beats[0];
        ((EventEmitterOfT<Model.Beat>)api.BeatMouseDown).Trigger(beat);
        CollectionAssert.AreEqual(new[] { beat }, clicks);

        view.Handler = null;
        ((EventEmitterOfT<Model.Beat>)api.BeatMouseDown).Trigger(beat);
        Assert.AreEqual(1, clicks.Count, "a view without handler has no input");
    }

    private static int[] TrackIndexes(AlphaTabApi api)
    {
        var indexes = new List<int>();
        foreach (var t in api.Tracks)
        {
            indexes.Add((int)t.Index);
        }

        return indexes.ToArray();
    }
}

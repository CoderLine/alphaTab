using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Linq;
using System.Windows.Forms;
using AlphaTab.Importer;
using AlphaTab.Model;
using Color = System.Drawing.Color;
using AlphaTab.Platform.CSharp;
using AlphaTab.Synth;
using Microsoft.VisualStudio.TestTools.UnitTesting;

namespace AlphaTab.WinForms.Test;

[TestClass]
public class WinFormsControlTests
{
    public TestContext TestContext { get; set; } = null!;

    private readonly List<Form> _forms = new();

    [TestCleanup]
    public void TearDown()
    {
        foreach (var form in _forms)
        {
            form.Dispose();
        }

        Ui.PumpFormsFor(50);
        Ui.ResetDpi();
    }

    private Form Show(Control content, int width = 900, int height = 600, bool onScreen = false)
    {
        var form = new Form
        {
            FormBorderStyle = FormBorderStyle.None,
            ShowInTaskbar = false,
            StartPosition = FormStartPosition.Manual,
            Location = onScreen ? new Point(0, 0) : new Point(-20000, 0),
            ClientSize = new Size(width, height),
            TopMost = onScreen
        };
        content.Dock = DockStyle.Fill;
        form.Controls.Add(content);
        _forms.Add(form);
        form.Show();
        return form;
    }

    private static AlphaTabControl CreateControl(string tex)
    {
        return new AlphaTabControl
        {
            BackColor = Color.White,
            NotationBackColor = Color.White,
            Source = new AlphaTabSource.Tex(tex)
        };
    }

    private static RenderSurfaceModel Model(AlphaTabControl control)
    {
        return ((WinFormsUiFacade)control.Api.UiFacade).Surface.RenderSurface;
    }

    private static void WaitForPartials(AlphaTabControl control)
    {
        Ui.PumpForms(() => Model(control).RenderedResultIds.Count > 0, "rendered partials");
    }

    private Pixels Capture(Control control, string name)
    {
        using var bitmap = new Bitmap(control.Width, control.Height, PixelFormat.Format32bppArgb);
        control.DrawToBitmap(bitmap, new Rectangle(Point.Empty, control.Size));
        var path = Path.Combine(Ui.OutputDirectory(TestContext), name + ".png");
        bitmap.Save(path, ImageFormat.Png);
        TestContext.WriteLine($"screenshot {path}");
        var data = bitmap.LockBits(new Rectangle(Point.Empty, bitmap.Size), ImageLockMode.ReadOnly,
            PixelFormat.Format32bppArgb);
        try
        {
            var bytes = new byte[data.Stride * data.Height];
            System.Runtime.InteropServices.Marshal.Copy(data.Scan0, bytes, 0, bytes.Length);
            return new Pixels(bytes, data.Width, data.Height);
        }
        finally
        {
            bitmap.UnlockBits(data);
        }
    }

    [STATestMethod]
    [TestCategory(Category.Rendering)]
    public void DocumentedSnippetDoesNotThrowAndRenders()
    {
        var score = ScoreLoader.LoadAlphaTex(TestScores.Tex);
        var form = new Form
        {
            ShowInTaskbar = false,
            StartPosition = FormStartPosition.Manual,
            Location = new Point(-20000, 0),
            ClientSize = new Size(900, 600)
        };
        _forms.Add(form);

        // the snippet of the docs: tracks set in the initializer, before the control has a handle
        var control = new AlphaTabControl
        {
            Dock = DockStyle.Fill,
            Tracks = new[] { score.Tracks[0] },
        };
        form.Controls.Add(control);
        form.Show();

        WaitForPartials(control);
        Assert.AreSame(score, control.Api.Score);
    }

    [STATestMethod]
    [TestCategory(Category.Rendering)]
    public void DrawsPartialsWithCursorAndSelectionBelowTheNotation()
    {
        var control = CreateControl(TestScores.Tex);
        Show(control);
        WaitForPartials(control);
        Ui.PumpForms(() => control.State.IsReadyForPlayback, "player ready");

        var api = control.Api;
        var masterBars = api.Score!.MasterBars;
        api.PlaybackRange = new PlaybackRange { StartTick = masterBars[0].Start, EndTick = masterBars[1].Start + 10 };
        api.TickPosition = masterBars[2].Start + 10;
        var cursors = ((WinFormsUiFacade)api.UiFacade).Surface.Cursors;
        Ui.PumpForms(() => cursors.Selection.Count > 0 && cursors.BarCursor != null, "selection and cursors");
        Ui.PumpFormsFor(100);

        var pixels = Capture(control, "winforms-cursor-selection");
        var origin = new Point(control.Padding.Left + control.AutoScrollPosition.X,
            control.Padding.Top + control.AutoScrollPosition.Y);
        var bar = cursors.BarCursor!.Value;
        var selection = cursors.Selection[0];
        var barTinted = pixels.Count(origin.X + (int)bar.Left, origin.Y + (int)bar.Top, (int)bar.Width,
            (int)bar.Height, Pixels.IsBarCursorTint);
        var selectionTinted = pixels.Count(origin.X + (int)selection.Left, origin.Y + (int)selection.Top,
            (int)selection.Width, (int)selection.Height, Pixels.IsSelectionTint);
        var ink = pixels.Count(0, 0, pixels.Width, pixels.Height, Pixels.IsInk);
        TestContext.WriteLine($"bar {bar} tinted={barTinted}; selection {selection} tinted={selectionTinted}; ink={ink}");
        Assert.IsGreaterThan(1000, ink, "notation drawn");
        Assert.IsGreaterThan((int)(bar.Width * bar.Height / 4), barTinted, "bar cursor drawn");
        Assert.IsGreaterThan((int)(selection.Width * selection.Height / 4), selectionTinted, "selection drawn");
        var inkInBar = pixels.Count(origin.X + (int)bar.Left, origin.Y + (int)bar.Top, (int)bar.Width,
            (int)bar.Height, Pixels.IsInk);
        Assert.IsGreaterThan(10, inkInBar, "notation above the bar cursor");
    }

    [STATestMethod]
    [TestCategory(Category.Rendering)]
    public void ScrollingKeepsTheOtherAxisAndRequestsNewPartials()
    {
        var control = CreateControl(TestScores.Tex);
        Show(control, 600, 250);
        WaitForPartials(control);
        var model = Model(control);
        var before = model.RenderedResultIds.ToList();
        Assert.IsLessThan(model.PlaceholderCount, before.Count, "only visible partials are rendered");

        var port = control.Port;
        port.ScrollToY(400, 0);
        Assert.AreEqual(400, port.ScrollY);
        port.ScrollToX(0, 0);
        Assert.AreEqual(400, port.ScrollY, "scrolling one axis keeps the other");
        Ui.PumpForms(() => model.RenderedResultIds.Except(before).Any(), "partials of the new viewport");
    }

    [STATestMethod]
    [TestCategory(Category.Rendering)]
    public void ScoreIsLaidOutBetweenThePadding()
    {
        var control = CreateControl(TestScores.Tex);
        control.Padding = new Padding(10);
        Show(control, 700, 300);
        WaitForPartials(control);
        Ui.PumpFormsFor(200);
        var model = Model(control);
        Assert.IsTrue(control.VerticalScroll.Visible);
        Assert.IsFalse(control.HorizontalScroll.Visible, $"content {model.ContentWidth} + padding in {control.ClientSize.Width}");
        Assert.AreEqual(control.ClientSize.Width - 20, (int)control.Api.Renderer.Width, 1);
    }

    [STATestMethod]
    [TestCategory(Category.Rendering)]
    public void OggVorbisBackingTrackOfGuitarPro8Plays()
    {
        var settings = ControlDefaults.CreateSettings();
        settings.Player.PlayerMode = PlayerMode.EnabledBackingTrack;
        var control = new AlphaTabControl { Settings = settings };
        var errors = new List<Exception>();
        control.Api.Error.On(e => errors.Add(e));
        control.Source = new AlphaTabSource.Bytes(File.ReadAllBytes(TestFiles.Path("guitarpro8/canon-audio-track.gp")));
        Show(control);
        Ui.PumpForms(() => errors.Count > 0 || control.State.IsReadyForPlayback, "error or readiness");
        Assert.AreEqual(0, errors.Count, errors.Count > 0 ? errors[0].ToString() : "");
        if (DirectSoundSynthDevice.EnumerateDirectSoundOutputDevices().Count == 0)
        {
            TestContext.WriteLine("no audio output device: playback not checked");
            return;
        }

        control.Api.Play();
        Ui.PumpForms(() => errors.Count > 0 || control.Api.TimePosition > 500, "the track plays", 10000);
        TestContext.WriteLine($"position after playing: {control.Api.TimePosition:0} ms");
        Assert.AreEqual(0, errors.Count, errors.Count > 0 ? errors[0].ToString() : "");
        control.Api.Pause();
    }

    [STATestMethod]
    [TestCategory(Category.Rendering)]
    public void SmoothScrollNeverVisitsOffsetZero()
    {
        var control = CreateControl(TestScores.Tex);
        Show(control, 600, 250);
        WaitForPartials(control);
        var port = control.Port;
        port.ScrollToY(100, 0);

        var offsets = new List<int>();
        port.ScrollToY(300, 300);
        Assert.IsTrue(control.IsAnimating);
        Ui.PumpForms(() =>
        {
            offsets.Add(port.ScrollY);
            return !control.IsAnimating;
        }, "animation end", 5000);
        TestContext.WriteLine($"offsets: {string.Join(", ", offsets)}");
        Assert.IsGreaterThan(2, offsets.Distinct().Count(), "animated in steps");
        Assert.IsGreaterThanOrEqualTo(100, offsets.Min());
        Assert.AreEqual(300, port.ScrollY);
    }

    [STATestMethod]
    [TestCategory(Category.Rendering)]
    public void OwnedEngineIsDestroyedOnDisposeAndInjectedEngineSurvives()
    {
        var owned = CreateControl(TestScores.Tex);
        var ownedForm = Show(owned);
        WaitForPartials(owned);
        var ownedApi = owned.Api;
        Assert.IsTrue(owned.OwnsApi);

        var injectedApi = AlphaTabControl.CreateApi(ControlDefaults.CreateSettings());
        try
        {
            var injected = new AlphaTabControl { Api = injectedApi, Source = new AlphaTabSource.Tex(TestScores.Tex) };
            var injectedForm = Show(injected);
            WaitForPartials(injected);
            Assert.IsFalse(injected.OwnsApi);

            ownedForm.Close();
            injectedForm.Close();
            Ui.PumpFormsFor(100);
            Assert.IsNull(ownedApi.Score, "owned engine destroyed");
            Assert.IsNotNull(injectedApi.Score, "injected engine kept");

            // a new host shows the kept engine without reloading
            var loads = 0;
            injectedApi.ScoreLoaded.On(_ => loads++);
            loads = 0;
            var next = new AlphaTabControl { Api = injectedApi };
            Show(next);
            Ui.PumpForms(() => ((WinFormsUiFacade)injectedApi.UiFacade).Surface.RenderSurface.RenderedResultIds.Count > 0,
                "partials in the new host");
            Assert.AreEqual(0, loads);
        }
        finally
        {
            injectedApi.Destroy();
        }
    }

    [STATestMethod]
    [TestCategory(Category.Rendering)]
    public void RecreatedControlsOfAnEngineLoadItsSourceOnce()
    {
        var api = AlphaTabControl.CreateApi(ControlDefaults.CreateSettings());
        try
        {
            var loads = 0;
            api.ScoreLoaded.On(_ => loads++);
            var model = ((WinFormsUiFacade)api.UiFacade).Surface.RenderSurface;
            for (var i = 0; i < 3; i++)
            {
                // the engine is attached before the control gets its source, as with bindings resolved one by one
                var control = new AlphaTabControl { Api = api };
                var form = Show(control);
                Ui.PumpFormsFor(100);
                control.Source = new AlphaTabSource.Tex(TestScores.Tex);
                Ui.PumpForms(() => model.RenderedResultIds.Count > 0, "rendered partials");
                form.Dispose();
                Ui.PumpFormsFor(50);
            }

            Assert.AreEqual(1, loads);
        }
        finally
        {
            api.Destroy();
        }
    }

    [STATestMethod]
    [TestCategory(Category.Rendering)]
    public void SvgEngineIsRejected()
    {
        var settings = new Settings();
        settings.Core.Engine = "svg";
        var error = Assert.ThrowsExactly<NotSupportedException>(() => AlphaTabControl.CreateApi(settings));
        Assert.AreEqual(ControlDefaults.SvgEngineMessage, error.Message);

        var control = new AlphaTabControl();
        Show(control);
        Assert.ThrowsExactly<NotSupportedException>(() => control.Settings = settings);

        var errors = new List<Exception>();
        control.Api.Error.On(e => errors.Add(e));
        control.Api.UpdateSettings(s => s.Core.Engine = "svg");
        Ui.PumpFormsFor(50);
        Assert.AreEqual(1, errors.Count);
        Assert.AreEqual(ControlDefaults.SvgEngineMessage, errors[0].Message);
    }

    [STATestMethod]
    [TestCategory(Category.Rendering)]
    public void TheStateOfACreatedEngineIsTheStateOfItsControls()
    {
        var api = AlphaTabControl.CreateApi(ControlDefaults.CreateSettings());
        try
        {
            var state = api.GetState();
            var control = new AlphaTabControl { Api = api };
            Assert.AreSame(state, control.State);
        }
        finally
        {
            api.Destroy();
        }
    }

    [STATestMethod]
    [TestCategory(Category.Rendering)]
    public void InjectedEngineMovesBetweenHosts()
    {
        var api = AlphaTabControl.CreateApi(ControlDefaults.CreateSettings());
        try
        {
            var first = new AlphaTabControl { Api = api, Source = new AlphaTabSource.Tex(TestScores.Tex) };
            var firstForm = Show(first);
            WaitForPartials(first);

            var second = new AlphaTabControl { Api = api };
            Show(second);
            var surface = ((WinFormsUiFacade)api.UiFacade).Surface;
            Assert.AreSame(second.Port, surface.Port, "the last host took the engine");

            firstForm.Dispose();
            Ui.PumpFormsFor(100);
            Assert.AreSame(second.Port, surface.Port, "the host that lost the engine does not detach the new one");
        }
        finally
        {
            api.Destroy();
        }
    }

    /// <summary>A form using its control in the constructor, as forms of the designer do.</summary>
    private sealed class PlayerForm : Form
    {
        public readonly AlphaTabControl Control = new() { Dock = DockStyle.Fill };
        public readonly ToolStripButton PlayPause = new("Play");
        public readonly List<string> ChangedOnUiThread = new();
        public readonly List<string> ChangedOffUiThread = new();
        public int ApiChanged;

        public PlayerForm(int uiThread)
        {
            ShowInTaskbar = false;
            StartPosition = FormStartPosition.Manual;
            Location = new Point(-20000, 0);
            ClientSize = new Size(900, 600);
            var toolStrip = new ToolStrip { Dock = DockStyle.Top };
            toolStrip.Items.Add(PlayPause);
            Controls.Add(Control);
            Controls.Add(toolStrip);

            Control.ApiChanged += (_, _) => ApiChanged++;
            Control.Api.UpdateSettings(s => s.Display.Scale = 0.9);
            Control.Source = new AlphaTabSource.Tex(TestScores.TwoTracks);
            PlayPause.Command = Control.State.PlayPauseCommand;
            Control.State.PropertyChanged += (_, e) =>
                (System.Threading.Thread.CurrentThread.ManagedThreadId == uiThread
                    ? ChangedOnUiThread
                    : ChangedOffUiThread).Add(e.PropertyName!);
        }
    }

    [STATestMethod]
    [TestCategory(Category.Rendering)]
    public void TheStateOfAnEngineCreatedInTheFormConstructorFollowsOnTheUiThread()
    {
        var form = new PlayerForm(System.Threading.Thread.CurrentThread.ManagedThreadId);
        _forms.Add(form);
        Assert.IsFalse(form.Control.IsHandleCreated, "the engine exists before the handle");
        Assert.AreEqual(1, form.ApiChanged);
        Assert.IsFalse(form.PlayPause.Enabled);

        form.Show();
        var state = form.Control.State;
        Ui.PumpForms(() => state.Score != null && state.IsReadyForPlayback, "score and player readiness");
        Ui.PumpForms(() => form.PlayPause.Enabled, "the command enables its button");

        Assert.AreEqual("Two", state.Score!.Title);
        CollectionAssert.Contains(form.ChangedOnUiThread, nameof(AlphaTabState.Score));
        CollectionAssert.Contains(form.ChangedOnUiThread, nameof(AlphaTabState.IsReadyForPlayback));
        CollectionAssert.AreEqual(new List<string>(), form.ChangedOffUiThread);
        Assert.AreEqual(1, form.ApiChanged);
    }

    [STATestMethod]
    [TestCategory(Category.Rendering)]
    public void ChangedEventsSupportDataBindingAndStateCommands()
    {
        var control = CreateControl(TestScores.TwoTracks);
        var tracksChanged = 0;
        var apiChanged = 0;
        control.TracksChanged += (_, _) => tracksChanged++;
        control.ApiChanged += (_, _) => apiChanged++;
        var button = new Button { Command = control.State.PlayPauseCommand };
        Show(control);
        WaitForPartials(control);
        Assert.IsGreaterThan(0, tracksChanged, "rendered tracks written back");
        Assert.AreEqual(0, control.Tracks!.Single().Index);
        Ui.PumpForms(() => button.Enabled, "command can execute once the player is ready");
        button.Dispose();
    }

    [STATestMethod]
    [TestCategory(Category.Rendering)]
    public void ClosingTheFormStopsAllAlphaTabThreads()
    {
        RunFormCycle();
        Ui.PumpFormsFor(500);
        var baseline = Ui.ThreadCount();

        for (var i = 0; i < 3; i++)
        {
            RunFormCycle();
        }

        var deadline = DateTime.UtcNow.AddSeconds(10);
        int count;
        do
        {
            Ui.PumpFormsFor(100);
            count = Ui.ThreadCount();
        } while (count > baseline + 2 && DateTime.UtcNow < deadline);

        TestContext.WriteLine($"threads: baseline={baseline} after 3 form cycles={count}");
        Assert.IsLessThanOrEqualTo(baseline + 2, count, "threads left running after closing forms");
    }

    private void RunFormCycle()
    {
        var control = CreateControl(TestScores.Tex);
        var form = Show(control);
        WaitForPartials(control);
        Ui.PumpForms(() => control.State.IsReadyForPlayback, "player ready");
        form.Close();
        form.Dispose();
        _forms.Remove(form);
        Ui.PumpFormsFor(50);
    }

    [STATestMethod]
    [TestCategory(Category.Interactive)]
    public void ClickOnAPartialReachesBeatMouseDown()
    {
        var control = CreateControl(TestScores.Tex);
        Show(control, onScreen: true);
        WaitForPartials(control);
        Beat? clicked = null;
        control.Api.BeatMouseDown.On(b => clicked = b);
        Ui.PumpForms(() => control.Api.Renderer.BoundsLookup?.IsFinished == true, "bounds");

        var beatBounds = control.Api.Renderer.BoundsLookup!.StaffSystems[0].Bars[0].Bars[0].Beats[1];
        var scale = control.DisplayScale;
        var x = control.Padding.Left + control.AutoScrollPosition.X +
                (int)((beatBounds.RealBounds.X + beatBounds.RealBounds.W / 2) * scale);
        var y = control.Padding.Top + control.AutoScrollPosition.Y +
                (int)((beatBounds.RealBounds.Y + beatBounds.RealBounds.H / 2) * scale);
        var screen = control.PointToScreen(new Point(x, y));
        Ui.Click(screen.X, screen.Y);

        Ui.PumpForms(() => clicked != null, "beatMouseDown");
        Assert.AreSame(beatBounds.Beat, clicked);
    }
}

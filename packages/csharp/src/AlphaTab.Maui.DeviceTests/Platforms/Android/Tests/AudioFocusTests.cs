using System.Threading.Tasks;
using Android.Content;
using Android.Media;
using AlphaTab.Maui.Platforms.Android;
using AlphaTab.Synth;
using Microsoft.VisualStudio.TestTools.UnitTesting;
using Application = Android.App.Application;

namespace AlphaTab.Maui.DeviceTests;

/// <summary>
/// The focus handler with the system's audio manager; focus changes and the becoming-noisy broadcast
/// (protected, apps cannot send it) are delivered by calling the listener and the receiver directly.
/// </summary>
[TestClass]
public class AudioFocusTests
{
    private int _pauses;
    private int _plays;

    private AudioFocusHandler NewHandler()
    {
        return new AudioFocusHandler(Application.Context, () => _pauses++, () => _plays++);
    }

    [TestMethod]
    public Task HoldsTheFocusOnlyWhilePlaying() => Ui.Run(() =>
    {
        var focus = NewHandler();
        focus.OnPlayerStateChanged(PlayerState.Playing);
        Assert.IsTrue(focus.HasFocus);
        Assert.IsTrue(focus.IsNoisyReceiverRegistered);
        focus.OnPlayerStateChanged(PlayerState.Paused);
        Assert.IsFalse(focus.HasFocus);
        Assert.IsFalse(focus.IsNoisyReceiverRegistered);
        Assert.AreEqual(0, _pauses);
    });

    [TestMethod]
    public Task TransientLossResumesOnGain() => Ui.Run(() =>
    {
        var focus = NewHandler();
        focus.OnPlayerStateChanged(PlayerState.Playing);
        focus.OnAudioFocusChange(AudioFocus.LossTransient);
        Assert.AreEqual(1, _pauses);
        focus.OnPlayerStateChanged(PlayerState.Paused);
        Assert.IsTrue(focus.HasFocus, "the focus is kept to be regained");
        focus.OnAudioFocusChange(AudioFocus.Gain);
        Assert.AreEqual(1, _plays);
        focus.OnPlayerStateChanged(PlayerState.Playing);
        focus.Release();
    });

    [TestMethod]
    public Task LossPausesWithoutResume() => Ui.Run(() =>
    {
        var focus = NewHandler();
        focus.OnPlayerStateChanged(PlayerState.Playing);
        focus.OnAudioFocusChange(AudioFocus.Loss);
        focus.OnPlayerStateChanged(PlayerState.Paused);
        focus.OnAudioFocusChange(AudioFocus.Gain);
        Assert.AreEqual(1, _pauses);
        Assert.AreEqual(0, _plays);
        Assert.IsFalse(focus.HasFocus);
    });

    [TestMethod]
    public Task BecomingNoisyPauses() => Ui.Run(() =>
    {
        var focus = NewHandler();
        focus.OnPlayerStateChanged(PlayerState.Playing);
        focus.OnBroadcast(new Intent(AudioManager.ActionAudioBecomingNoisy));
        Assert.AreEqual(1, _pauses);
        focus.OnPlayerStateChanged(PlayerState.Paused);
        Assert.IsFalse(focus.IsNoisyReceiverRegistered);
    });

    [TestMethod]
    public Task DisablingReleasesTheFocus() => Ui.Run(() =>
    {
        var focus = NewHandler();
        focus.OnPlayerStateChanged(PlayerState.Playing);
        focus.IsEnabled = false;
        Assert.IsFalse(focus.HasFocus);
        Assert.IsFalse(focus.IsNoisyReceiverRegistered);
        focus.IsEnabled = true;
        Assert.IsTrue(focus.HasFocus, "enabling while playing requests the focus again");
        focus.Release();
    });
}

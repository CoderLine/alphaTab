using System;
using System.IO;
using System.Threading;
using System.Threading.Tasks;
using AlphaTab.AlphaSynth.Platform;
using AlphaTab.Platform.CSharp;
using AlphaTab.Synth;

namespace AlphaTab
{
    /// <summary>
    /// The services of the API objects displayed by the WPF and WinForms controls: the embedded default sound
    /// font, DirectSound playback and the backing-track player (Ogg Vorbis and the formats of Media
    /// Foundation).
    /// </summary>
    internal abstract class WindowsPlatformFacade<TControl> : ManagedPlatformFacade<TControl>
    {
        protected WindowsPlatformFacade(Action<Action> post) : base(post)
        {
        }

        internal override bool DrawsImagesOnly => true;

        protected override Stream? OpenDefaultSoundFont()
        {
            return typeof(DirectSoundSynthDevice).Assembly.GetManifestResourceStream(
                typeof(DirectSoundSynthDevice), "default.sf3");
        }

        /// <summary>
        /// Plays through DirectSound. On machines without audio output (e.g. CI) the player runs silently
        /// in real time; a failing device reaches the <c>Error</c> event.
        /// </summary>
        protected override ISynthAudioDevice? OpenSynthAudioDevice(SpscAudioSink sink, int sampleRate)
        {
            try
            {
                if (DirectSoundSynthDevice.EnumerateDirectSoundOutputDevices().Count == 0)
                {
                    Logger.Warning("Player", "No audio output device found, playing silently");
                    return new SilentSynthDevice(sink, sampleRate);
                }

                return new DirectSoundSynthDevice(sink, sampleRate);
            }
            catch (Exception e)
            {
                PostToUi(() => Api.OnError(e));
                return null;
            }
        }

        public override IAlphaSynth? CreateBackingTrackPlayer()
        {
            return CreateBackingTrackPlayer(new NAudioBackingTrackOutput(PostToUi, e => Api.OnError(e)));
        }

        /// <summary>Relative URIs are app files, see <see cref="ResolveAsset"/>.</summary>
        protected override Func<CancellationToken, Task<Stream>>? ResolveUri(Uri uri)
        {
            return uri.IsAbsoluteUri ? base.ResolveUri(uri) : ResolveAsset(uri.OriginalString);
        }

        /// <summary>Assets are files relative to the directory of the app (<c>AppContext.BaseDirectory</c>).</summary>
        protected override Func<CancellationToken, Task<Stream>>? ResolveAsset(string path)
        {
            var file = Path.Combine(AppContext.BaseDirectory, path.TrimStart('/', '\\'));
            return _ => Task.FromResult<Stream>(File.OpenRead(file));
        }
    }
}

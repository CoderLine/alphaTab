using System.Diagnostics;
using System.Drawing;
using AlphaTab.Platform.Hosted;

namespace AlphaTab.WinForms
{
    /// <summary>
    /// The client area of the WinForms control as the root and the viewport of an API object, in device pixels:
    /// native auto-scrolling, with the score at the padding of the control. Animated scrolls advance on the animation timer of the
    /// control and end when the user scrolls.
    /// </summary>
    internal sealed class WinFormsScrollPort : IHostRoot, IScrollPort
    {
        private readonly AlphaTabControl _control;
        private readonly ScrollAnimation _x = new();
        private readonly ScrollAnimation _y = new();
        private bool _isApplying;

        public WinFormsScrollPort(AlphaTabControl control)
        {
            _control = control;
        }

        // the padding scrolls with the score: the score is laid out to fit between it
        public int ViewportWidth => System.Math.Max(0, _control.ClientSize.Width - _control.Padding.Horizontal);
        public int ViewportHeight => System.Math.Max(0, _control.ClientSize.Height - _control.Padding.Vertical);

        // AutoScrollPosition reports the offsets negated, but is set with positive ones.
        public int ScrollX => -_control.AutoScrollPosition.X;
        public int ScrollY => -_control.AutoScrollPosition.Y;

        public int ContentLeft => _control.Padding.Left;
        public int ContentTop => _control.Padding.Top;

        public bool IsAnimating => _x.IsActive || _y.IsActive;

        double IHostRoot.Width => ViewportWidth;
        double IHostRoot.Height => ViewportHeight;
        bool IHostRoot.IsVisible => ViewportWidth > 0;
        double IScrollPort.ViewportWidth => ViewportWidth;
        double IScrollPort.ViewportHeight => ViewportHeight;
        double IScrollPort.ScrollX => ScrollX;
        double IScrollPort.ScrollY => ScrollY;
        double IScrollPort.ContentLeft => ContentLeft;
        double IScrollPort.ContentTop => ContentTop;

        public void ScrollToX(double offset, double durationMs)
        {
            Scroll(_x, (int)System.Math.Round(offset), (int)durationMs, ScrollX);
        }

        public void ScrollToY(double offset, double durationMs)
        {
            Scroll(_y, (int)System.Math.Round(offset), (int)durationMs, ScrollY);
        }

        public void StopScrolling()
        {
            _x.Stop();
            _y.Stop();
        }

        /// <summary>Ends the animation of the axis the user scrolled (<c>null</c>: both).</summary>
        public void OnUserScroll(bool? horizontal)
        {
            if (_isApplying)
            {
                return;
            }

            if (horizontal != false)
            {
                _x.Stop();
            }

            if (horizontal != true)
            {
                _y.Stop();
            }
        }

        /// <summary>Scrolls to the given offsets at once.</summary>
        public void ScrollTo(int x, int y)
        {
            _isApplying = true;
            try
            {
                _control.AutoScrollPosition = new Point(System.Math.Max(0, x), System.Math.Max(0, y));
            }
            finally
            {
                _isApplying = false;
            }

            _control.OnViewportChanged();
        }

        /// <summary>Advances the animations to <paramref name="timestamp"/>.</summary>
        public void Step(long timestamp)
        {
            if (!IsAnimating)
            {
                return;
            }

            var x = _x.IsActive ? (int)System.Math.Round(_x.Step(timestamp)) : ScrollX;
            var y = _y.IsActive ? (int)System.Math.Round(_y.Step(timestamp)) : ScrollY;
            ScrollTo(x, y);
        }

        private void Scroll(ScrollAnimation axis, int target, int durationMs, int current)
        {
            // a tween shorter than 10 ms shows no motion
            if (durationMs < 10)
            {
                axis.Stop();
                if (ReferenceEquals(axis, _x))
                {
                    ScrollTo(target, ScrollY);
                }
                else
                {
                    ScrollTo(ScrollX, target);
                }
            }
            else
            {
                axis.Start(current, target, durationMs);
                Step(Stopwatch.GetTimestamp());
                _control.StartAnimation();
            }
        }
    }
}

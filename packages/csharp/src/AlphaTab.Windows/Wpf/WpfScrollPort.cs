using System;
using System.Diagnostics;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using AlphaTab.Platform.CSharp;
using AlphaTab.Platform.Hosted;

namespace AlphaTab.Wpf
{
    /// <summary>
    /// The <see cref="ScrollViewer"/> of the WPF control as the viewport of an API object, in device independent
    /// pixels. The score is laid out for the width of the viewport. Animated scrolls run
    /// on every frame (<see cref="CompositionTarget.Rendering"/>) from the current offset and end when the
    /// user scrolls.
    /// </summary>
    internal sealed class WpfScrollPort : IScrollPort
    {
        private readonly ScrollViewer _scrollViewer;
        private readonly FrameworkElement _content;
        private readonly ScrollAnimation _x = new();
        private readonly ScrollAnimation _y = new();
        private bool _isRendering;

        public WpfScrollPort(ScrollViewer scrollViewer, FrameworkElement content)
        {
            _scrollViewer = scrollViewer;
            _content = content;
        }

        public double CoordinateScale => 1;
        public double ViewportWidth => OrZero(_scrollViewer.ViewportWidth);
        public double ViewportHeight => OrZero(_scrollViewer.ViewportHeight);
        public double ScrollX => _scrollViewer.HorizontalOffset;
        public double ScrollY => _scrollViewer.VerticalOffset;
        public double ContentLeft => ContentOrigin().X + _scrollViewer.HorizontalOffset;
        public double ContentTop => ContentOrigin().Y + _scrollViewer.VerticalOffset;

        /// <summary>Whether an animated scroll runs.</summary>
        internal bool IsAnimating => _x.IsActive || _y.IsActive;

        // the viewport of a scroll viewer which was never measured is NaN
        private static double OrZero(double dip)
        {
            return double.IsNaN(dip) ? 0 : dip;
        }

        /// <summary>The position of the score in the viewport (device independent pixels).</summary>
        private Point ContentOrigin()
        {
            var viewport = _scrollViewer.Template?.FindName("PART_ScrollContentPresenter", _scrollViewer) as UIElement
                           ?? _scrollViewer;
            return _content.IsDescendantOf(viewport) ? _content.TranslatePoint(new Point(), viewport) : new Point();
        }

        public void ScrollToX(double offset, double durationMs)
        {
            Scroll(_x, System.Math.Round(offset), durationMs, _scrollViewer.HorizontalOffset);
        }

        public void ScrollToY(double offset, double durationMs)
        {
            Scroll(_y, System.Math.Round(offset), durationMs, _scrollViewer.VerticalOffset);
        }

        public void StopScrolling()
        {
            _x.Stop();
            _y.Stop();
            UpdateRendering();
        }

        /// <summary>Ends the animation of an axis the user scrolled; called on every scroll change.</summary>
        public void OnScrollChanged(ScrollChangedEventArgs e)
        {
            if (_x.IsActive && e.HorizontalChange != 0 && System.Math.Abs(e.HorizontalOffset - _x.Applied) > 1)
            {
                _x.Stop();
            }

            if (_y.IsActive && e.VerticalChange != 0 && System.Math.Abs(e.VerticalOffset - _y.Applied) > 1)
            {
                _y.Stop();
            }

            UpdateRendering();
        }

        private void Scroll(ScrollAnimation axis, double target, double durationMs, double current)
        {
            if (!axis.Start(current, target, durationMs))
            {
                Apply(axis, target);
            }

            UpdateRendering();
        }

        private void Apply(ScrollAnimation axis, double offset)
        {
            if (ReferenceEquals(axis, _x))
            {
                _scrollViewer.ScrollToHorizontalOffset(offset);
            }
            else
            {
                _scrollViewer.ScrollToVerticalOffset(offset);
            }
        }

        private void UpdateRendering()
        {
            var animating = IsAnimating;
            if (animating == _isRendering)
            {
                return;
            }

            _isRendering = animating;
            if (animating)
            {
                CompositionTarget.Rendering += OnRendering;
            }
            else
            {
                CompositionTarget.Rendering -= OnRendering;
            }
        }

        private void OnRendering(object? sender, EventArgs e)
        {
            var now = Stopwatch.GetTimestamp();
            if (_x.IsActive)
            {
                Apply(_x, _x.Step(now));
            }

            if (_y.IsActive)
            {
                Apply(_y, _y.Step(now));
            }

            UpdateRendering();
        }
    }
}

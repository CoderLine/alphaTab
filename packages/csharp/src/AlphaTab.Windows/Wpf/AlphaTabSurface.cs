using System.Collections.Generic;
using System.Linq;
using System.Windows;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using AlphaTab.Platform.Hosted;
using AlphaTab.Rendering.Utils;

namespace AlphaTab.Wpf
{
    /// <summary>
    /// The element of the <see cref="AlphaTab"/> template drawing the rendered partials: one
    /// <see cref="DrawingVisual"/> per placeholder, at the size of the whole score. Its top left corner
    /// is the origin of the score, so mouse positions relative to it are score positions.
    /// </summary>
    /// <since>1.10.0</since>
    public sealed class AlphaTabSurface : FrameworkElement
    {
        private readonly VisualCollection _visuals;
        private readonly List<Placeholder> _placeholders = new();
        private readonly Bounds _bounds = new();
        private Size _size;

        /// <summary>Initializes a new instance of the <see cref="AlphaTabSurface"/> class.</summary>
        public AlphaTabSurface()
        {
            _visuals = new VisualCollection(this);
            RenderOptions.SetBitmapScalingMode(this, BitmapScalingMode.NearestNeighbor);
        }

        /// <summary>The partials drawn, in layout order.</summary>
        internal IReadOnlyList<object> Images =>
            _placeholders.Where(p => p.Image != null).Select(p => (object)p.Image!).ToList();

        /// <summary>
        /// Shows all placeholders of <paramref name="model"/>; positions in device pixels are converted with
        /// <paramref name="scale"/>.
        /// </summary>
        internal void Update(RenderSurfaceModel model, double scale)
        {
            UpdateSize(model, scale);
            var count = (int)model.Count;
            RemoveFrom(count);
            for (var i = 0; i < count; i++)
            {
                Show(model, i, scale);
            }
        }

        /// <summary>Applies one change of <paramref name="model"/>, see <see cref="Update(RenderSurfaceModel, double)"/>.</summary>
        internal void Update(RenderSurfaceModel model, double scale, RenderSurfaceChange change, int index)
        {
            switch (change)
            {
                case RenderSurfaceChange.ContentSize:
                case RenderSurfaceChange.LayoutFinished:
                    UpdateSize(model, scale);
                    break;
                case RenderSurfaceChange.Cleared:
                    RemoveFrom(index);
                    break;
                default:
                    Show(model, index, scale);
                    break;
            }
        }

        /// <summary>Removes all images.</summary>
        internal void Clear()
        {
            RemoveFrom(0);
            if (_size != default)
            {
                _size = default;
                InvalidateMeasure();
            }
        }

        private void UpdateSize(RenderSurfaceModel model, double scale)
        {
            var size = new Size(model.ContentWidth / scale, model.ContentHeight / scale);
            if (size != _size)
            {
                _size = size;
                InvalidateMeasure();
            }
        }

        private void Show(RenderSurfaceModel model, int index, double scale)
        {
            while (_placeholders.Count <= index)
            {
                var placeholder = new Placeholder();
                _placeholders.Add(placeholder);
                _visuals.Add(placeholder.Visual);
            }

            _placeholders[index].Show(model.ImageAt(index) as BitmapSource, model.BoundsInto(index, _bounds), scale);
        }

        private void RemoveFrom(int count)
        {
            if (_placeholders.Count > count)
            {
                _placeholders.RemoveRange(count, _placeholders.Count - count);
                _visuals.RemoveRange(count, _visuals.Count - count);
            }
        }

        /// <summary>The visual drawing the image of one placeholder; empty without image.</summary>
        private sealed class Placeholder
        {
            private Rect _bounds;

            public BitmapSource? Image { get; private set; }
            public DrawingVisual Visual { get; } = new();

            public void Show(BitmapSource? image, Bounds bounds, double scale)
            {
                var rect = new Rect(bounds.X / scale, bounds.Y / scale, bounds.W / scale, bounds.H / scale);
                if (ReferenceEquals(image, Image) && rect == _bounds)
                {
                    return;
                }

                Image = image;
                _bounds = rect;
                using var dc = Visual.RenderOpen();
                if (image == null)
                {
                    return;
                }

                // a stale image keeps its pixel size and is cut to the placeholder
                dc.PushClip(new RectangleGeometry(rect));
                // whole device pixels at the native size of the bitmap: no resampling
                dc.DrawImage(image, new Rect(
                    System.Math.Round(bounds.X) / scale,
                    System.Math.Round(bounds.Y) / scale,
                    image.PixelWidth / scale,
                    image.PixelHeight / scale));
                dc.Pop();
            }
        }

        /// <inheritdoc />
        protected override int VisualChildrenCount => _visuals.Count;

        /// <inheritdoc />
        protected override Visual GetVisualChild(int index)
        {
            return _visuals[index];
        }

        /// <inheritdoc />
        protected override Size MeasureOverride(Size availableSize)
        {
            return _size;
        }

        /// <inheritdoc />
        protected override HitTestResult? HitTestCore(PointHitTestParameters hitTestParameters)
        {
            var p = hitTestParameters.HitPoint;
            return p.X >= 0 && p.Y >= 0 && p.X < RenderSize.Width && p.Y < RenderSize.Height
                ? new PointHitTestResult(this, p)
                : null;
        }
    }
}

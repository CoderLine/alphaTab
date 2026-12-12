using System;
using System.Collections.Generic;
using System.Windows;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using AlphaTab.Platform.Hosted;
using AlphaTab.Rendering.Utils;

namespace AlphaTab.Wpf
{
    /// <summary>
    /// The element of the <see cref="AlphaTab"/> template drawing the rendered partials: one
    /// <see cref="DrawingVisual"/> per placeholder showing an image, at the size of the whole score. Its top left corner
    /// is the origin of the score, so mouse positions relative to it are score positions.
    /// </summary>
    /// <since>1.10.0</since>
    public sealed class AlphaTabSurface : FrameworkElement
    {
        private readonly VisualCollection _visuals;
        private readonly List<Placeholder> _placeholders = new();
        private readonly List<object> _images = new();
        private Size _size;

        /// <summary>Initializes a new instance of the <see cref="AlphaTabSurface"/> class.</summary>
        public AlphaTabSurface()
        {
            _visuals = new VisualCollection(this);
            RenderOptions.SetBitmapScalingMode(this, BitmapScalingMode.NearestNeighbor);
        }

        /// <summary>The partials drawn, in layout order.</summary>
        internal IReadOnlyList<object> Images => _images;

        /// <summary>
        /// Shows the images of <paramref name="model"/>, one visual per placeholder index; positions in device
        /// pixels are converted with <paramref name="scale"/>.
        /// </summary>
        internal void Update(RenderSurfaceModel model, double scale)
        {
            var size = new Size(model.ContentWidth / scale, model.ContentHeight / scale);
            if (size != _size)
            {
                _size = size;
                InvalidateMeasure();
            }

            var count = (int)model.Count;
            var changed = count != _placeholders.Count;
            while (_placeholders.Count > count)
            {
                _placeholders.RemoveAt(_placeholders.Count - 1);
            }

            for (var i = 0; i < count; i++)
            {
                var image = model.ImageAt(i) as BitmapSource;
                var bounds = model.BoundsAt(i);
                if (i == _placeholders.Count)
                {
                    _placeholders.Add(new Placeholder());
                }

                if (_placeholders[i].Show(image, bounds, scale))
                {
                    changed = true;
                }
            }

            if (!changed)
            {
                return;
            }

            _images.Clear();
            _visuals.Clear();
            foreach (var p in _placeholders)
            {
                if (p.Visual != null)
                {
                    _images.Add(p.Image!);
                    _visuals.Add(p.Visual);
                }
            }
        }

        /// <summary>Removes all images.</summary>
        internal void Clear()
        {
            _placeholders.Clear();
            _images.Clear();
            _visuals.Clear();
            if (_size != default)
            {
                _size = default;
                InvalidateMeasure();
            }
        }

        /// <summary>The visual drawing the image of one placeholder.</summary>
        private sealed class Placeholder
        {
            private Rect _bounds;

            public BitmapSource? Image { get; private set; }
            public DrawingVisual? Visual { get; private set; }

            /// <returns>Whether the visual changed.</returns>
            public bool Show(BitmapSource? image, Bounds bounds, double scale)
            {
                var rect = new Rect(bounds.X / scale, bounds.Y / scale, bounds.W / scale, bounds.H / scale);
                if (ReferenceEquals(image, Image) && rect == _bounds)
                {
                    return false;
                }

                Image = image;
                _bounds = rect;
                Visual = image == null ? null : CreateVisual(image, bounds, rect, scale);
                return true;
            }

            private static DrawingVisual CreateVisual(BitmapSource image, Bounds bounds, Rect clip, double scale)
            {
                var visual = new DrawingVisual();
                using var dc = visual.RenderOpen();
                // a stale image keeps its pixel size and is cut to the placeholder
                dc.PushClip(new RectangleGeometry(clip));
                // whole device pixels at the native size of the bitmap: no resampling
                dc.DrawImage(image, new Rect(
                    System.Math.Round(bounds.X) / scale,
                    System.Math.Round(bounds.Y) / scale,
                    image.PixelWidth / scale,
                    image.PixelHeight / scale));
                dc.Pop();
                return visual;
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

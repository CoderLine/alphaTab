using System;
using System.Collections.Generic;
using System.Windows;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using AlphaTab.Platform.CSharp;

namespace AlphaTab.Wpf
{
    /// <summary>
    /// The element of the <see cref="AlphaTab"/> template drawing the rendered partials: one
    /// <see cref="DrawingVisual"/> per partial in view, at the size of the whole score. Its top left corner
    /// is the origin of the score, so mouse positions relative to it are score positions.
    /// </summary>
    /// <since>1.10.0</since>
    public sealed class AlphaTabSurface : FrameworkElement
    {
        private readonly VisualCollection _visuals;
        private readonly List<object> _images = new();
        private Dictionary<object, DrawingVisual> _visualOf = new();
        private Size _size;

        /// <summary>Initializes a new instance of the <see cref="AlphaTabSurface"/> class.</summary>
        public AlphaTabSurface()
        {
            _visuals = new VisualCollection(this);
            RenderOptions.SetBitmapScalingMode(this, BitmapScalingMode.NearestNeighbor);
        }

        /// <summary>The partials drawn, in layout order.</summary>
        internal IReadOnlyList<object> Images => _images;

        /// <summary>Shows the images of <paramref name="model"/>; positions are converted with <paramref name="scale"/>.</summary>
        internal void Update(RenderSurfaceModel model, double scale)
        {
            var size = new Size(model.ContentWidth / scale, model.ContentHeight / scale);
            if (size != _size)
            {
                _size = size;
                InvalidateMeasure();
            }

            var previous = _visualOf;
            var current = new Dictionary<object, DrawingVisual>();
            var changed = false;
            var index = 0;
            model.ForEachVisibleImage((image, rect) =>
            {
                if (!previous.TryGetValue(image, out var visual))
                {
                    visual = CreateVisual((BitmapSource)image, rect, scale);
                }

                current[image] = visual;
                changed = changed || index >= _images.Count || !ReferenceEquals(_images[index], image);
                index++;
            });

            if (!changed && index == _images.Count)
            {
                _visualOf = current;
                return;
            }

            _visualOf = current;
            _images.Clear();
            _visuals.Clear();
            model.ForEachVisibleImage((image, _) =>
            {
                _images.Add(image);
                _visuals.Add(current[image]);
            });
        }

        /// <summary>Removes all images.</summary>
        internal void Clear()
        {
            _visualOf.Clear();
            _images.Clear();
            _visuals.Clear();
            if (_size != default)
            {
                _size = default;
                InvalidateMeasure();
            }
        }

        private static DrawingVisual CreateVisual(BitmapSource image, ContentRect rect, double scale)
        {
            var visual = new DrawingVisual();
            using var dc = visual.RenderOpen();
            // whole device pixels at the native size of the bitmap: no resampling
            dc.DrawImage(image, new Rect(
                System.Math.Round(rect.Left) / scale,
                System.Math.Round(rect.Top) / scale,
                image.PixelWidth / scale,
                image.PixelHeight / scale));
            return visual;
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

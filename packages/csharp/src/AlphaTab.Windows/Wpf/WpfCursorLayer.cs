using System;
using System.Collections.Generic;
using System.Linq;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Data;
using System.Windows.Media;
using System.Windows.Media.Animation;
using System.Windows.Shapes;
using AlphaTab.Platform.CSharp;

namespace AlphaTab.Wpf
{
    /// <summary>
    /// Draws the <see cref="CursorModel"/> into the cursor layer of the WPF control. The beat cursor moves
    /// through a linear animation of its <see cref="TranslateTransform"/>, so no layout runs per frame.
    /// </summary>
    internal sealed class WpfCursorLayer
    {
        private readonly Canvas _canvas;
        private readonly AlphaTab _control;
        private readonly Rectangle _barCursor;
        private readonly Rectangle _beatCursor;
        private readonly TranslateTransform _beatCursorX = new();
        private readonly List<Rectangle> _selection = new();
        private ContentRect[] _shownSelection = Array.Empty<ContentRect>();
        private (float Start, float Target, TimeSpan Begin, TimeSpan Duration, float Width)? _shownBeat;

        public WpfCursorLayer(Canvas canvas, AlphaTab control)
        {
            _canvas = canvas;
            _control = control;
            _barCursor = CreateRectangle(nameof(AlphaTab.BarCursorFill));
            _beatCursor = CreateRectangle(nameof(AlphaTab.BeatCursorFill));
            _beatCursor.RenderTransform = _beatCursorX;
            canvas.Children.Add(_barCursor);
            canvas.Children.Add(_beatCursor);
            canvas.Visibility = Visibility.Collapsed;
        }

        public Canvas Canvas => _canvas;

        /// <summary>The selection blocks shown, in content space.</summary>
        internal IReadOnlyList<ContentRect> ShownSelection => _shownSelection;

        private Rectangle CreateRectangle(string fillProperty)
        {
            var rectangle = new Rectangle { IsHitTestVisible = false, Visibility = Visibility.Collapsed };
            rectangle.SetBinding(Shape.FillProperty, new Binding(fillProperty) { Source = _control });
            return rectangle;
        }

        public void Update(CursorModel cursors, double scale)
        {
            _canvas.Visibility = cursors.IsVisible ? Visibility.Visible : Visibility.Collapsed;
            UpdateSelection(cursors.Selection, scale);

            if (cursors.BarCursor is { } bar)
            {
                Place(_barCursor, bar.Left, bar.Top, bar.Width, bar.Height, scale);
                _barCursor.Visibility = Visibility.Visible;
            }
            else
            {
                _barCursor.Visibility = Visibility.Collapsed;
            }

            if (!cursors.HasBeatCursor)
            {
                _beatCursor.Visibility = Visibility.Collapsed;
                _shownBeat = null;
                return;
            }

            var width = cursors.BeatCursorWidth;
            Place(_beatCursor, 0, cursors.BeatCursorTop, width, cursors.BeatCursorBottom - cursors.BeatCursorTop,
                scale);
            _beatCursor.Visibility = Visibility.Visible;

            var beat = (cursors.BeatCursorStartX, cursors.BeatCursorTargetX, cursors.BeatCursorTransitionStart,
                cursors.BeatCursorTransitionDuration, width);
            if (_shownBeat == beat)
            {
                return;
            }

            _shownBeat = beat;
            var target = (cursors.BeatCursorTargetX - width / 2) / scale;
            var remaining = cursors.BeatCursorTransitionStart + cursors.BeatCursorTransitionDuration -
                            cursors.CurrentTime;
            if (cursors.BeatCursorTransitionDuration > TimeSpan.Zero && remaining > TimeSpan.Zero)
            {
                _beatCursorX.BeginAnimation(TranslateTransform.XProperty,
                    new DoubleAnimation(target, new Duration(remaining)), HandoffBehavior.SnapshotAndReplace);
            }
            else
            {
                _beatCursorX.BeginAnimation(TranslateTransform.XProperty, null);
                _beatCursorX.X = target;
            }
        }

        public void Clear()
        {
            _canvas.Visibility = Visibility.Collapsed;
            _beatCursorX.BeginAnimation(TranslateTransform.XProperty, null);
            _shownBeat = null;
            UpdateSelection(Array.Empty<ContentRect>(), 1);
        }

        private void UpdateSelection(IReadOnlyList<ContentRect> selection, double scale)
        {
            if (selection.SequenceEqual(_shownSelection))
            {
                return;
            }

            _shownSelection = selection.ToArray();
            foreach (var r in _selection)
            {
                _canvas.Children.Remove(r);
            }

            _selection.Clear();
            for (var i = 0; i < _shownSelection.Length; i++)
            {
                var block = _shownSelection[i];
                var rectangle = CreateRectangle(nameof(AlphaTab.SelectionFill));
                Place(rectangle, block.Left, block.Top, block.Width, block.Height, scale);
                rectangle.Visibility = Visibility.Visible;
                _selection.Add(rectangle);
                // below the bar and beat cursor
                _canvas.Children.Insert(i, rectangle);
            }
        }

        private static void Place(FrameworkElement element, double x, double y, double w, double h, double scale)
        {
            Canvas.SetLeft(element, x / scale);
            Canvas.SetTop(element, y / scale);
            element.Width = System.Math.Max(0, w / scale);
            element.Height = System.Math.Max(0, h / scale);
        }
    }
}

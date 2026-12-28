using System;
using System.Collections.Generic;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Data;
using System.Windows.Media;
using System.Windows.Media.Animation;
using System.Windows.Shapes;
using AlphaTab.Platform.Hosted;
using AlphaTab.Rendering.Utils;

namespace AlphaTab.Wpf
{
    /// <summary>
    /// Draws the <see cref="CursorModel"/> into the cursor layer of the WPF control. The beat cursor moves
    /// through a linear animation of its <see cref="TranslateTransform"/> from the start to the target of the
    /// transition, so no layout runs per frame.
    /// </summary>
    internal sealed class WpfCursorLayer
    {
        private readonly Canvas _canvas;
        private readonly AlphaTab _control;
        private readonly Rectangle _barCursor;
        private readonly Rectangle _beatCursor;
        private readonly TranslateTransform _beatCursorX = new();
        private readonly List<Rectangle> _selection = new();
        private readonly List<Rect> _shownSelection = new();
        private readonly Bounds _bounds = new();
        private (double Start, double Target, double Begin, double Duration, double Width)? _shownBeat;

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

        /// <summary>The selection blocks shown, in device independent pixels of the score.</summary>
        internal IReadOnlyList<Rect> ShownSelection => _shownSelection;

        private Rectangle CreateRectangle(string fillProperty)
        {
            var rectangle = new Rectangle { IsHitTestVisible = false, Visibility = Visibility.Collapsed };
            rectangle.SetBinding(Shape.FillProperty, new Binding(fillProperty) { Source = _control });
            return rectangle;
        }

        /// <summary>Draws the whole state of <paramref name="cursors"/>.</summary>
        public void Update(CursorModel cursors)
        {
            _canvas.Visibility = cursors.IsVisible ? Visibility.Visible : Visibility.Collapsed;
            ClearSelection();
            for (var i = 0; i < (int)cursors.SelectionCount; i++)
            {
                AddSelection(cursors, i);
            }

            UpdateBar(cursors);
            UpdateBeat(cursors);
        }

        /// <summary>Draws one change of <paramref name="cursors"/>.</summary>
        public void Update(CursorModel cursors, CursorModelChange change)
        {
            switch (change)
            {
                case CursorModelChange.BarCursorPlaced:
                    UpdateBar(cursors);
                    break;
                case CursorModelChange.BeatCursorPlaced:
                case CursorModelChange.BeatCursorTransition:
                case CursorModelChange.BeatCursorStopped:
                    UpdateBeat(cursors);
                    break;
                case CursorModelChange.SelectionCleared:
                    ClearSelection();
                    break;
                case CursorModelChange.SelectionAdded:
                    AddSelection(cursors, (int)cursors.SelectionCount - 1);
                    break;
                default:
                    Update(cursors);
                    break;
            }
        }

        private void UpdateBar(CursorModel cursors)
        {
            if (cursors.BarCursorInto(_bounds))
            {
                Place(_barCursor, _bounds.X, _bounds.Y, _bounds.W, _bounds.H);
                _barCursor.Visibility = Visibility.Visible;
            }
            else
            {
                _barCursor.Visibility = Visibility.Collapsed;
            }
        }

        private void UpdateBeat(CursorModel cursors)
        {
            var now = cursors.CurrentTime;
            if (!cursors.PaintedBeatCursorInto(_bounds, now))
            {
                _beatCursor.Visibility = Visibility.Collapsed;
                _shownBeat = null;
                return;
            }

            var width = _bounds.W;
            Place(_beatCursor, 0, _bounds.Y, width, _bounds.H);
            _beatCursor.Visibility = Visibility.Visible;

            var beat = (cursors.BeatCursorStartX, cursors.BeatCursorTargetX, cursors.BeatCursorTransitionStart,
                cursors.BeatCursorTransitionDuration, width);
            if (_shownBeat == beat)
            {
                return;
            }

            _shownBeat = beat;
            var start = _bounds.X;
            var end = cursors.BeatCursorTransitionStart + cursors.BeatCursorTransitionDuration;
            if (cursors.BeatCursorTransitionDuration > 0 && end > now)
            {
                cursors.PaintedBeatCursorInto(_bounds, end);
                _beatCursorX.BeginAnimation(TranslateTransform.XProperty,
                    new DoubleAnimation(start, _bounds.X, new Duration(TimeSpan.FromMilliseconds(end - now))),
                    HandoffBehavior.SnapshotAndReplace);
            }
            else
            {
                _beatCursorX.BeginAnimation(TranslateTransform.XProperty, null);
                _beatCursorX.X = start;
            }
        }

        public void Clear()
        {
            _canvas.Visibility = Visibility.Collapsed;
            _beatCursorX.BeginAnimation(TranslateTransform.XProperty, null);
            _shownBeat = null;
            ClearSelection();
        }

        private void ClearSelection()
        {
            if (_selection.Count == 0)
            {
                return;
            }

            _canvas.Children.RemoveRange(0, _selection.Count);
            _selection.Clear();
            _shownSelection.Clear();
        }

        private void AddSelection(CursorModel cursors, int index)
        {
            var b = cursors.SelectionInto(index, _bounds);
            var block = new Rect(b.X, b.Y, System.Math.Max(0, b.W), System.Math.Max(0, b.H));
            var rectangle = CreateRectangle(nameof(AlphaTab.SelectionFill));
            Place(rectangle, block.X, block.Y, block.Width, block.Height);
            rectangle.Visibility = Visibility.Visible;
            // below the bar and beat cursor
            _canvas.Children.Insert(_selection.Count, rectangle);
            _selection.Add(rectangle);
            _shownSelection.Add(block);
        }

        private static void Place(FrameworkElement element, double x, double y, double w, double h)
        {
            Canvas.SetLeft(element, x);
            Canvas.SetTop(element, y);
            element.Width = System.Math.Max(0, w);
            element.Height = System.Math.Max(0, h);
        }
    }
}

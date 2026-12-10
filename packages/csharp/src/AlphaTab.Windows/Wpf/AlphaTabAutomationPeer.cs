using System.Collections.Generic;
using System.Windows.Automation.Peers;

namespace AlphaTab.Wpf
{
    /// <summary>
    /// Exposes the control as a document named after the displayed song ("Title – Artist"), scrolled
    /// through its scroll viewer.
    /// </summary>
    internal sealed class AlphaTabAutomationPeer : FrameworkElementAutomationPeer
    {
        public AlphaTabAutomationPeer(AlphaTab owner) : base(owner)
        {
        }

        private AlphaTab Control => (AlphaTab)Owner;

        protected override AutomationControlType GetAutomationControlTypeCore()
        {
            return AutomationControlType.Document;
        }

        protected override string GetClassNameCore()
        {
            return nameof(AlphaTab);
        }

        protected override string GetNameCore()
        {
            var name = base.GetNameCore();
            if (!string.IsNullOrEmpty(name))
            {
                return name;
            }

            var score = Control.Api?.Score;
            if (score == null)
            {
                return string.Empty;
            }

            return string.IsNullOrEmpty(score.Artist) ? score.Title : $"{score.Title} – {score.Artist}";
        }

        protected override List<AutomationPeer>? GetChildrenCore()
        {
            return null;
        }

        public override object? GetPattern(PatternInterface patternInterface)
        {
            if (patternInterface == PatternInterface.Scroll && Control.ScrollViewerPartElement is { } scrollViewer)
            {
                return CreatePeerForElement(scrollViewer)?.GetPattern(patternInterface);
            }

            return base.GetPattern(patternInterface);
        }
    }
}

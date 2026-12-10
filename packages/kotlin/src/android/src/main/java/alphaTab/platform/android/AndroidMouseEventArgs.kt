package alphaTab.platform.android

import alphaTab.platform.IContainer
import alphaTab.platform.IMouseEventArgs

/** A finger event at a content position given by the host (alphaTab units). */
internal class AndroidMouseEventArgs(
    private val _x: Double,
    private val _y: Double,
    private val _surface: AlphaTabSurface
) : IMouseEventArgs {
    private var _defaultPrevented = false
    val defaultPrevented: Boolean get() = _defaultPrevented

    override val isLeftMouseButton: Boolean
        get() = true

    override fun getX(relativeTo: IContainer): Double {
        val root = _surface.rootContainer
        return if (relativeTo === root) _x + root.contentLeft - root.scrollLeft else _x
    }

    override fun getY(relativeTo: IContainer): Double {
        val root = _surface.rootContainer
        return if (relativeTo === root) _y + root.contentTop - root.scrollTop else _y
    }

    override fun preventDefault() {
        _defaultPrevented = true
    }
}

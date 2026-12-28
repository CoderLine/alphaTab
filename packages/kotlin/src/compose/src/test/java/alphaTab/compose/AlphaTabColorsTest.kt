package alphaTab.compose

import androidx.compose.ui.graphics.Color
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Test

class AlphaTabColorsTest {
    @Test
    fun defaultsMatchTheWebAndTheView() {
        val colors = AlphaTabDefaults.colors()
        // rgba(255, 242, 0, 0.25), rgba(64, 64, 255, 0.75), rgba(64, 64, 255, 0.1) of the web CSS
        assertEquals(Color(0x40FFF200), colors.barCursor)
        assertEquals(Color(0xBF4040FF), colors.beatCursor)
        assertEquals(Color(0x194040FF), colors.selection)
    }

    @Test
    fun colorsCompareByValue() {
        assertEquals(AlphaTabDefaults.colors(), AlphaTabDefaults.colors())
        val red = AlphaTabDefaults.colors(beatCursor = Color.Red)
        assertEquals(red, AlphaTabDefaults.colors().copy(beatCursor = Color.Red))
        assertNotEquals(AlphaTabDefaults.colors(), red)
    }
}

package alphaTab

import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.buffer
import kotlinx.coroutines.flow.callbackFlow

/**
 * A cold flow of the values of this event: collecting it registers a listener, cancelling the
 * collection removes it again. Events which replay their last value to new listeners (like
 * `scoreLoaded`) emit that value first.
 *
 * Collect it on the main thread, where alphaTab raises its events. No value is dropped; apply
 * `conflate()` for frequent events like `playerPositionChanged` when only the latest value
 * matters.
 * @since 1.10.0
 */
public fun <T> IEventEmitterOfT<T>.asFlow(): Flow<T> = callbackFlow {
    val off = on { trySend(it) }
    awaitClose { off() }
}.buffer(Channel.UNLIMITED)

/**
 * A cold flow emitting [Unit] for every occurrence of this event, see [IEventEmitterOfT.asFlow].
 * @since 1.10.0
 */
public fun IEventEmitter.asFlow(): Flow<Unit> = callbackFlow {
    val off = on { trySend(Unit) }
    awaitClose { off() }
}.buffer(Channel.UNLIMITED)

/**
 * Changes the settings and applies them: runs [block] on [AlphaTabApiBase.settings], then calls
 * [AlphaTabApiBase.updateSettings] and [AlphaTabApiBase.render] once.
 *
 * ```kotlin
 * api.updateSettings {
 *     display.scale = 1.2
 *     display.layoutMode = LayoutMode.Horizontal
 * }
 * ```
 * @since 1.10.0
 */
public inline fun AlphaTabApiBase<*>.updateSettings(block: Settings.() -> Unit) {
    settings.block()
    updateSettings()
    render()
}

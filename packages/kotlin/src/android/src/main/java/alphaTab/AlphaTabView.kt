package alphaTab

import alphaTab.collections.DoubleList
import alphaTab.model.Track
import alphaTab.platform.android.AlphaTabEngineHolder
import alphaTab.platform.android.AlphaTabScrollSurface
import alphaTab.platform.android.AndroidEnvironment
import alphaTab.platform.android.AndroidPlatformFacade
import alphaTab.platform.shim.PlatformBinding
import android.app.Activity
import android.content.Context
import android.content.ContextWrapper
import android.graphics.Color
import android.os.Parcel
import android.os.Parcelable
import android.util.AttributeSet
import android.view.View
import android.widget.RelativeLayout
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.findViewTreeLifecycleOwner
import androidx.lifecycle.findViewTreeViewModelStoreOwner
import net.alphatab.R

/**
 * The Android view displaying alphaTab: a scrollable score with playback cursors, seek by tap and
 * playback range selection by long press and drag.
 *
 * The engine behind [api] outlives the view instance. It is resolved on first use:
 * 1. an engine set as [api] (created with [createApi]) is used as is and never destroyed by the
 *    view;
 * 2. otherwise, if the view has an id and a `ViewModelStoreOwner` (an activity or fragment), the
 *    engine is kept in a `ViewModel` of that owner, survives configuration changes and is
 *    destroyed when the owner is finally destroyed;
 * 3. otherwise the view creates its own engine and destroys it on `ON_DESTROY` of its
 *    `LifecycleOwner`.
 *
 * Detaching the view from the window only detaches it from the engine; playback continues and a
 * view attaching to the same engine later shows the score without reloading it.
 *
 * The score is set through [source] and [trackSelection] (in XML through the `alphaTabFile`,
 * `alphaTabTex` and `alphaTabTrackSelection` attributes), or through [tracks]. [state] provides the
 * observable state of the engine.
 *
 * The view state (scroll offsets, tracks, playback position, range, looping, speed and the score
 * source while the view displays the score of a URL, asset or alphaTex [source]) is saved with
 * the instance state and restored after a process death, for an engine set as [api] only the scroll
 * offsets. Playback never resumes automatically.
 */
public class AlphaTabView : RelativeLayout {
    private var _api: AlphaTabApiBase<AlphaTabView>? = null
    private var _ownsApi = false
    private var _holder: AlphaTabEngineHolder? = null
    private var _isCreatedHere = false
    private var _lifecycle: Lifecycle? = null
    private val _scrollSurface: AlphaTabScrollSurface

    private var _source: AlphaTabSource? = null
    private var _trackSelection: TrackSelection? = null
    private var _handleAudioFocus: Boolean? = null
    private var _pendingRestore: SavedState? = null

    private var _tracks: Iterable<Track>? = null

    /**
     * The score to display. A new source is loaded and its [trackSelection] rendered; a source
     * equal to the one of the displayed score does nothing, and `null` keeps the displayed score.
     * Both are applied together once the current main-thread message is handled. URLs and assets
     * are read and parsed off the main thread; failures reach the `error` event of [api].
     * @since 1.10.0
     */
    public var source: AlphaTabSource?
        get() = _source
        set(value) {
            _source = value
            applySource(resolveApi())
        }

    /**
     * The tracks of [source] to render; a change renders its score again. Without [source] it
     * renders the displayed score again, also one loaded through [api]. In XML: `all` or track
     * indexes like `0,2`.
     * @since 1.10.0
     */
    public var trackSelection: TrackSelection
        get() = _trackSelection ?: TrackSelection.first
        set(value) {
            _trackSelection = value
            applySource(resolveApi())
        }

    /**
     * The observable state of [api]: score, player state and position, readiness, playback range,
     * rendered tracks and errors.
     * @since 1.10.0
     */
    public val state: AlphaTabState
        get() = resolveApi().state

    /**
     * The tracks to render. Setting it renders the given tracks of their score, applied like
     * [source] and [trackSelection]: the input set last wins. Reading it returns the rendered
     * tracks.
     */
    public var tracks: Iterable<Track>?
        get() {
            val rendered = _api?.tracks
            return if (rendered != null && rendered.length > 0) rendered else _tracks
        }
        set(value) {
            _tracks = value
            renderTracks()
        }

    private var _settings: Settings = ControlDefaults.createSettings()

    /**
     * The settings of the engine. Setting a new object applies it and re-renders the score. To
     * change single settings, prefer `api.updateSettings { … }`. An engine set as [api] keeps its
     * own settings, which replace the ones set here and in XML before.
     */
    public var settings: Settings
        get() = _api?.settings ?: _settings
        set(value) {
            _settings = value
            val api = resolveApi()
            api.settings = value
            api.updateSettings()
            api.render()
            (settingsChanged as? EventEmitter)?.trigger()
        }

    /** Fired after a new settings object was set through [settings]. */
    public var settingsChanged: IEventEmitter = EventEmitter()

    /** The fill color of the cursor highlighting the played bar. */
    public var barCursorFillColor: Int
        get() = _scrollSurface.barCursorPaint.color
        set(value) {
            _scrollSurface.barCursorPaint.color = value
            _scrollSurface.invalidate()
        }

    /** The fill color of the cursor marking the played beat. */
    public var beatCursorFillColor: Int
        get() = _scrollSurface.beatCursorPaint.color
        set(value) {
            _scrollSurface.beatCursorPaint.color = value
            _scrollSurface.invalidate()
        }

    /** The fill color of the playback range selection. */
    public var selectionFillColor: Int
        get() = _scrollSurface.selectionPaint.color
        set(value) {
            _scrollSurface.selectionPaint.color = value
            _scrollSurface.invalidate()
        }

    /**
     * Whether playback pauses when the lifecycle of the view stops (the app goes to the
     * background, or the fragment of the view to the back stack), except for configuration
     * changes like a rotation. Default: `true`.
     * @since 1.10.0
     */
    public var pauseOnBackground: Boolean = true

    /**
     * Whether the engine holds the audio focus while playing and pauses when another app takes it
     * or the headphones are unplugged. Default: `true`. An engine set as [api] keeps its own value,
     * unless this property was set.
     * @since 1.10.0
     */
    public var handleAudioFocus: Boolean
        get() = facadeOf(resolveApi()).handleAudioFocus
        set(value) {
            _handleAudioFocus = value
            facadeOf(resolveApi()).handleAudioFocus = value
        }

    /**
     * The engine displayed by this view, see the class documentation for its lifetime.
     *
     * Setting it displays an engine of the app, created with [createApi], instead of the view's own
     * engine, which is destroyed. The app owns an engine it sets: the view never destroys it, so it
     * can live in the app's `ViewModel` and be set on the view of every new activity instance.
     *
     * The [source] and [trackSelection] of the view, also the ones from XML, apply to the engine, no
     * matter if they are set before or after it; an engine already displaying an equal source does
     * not load it again. Without them the engine keeps its score and tracks. Set the engine before
     * the other properties, which otherwise create the view's own engine first.
     */
    public var api: AlphaTabApiBase<AlphaTabView>
        get() = resolveApi()
        set(value) {
            facadeOf(value)
            if (_api === value) {
                return
            }
            _scrollSurface.bind(null)
            destroyEngineOfView()
            _api = value
            _isCreatedHere = false
            _settings = value.settings
            bind(value)
            if (_source == null && _tracks != null) {
                renderTracks()
            } else if (_source != null || _trackSelection != null) {
                applySource(value)
            }
        }

    public constructor(context: Context) : this(context, null)

    public constructor(context: Context, attrs: AttributeSet?) :
        this(context, attrs, R.attr.alphaTabViewStyle)

    public constructor(context: Context, attrs: AttributeSet?, defStyleAttr: Int) : super(
        context,
        attrs,
        defStyleAttr
    ) {
        AndroidEnvironment.initializeAndroid(context)
        _scrollSurface = AlphaTabScrollSurface(context)
        addView(_scrollSurface, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
        _scrollSurface.barCursorPaint.color = argbOf(ControlDefaults.barCursorColor)
        _scrollSurface.beatCursorPaint.color = argbOf(ControlDefaults.beatCursorColor)
        _scrollSurface.selectionPaint.color = argbOf(ControlDefaults.selectionColor)
        readAttributes(context, attrs, defStyleAttr)
    }

    private fun readAttributes(context: Context, attrs: AttributeSet?, defStyleAttr: Int) {
        val a = context.obtainStyledAttributes(attrs, R.styleable.AlphaTabView, defStyleAttr, 0)
        try {
            if (a.hasValue(R.styleable.AlphaTabView_alphaTabBarCursorFillColor)) {
                barCursorFillColor = a.getColor(R.styleable.AlphaTabView_alphaTabBarCursorFillColor, barCursorFillColor)
            }
            if (a.hasValue(R.styleable.AlphaTabView_alphaTabBeatCursorFillColor)) {
                beatCursorFillColor = a.getColor(R.styleable.AlphaTabView_alphaTabBeatCursorFillColor, beatCursorFillColor)
            }
            if (a.hasValue(R.styleable.AlphaTabView_alphaTabSelectionFillColor)) {
                selectionFillColor = a.getColor(R.styleable.AlphaTabView_alphaTabSelectionFillColor, selectionFillColor)
            }
            if (a.hasValue(R.styleable.AlphaTabView_alphaTabLayoutMode)) {
                _settings.display.layoutMode =
                    LayoutMode.fromValue(a.getInt(R.styleable.AlphaTabView_alphaTabLayoutMode, 0).toDouble())
            }
            if (a.hasValue(R.styleable.AlphaTabView_alphaTabScale)) {
                _settings.display.scale = a.getFloat(R.styleable.AlphaTabView_alphaTabScale, 1f).toDouble()
            }
            if (a.hasValue(R.styleable.AlphaTabView_alphaTabPlayerMode)) {
                _settings.player.playerMode =
                    PlayerMode.fromValue(a.getInt(R.styleable.AlphaTabView_alphaTabPlayerMode, 1).toDouble())
            }
            val file = a.getString(R.styleable.AlphaTabView_alphaTabFile)
            val tex = a.getString(R.styleable.AlphaTabView_alphaTabTex)
            _source = when {
                file != null -> AlphaTabSource.url(file)
                tex != null -> AlphaTabSource.tex(tex)
                else -> null
            }
            _trackSelection = a.getString(R.styleable.AlphaTabView_alphaTabTrackSelection)?.let { parseTracks(it) }
        } finally {
            a.recycle()
        }
    }

    private fun resolveApi(): AlphaTabApiBase<AlphaTabView> {
        _api?.let { return it }

        val owner = if (id != View.NO_ID) findViewTreeViewModelStoreOwner() else null
        var created = false
        val api: AlphaTabApiBase<AlphaTabView>
        if (owner != null) {
            val holder = ViewModelProvider(owner.viewModelStore, AlphaTabEngineHolder.Factory)
                .get("alphaTab:$id", AlphaTabEngineHolder::class.java)
            api = holder.api ?: createOwnApi().also {
                holder.api = it
                created = true
            }
            _holder = holder
            _ownsApi = false
        } else {
            api = createOwnApi()
            created = true
            _ownsApi = true
        }
        _api = api
        _isCreatedHere = created
        _settings = api.settings
        bind(api)
        if (created) {
            applyInitialState(api)
        }
        return api
    }

    private fun createOwnApi(): AlphaTabApiBase<AlphaTabView> =
        AlphaTabApiBase(PlatformBinding(AndroidPlatformFacade<AlphaTabView>(context)) { it._settings }, this)

    private fun bind(api: AlphaTabApiBase<AlphaTabView>) {
        _handleAudioFocus?.let { facadeOf(api).handleAudioFocus = it }
        _scrollSurface.bind(api.surface)
    }

    /** Destroys the displayed engine if this view or an earlier instance of it created it. */
    private fun destroyEngineOfView() {
        _holder?.destroyApi()
        _holder = null
        if (_ownsApi) {
            _api?.destroy()
            _ownsApi = false
        }
    }

    /** Applies the source and the saved state to an engine created by this view. */
    private fun applyInitialState(api: AlphaTabApiBase<AlphaTabView>) {
        val restore = _pendingRestore
        _pendingRestore = null
        if (restore != null) {
            restore(api, restore)
        } else {
            applySource(api)
        }
    }

    /**
     * Reloads the saved source in place of the current one, with the saved playback state, which
     * belongs to its song. Without source only looping and the speed apply.
     */
    private fun restore(api: AlphaTabApiBase<AlphaTabView>, state: SavedState) {
        val source = state.source
        if (source == null) {
            state.playback.applyLoopingAndSpeedTo(api)
        } else {
            state.playback.applyTo(api)
            _source = source
            _trackSelection = state.tracks
        }
        applySource(api)
    }

    private fun applySource(api: AlphaTabApiBase<AlphaTabView>) {
        api.sources.apply(_source, trackSelection)
    }

    /** Renders [tracks] of their score. */
    public fun renderTracks() {
        val tracks = _tracks ?: return
        val score = tracks.firstOrNull()?.score ?: return
        val indexes = DoubleList()
        for (track in tracks) {
            if (track.score === score) {
                indexes.push(track.index)
            }
        }
        val api = resolveApi()
        api.sources.apply(AlphaTabSource.score(score), TrackSelection.indexes(indexes))
    }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        resolveApi()
        observeLifecycle(findViewTreeLifecycleOwner())
    }

    private val _lifecycleObserver = LifecycleEventObserver { _, event ->
        when (event) {
            Lifecycle.Event.ON_STOP -> {
                if (pauseOnBackground && findActivity()?.isChangingConfigurations != true) {
                    _api?.pause()
                }
            }

            Lifecycle.Event.ON_DESTROY -> {
                observeLifecycle(null)
                if (_ownsApi) {
                    _scrollSurface.bind(null)
                    _api?.destroy()
                    _api = null
                    _ownsApi = false
                }
            }

            else -> {}
        }
    }

    private fun observeLifecycle(owner: LifecycleOwner?) {
        val lifecycle = owner?.lifecycle
        if (lifecycle === _lifecycle) {
            return
        }
        _lifecycle?.removeObserver(_lifecycleObserver)
        _lifecycle = lifecycle
        lifecycle?.addObserver(_lifecycleObserver)
    }

    private fun findActivity(): Activity? {
        var c: Context? = context
        while (c is ContextWrapper) {
            if (c is Activity) {
                return c
            }
            c = c.baseContext
        }
        return null
    }

    override fun onSaveInstanceState(): Parcelable {
        val state = SavedState(super.onSaveInstanceState())
        state.scrollX = _scrollSurface.scrollX
        state.scrollY = _scrollSurface.scrollY
        val api = _api
        if (api != null) {
            val tracks = api.tracks
            if (tracks.length > 0) {
                state.tracks = TrackSelection.indexes(DoubleList().also { list -> tracks.forEach { list.push(it.index) } })
            }
            state.playback = PlaybackRestore.capture(api)
            state.source = api.sources.displayedSource
        }
        return state
    }

    override fun onRestoreInstanceState(state: Parcelable?) {
        if (state !is SavedState) {
            super.onRestoreInstanceState(state)
            return
        }
        super.onRestoreInstanceState(state.superState)
        _scrollSurface.restoreScroll(state.scrollX, state.scrollY)
        val api = _api
        if (api == null) {
            // applied when this view creates its engine; a retained engine keeps its own state
            _pendingRestore = state
        } else if (_isCreatedHere) {
            restore(api, state)
        }
    }

    /**
     * The view state kept across process death. Sources of other kinds than a URL, an asset or
     * alphaTex are not saved.
     */
    internal class SavedState : BaseSavedState {
        var scrollX = 0
        var scrollY = 0
        var tracks: TrackSelection = TrackSelection.first
        var playback = PlaybackRestore()
        var source: AlphaTabSource? = null
            set(value) {
                field = when (value?.kind) {
                    AlphaTabSourceKind.Url, AlphaTabSourceKind.Asset, AlphaTabSourceKind.Tex -> value
                    else -> null
                }
            }

        constructor(superState: Parcelable?) : super(superState)

        constructor(parcel: Parcel) : super(parcel) {
            scrollX = parcel.readInt()
            scrollY = parcel.readInt()
            tracks = parcel.createIntArray()?.let { indexes ->
                TrackSelection.indexes(DoubleList().also { list -> indexes.forEach { list.push(it.toDouble()) } })
            } ?: TrackSelection.first
            playback.tickPosition = parcel.readDouble()
            playback.rangeStartTick = parcel.readDouble()
            playback.rangeEndTick = parcel.readDouble()
            playback.isLooping = parcel.readInt() != 0
            playback.playbackSpeed = parcel.readDouble()
            val kind = parcel.readInt()
            val value = parcel.readString()
            source = if (kind < 0 || value == null) {
                null
            } else {
                when (AlphaTabSourceKind.fromValue(kind.toDouble())) {
                    AlphaTabSourceKind.Url -> AlphaTabSource.url(value)
                    AlphaTabSourceKind.Asset -> AlphaTabSource.asset(value)
                    AlphaTabSourceKind.Tex -> AlphaTabSource.tex(value)
                    else -> null
                }
            }
        }

        override fun writeToParcel(out: Parcel, flags: Int) {
            super.writeToParcel(out, flags)
            out.writeInt(scrollX)
            out.writeInt(scrollY)
            out.writeIntArray(
                if (tracks.isAll) null else IntArray(tracks.trackIndexes.length.toInt()) { tracks.trackIndexes[it].toInt() }
            )
            out.writeDouble(playback.tickPosition)
            out.writeDouble(playback.rangeStartTick)
            out.writeDouble(playback.rangeEndTick)
            out.writeInt(if (playback.isLooping) 1 else 0)
            out.writeDouble(playback.playbackSpeed)
            val source = source
            out.writeInt(source?.kind?.value?.toInt() ?: -1)
            out.writeString(source?.value as String?)
        }

        companion object {
            @JvmField
            val CREATOR: Parcelable.Creator<SavedState> = object : Parcelable.Creator<SavedState> {
                override fun createFromParcel(parcel: Parcel): SavedState = SavedState(parcel)
                override fun newArray(size: Int): Array<SavedState?> = arrayOfNulls(size)
            }
        }
    }

    public companion object {
        /**
         * Creates an engine for [AlphaTabView.api] which the app owns and destroys, e.g. in
         * `ViewModel.onCleared`. Without [settings], it uses the defaults of the view: cursors,
         * seek by tap and playback range selection enabled, player mode `EnabledAutomatic`.
         * @since 1.10.0
         */
        @JvmStatic
        @JvmOverloads
        public fun createApi(
            context: Context,
            settings: Settings = ControlDefaults.createSettings()
        ): AlphaTabApiBase<AlphaTabView> {
            AndroidEnvironment.initializeAndroid(context)
            return AlphaTabApiBase(
                PlatformBinding(AndroidPlatformFacade<AlphaTabView>(context)) { settings },
                noSettingsContainer()
            )
        }

        /**
         * The settings container of an engine without a view: `AlphaTabApiBase` only hands it to
         * the settings conversion of the binding, which ignores it.
         */
        @Suppress("UNCHECKED_CAST")
        private fun <T> noSettingsContainer(): T = null as T

        private fun argbOf(color: alphaTab.model.Color): Int =
            Color.argb(color.a.toInt(), color.r.toInt(), color.g.toInt(), color.b.toInt())

        private fun facadeOf(api: AlphaTabApiBase<*>): AndroidPlatformFacade<*> =
            api.platform as? AndroidPlatformFacade<*>
                ?: throw IllegalArgumentException("The engine was not created for Android, use AlphaTabView.createApi")

        private fun parseTracks(value: String): TrackSelection {
            val text = value.trim()
            if (text.equals("all", ignoreCase = true)) {
                return TrackSelection.all
            }
            val list = DoubleList()
            for (part in text.split(',')) {
                part.trim().toIntOrNull()?.let { list.push(it.toDouble()) }
            }
            return TrackSelection.indexes(list)
        }
    }
}

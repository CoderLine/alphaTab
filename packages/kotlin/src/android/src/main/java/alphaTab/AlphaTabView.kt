package alphaTab

import alphaTab.collections.DoubleList
import alphaTab.model.Score
import alphaTab.model.Track
import alphaTab.platform.android.AlphaTabEngineHolder
import alphaTab.platform.android.AlphaTabScrollSurface
import alphaTab.platform.android.AndroidEnvironment
import alphaTab.platform.android.AndroidUiFacade
import alphaTab.synth.PlaybackRange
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
 * 1. an engine passed to [attachApi] (created with [createApi]) is used as is and never
 *    destroyed by the view;
 * 2. otherwise, if the view has an id and a `ViewModelStoreOwner` (an activity or fragment), the
 *    engine is kept in a `ViewModel` of that owner, survives configuration changes and is
 *    destroyed when the owner is finally destroyed;
 * 3. otherwise the view creates its own engine and destroys it on `ON_DESTROY` of its
 *    `LifecycleOwner`.
 *
 * Detaching the view from the window only detaches it from the engine; playback continues and a
 * view attaching to the same engine later shows the score without reloading it.
 *
 * The view state (scroll offsets, tracks, playback position, range, looping, speed and the score
 * source if it was a URI or alphaTex) is saved with the instance state and restored after a
 * process death. Playback never resumes automatically.
 */
public class AlphaTabView : RelativeLayout {
    private var _api: AlphaTabApiBase<AlphaTabView>? = null
    private var _ownsApi = false
    private var _isCreatedHere = false
    private var _lifecycle: Lifecycle? = null
    private val _scrollSurface: AlphaTabScrollSurface

    private var _initialFile: String? = null
    private var _initialTex: String? = null
    private var _initialTracks: DoubleList? = null
    private var _pendingRestore: SavedState? = null

    private var _tracks: Iterable<Track>? = null

    /**
     * The tracks to render. Setting it renders the given tracks of their score; reading it returns
     * the rendered tracks.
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

    private var _settings: Settings = defaultSettings()

    /**
     * The settings of the engine. Setting a new object applies it and re-renders the score. To
     * change single settings, prefer `api.updateSettings { … }`.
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
     * background), except for configuration changes like a rotation. Default: `false`.
     */
    public var pauseOnStop: Boolean = false

    /**
     * Whether the engine holds the audio focus while playing and pauses when another app takes it
     * or the headphones are unplugged. Default: `true`.
     * @since 1.10.0
     */
    public var handleAudioFocus: Boolean
        get() = facadeOf(resolveApi()).handleAudioFocus
        set(value) {
            facadeOf(resolveApi()).handleAudioFocus = value
        }

    /** The engine displayed by this view, see the class documentation for its lifetime. */
    public val api: AlphaTabApiBase<AlphaTabView>
        get() = resolveApi()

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
        _scrollSurface.barCursorPaint.color = Color.argb(64, 255, 242, 0)
        _scrollSurface.beatCursorPaint.color = Color.argb(191, 64, 64, 255)
        _scrollSurface.selectionPaint.color = Color.argb(25, 64, 64, 255)
        readAttributes(context, attrs, defStyleAttr)
    }

    private fun readAttributes(context: Context, attrs: AttributeSet?, defStyleAttr: Int) {
        val a = context.obtainStyledAttributes(attrs, R.styleable.AlphaTabView, defStyleAttr, 0)
        try {
            if (a.hasValue(R.styleable.AlphaTabView_barCursorColor)) {
                barCursorFillColor = a.getColor(R.styleable.AlphaTabView_barCursorColor, barCursorFillColor)
            }
            if (a.hasValue(R.styleable.AlphaTabView_beatCursorColor)) {
                beatCursorFillColor = a.getColor(R.styleable.AlphaTabView_beatCursorColor, beatCursorFillColor)
            }
            if (a.hasValue(R.styleable.AlphaTabView_selectionColor)) {
                selectionFillColor = a.getColor(R.styleable.AlphaTabView_selectionColor, selectionFillColor)
            }
            if (a.hasValue(R.styleable.AlphaTabView_layoutMode)) {
                _settings.display.layoutMode =
                    LayoutMode.fromValue(a.getInt(R.styleable.AlphaTabView_layoutMode, 0).toDouble())
            }
            if (a.hasValue(R.styleable.AlphaTabView_scale)) {
                _settings.display.scale = a.getFloat(R.styleable.AlphaTabView_scale, 1f).toDouble()
            }
            if (a.hasValue(R.styleable.AlphaTabView_playerMode)) {
                _settings.player.playerMode =
                    PlayerMode.fromValue(a.getInt(R.styleable.AlphaTabView_playerMode, 1).toDouble())
            }
            _initialFile = a.getString(R.styleable.AlphaTabView_file)
            _initialTex = a.getString(R.styleable.AlphaTabView_tex)
            _initialTracks = parseTracks(a.getString(R.styleable.AlphaTabView_tracks))
        } finally {
            a.recycle()
        }
    }

    /**
     * Displays [api] in this view instead of the view's own engine. The app owns [api]: the view
     * never destroys it, so it can live in the app's `ViewModel` and be attached to the view of
     * every new activity instance.
     */
    public fun attachApi(api: AlphaTabApiBase<AlphaTabView>) {
        facadeOf(api)
        val previous = _api
        if (previous === api) {
            return
        }
        _scrollSurface.bind(null)
        if (previous != null && _ownsApi) {
            previous.destroy()
        }
        _api = api
        _ownsApi = false
        _isCreatedHere = false
        _settings = api.settings
        bind(api)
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
        AlphaTabApiBase(AndroidUiFacade<AlphaTabView>(context) { it._settings }, this)

    private fun bind(api: AlphaTabApiBase<AlphaTabView>) {
        _scrollSurface.bind(facadeOf(api).surface)
    }

    /** Applies the sources and the saved state to an engine created by this view. */
    private fun applyInitialState(api: AlphaTabApiBase<AlphaTabView>) {
        val restore = _pendingRestore
        _pendingRestore = null
        val file = _initialFile
        val tex = _initialTex
        if (restore != null && restore.source != null) {
            restorePlayback(api, restore)
        } else if (file != null) {
            api.load(file, _initialTracks)
        } else if (tex != null) {
            loadTex(api, tex, _initialTracks)
        }
        if (restore != null && restore.source == null) {
            api.isLooping = restore.isLooping
            api.playbackSpeed = restore.playbackSpeed
        }
    }

    private fun loadTex(api: AlphaTabApiBase<AlphaTabView>, tex: String, tracks: DoubleList?) {
        api.tex(tex, tracks)
        val score = api.score
        if (score != null) {
            facadeOf(api).rememberSource(TEX_PREFIX + tex, score)
        }
    }

    /** Reloads the saved source and re-applies the saved playback state once its song is loaded. */
    private fun restorePlayback(api: AlphaTabApiBase<AlphaTabView>, state: SavedState) {
        val source = state.source ?: return
        val tracks = state.trackIndexes?.let { indexes ->
            DoubleList().also { list -> indexes.forEach { list.push(it.toDouble()) } }
        }
        api.isLooping = state.isLooping
        api.playbackSpeed = state.playbackSpeed

        val facade = facadeOf(api)
        var done = false
        var off: (() -> Unit)? = null
        off = api.midiLoaded.on {
            if (!done && facade.restorableSource == source) {
                done = true
                if (state.rangeStart >= 0) {
                    api.playbackRange = PlaybackRange().apply {
                        startTick = state.rangeStart
                        endTick = state.rangeEnd
                    }
                }
                api.tickPosition = state.tickPosition
                off?.invoke()
            }
        }
        if (done) {
            off?.invoke()
        }
        if (source.startsWith(TEX_PREFIX)) {
            loadTex(api, source.substring(TEX_PREFIX.length), tracks)
        } else {
            api.load(source, tracks)
        }
    }

    /** Renders [tracks] of their score. */
    public fun renderTracks() {
        val tracks = _tracks ?: return

        var score: Score? = null
        val trackIndexes = DoubleList()
        for (track in tracks) {
            if (score == null) {
                score = track.score
            }
            if (score == track.score) {
                trackIndexes.push(track.index)
            }
        }

        if (score != null) {
            resolveApi().renderScore(score, trackIndexes)
        }
    }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        resolveApi()
        observeLifecycle(findViewTreeLifecycleOwner())
    }

    private val _lifecycleObserver = LifecycleEventObserver { _, event ->
        when (event) {
            Lifecycle.Event.ON_STOP -> {
                if (pauseOnStop && findActivity()?.isChangingConfigurations != true) {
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
                state.trackIndexes = IntArray(tracks.length.toInt()) { tracks[it].index.toInt() }
            }
            state.tickPosition = api.tickPosition
            val range = api.playbackRange
            if (range != null) {
                state.rangeStart = range.startTick
                state.rangeEnd = range.endTick
            }
            state.isLooping = api.isLooping
            state.playbackSpeed = api.playbackSpeed
            state.source = facadeOf(api).restorableSource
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
            if (state.source != null) {
                restorePlayback(api, state)
            } else {
                api.isLooping = state.isLooping
                api.playbackSpeed = state.playbackSpeed
            }
        }
    }

    /** The view state kept across process death. */
    internal class SavedState : BaseSavedState {
        var scrollX = 0
        var scrollY = 0
        var trackIndexes: IntArray? = null
        var tickPosition = 0.0
        var rangeStart = -1.0
        var rangeEnd = -1.0
        var isLooping = false
        var playbackSpeed = 1.0
        var source: String? = null

        constructor(superState: Parcelable?) : super(superState)

        constructor(parcel: Parcel) : super(parcel) {
            scrollX = parcel.readInt()
            scrollY = parcel.readInt()
            trackIndexes = parcel.createIntArray()
            tickPosition = parcel.readDouble()
            rangeStart = parcel.readDouble()
            rangeEnd = parcel.readDouble()
            isLooping = parcel.readInt() != 0
            playbackSpeed = parcel.readDouble()
            source = parcel.readString()
        }

        override fun writeToParcel(out: Parcel, flags: Int) {
            super.writeToParcel(out, flags)
            out.writeInt(scrollX)
            out.writeInt(scrollY)
            out.writeIntArray(trackIndexes)
            out.writeDouble(tickPosition)
            out.writeDouble(rangeStart)
            out.writeDouble(rangeEnd)
            out.writeInt(if (isLooping) 1 else 0)
            out.writeDouble(playbackSpeed)
            out.writeString(source)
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
        private const val TEX_PREFIX = "alphatex:"

        /**
         * Creates an engine for [AlphaTabView.attachApi] which the app owns and destroys, e.g. in
         * `ViewModel.onCleared`. Without [settings], it uses the defaults of the view: cursors,
         * seek by tap and playback range selection enabled, player mode `EnabledAutomatic`.
         * @since 1.10.0
         */
        @JvmStatic
        @JvmOverloads
        public fun createApi(context: Context, settings: Settings = defaultSettings()): AlphaTabApiBase<AlphaTabView> {
            AndroidEnvironment.initializeAndroid(context)
            return AlphaTabApiBase(AndroidUiFacade<AlphaTabView>(context) { settings }, noSettingsContainer())
        }

        private fun defaultSettings(): Settings = Settings().apply {
            this.player.enableCursor = true
            this.player.playerMode = PlayerMode.EnabledAutomatic
            this.player.enableSeekToClick = true
            this.player.enablePlaybackRangeSelection = true
            this.player.resetPlaybackRangeOnClick = true
        }

        /**
         * The settings container of an engine without a view: `AlphaTabApiBase` only hands it to
         * the facade, whose `settingsOf` ignores it.
         */
        @Suppress("UNCHECKED_CAST")
        private fun <T> noSettingsContainer(): T = null as T

        private fun facadeOf(api: AlphaTabApiBase<*>): AndroidUiFacade<*> =
            api.uiFacade as? AndroidUiFacade<*>
                ?: throw IllegalArgumentException("The engine was not created for Android, use AlphaTabView.createApi")

        private fun parseTracks(value: String?): DoubleList? {
            val text = value?.trim() ?: return null
            if (text.isEmpty()) {
                return null
            }
            if (text.equals("all", ignoreCase = true)) {
                return DoubleList(-1.0)
            }
            val list = DoubleList()
            for (part in text.split(',')) {
                part.trim().toIntOrNull()?.let { list.push(it.toDouble()) }
            }
            return list
        }
    }
}

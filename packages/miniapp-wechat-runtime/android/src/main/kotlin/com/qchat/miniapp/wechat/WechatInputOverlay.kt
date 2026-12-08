package com.qchat.miniapp.wechat

import android.content.Context
import android.graphics.Color
import android.graphics.Typeface
import android.os.Handler
import android.os.Looper
import android.text.Editable
import android.text.InputFilter
import android.text.InputType
import android.text.TextWatcher
import android.util.TypedValue
import android.view.Gravity
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
import android.widget.EditText
import android.widget.FrameLayout
import org.json.JSONObject
import kotlin.math.max

/**
 * The native text surface Android uses for `<input>` and `<textarea>`.
 *
 * The page runtime on Android does not edit text in the DOM. `WAWebview.js`
 * lays out a hidden DOM wrapper, calls `insertInput` / `insertTextArea` when the
 * component attaches, `showKeyboard` / `focusInput` when the user taps it, and
 * expects the native layer to own the visible field, the caret and the IME.
 * While the keyboard is up the wrapper blanks its own text (`showValue = " "`)
 * so there is exactly one visible copy; once the keyboard completes it shows
 * the value again from the DOM.
 *
 * That is why this overlay is only visible while it is focused. Idle text and
 * the placeholder stay the runtime's job, so a page that never focuses its
 * inputs keeps rendering them exactly like it does on WeChat.
 *
 * Touches are forwarded to the field only while it is focused. Before that the
 * overlay is `GONE`, so the first tap reaches the page WebView, whose DOM
 * wrapper calls `showKeyboard`; focusing itself is always programmatic. After
 * that a tap inside the field moves the caret, like WeChat's native input.
 *
 * Typing is reported to the service layer as the raw `onKeyboardValueChange`
 * event (scalar webview id, no `custom_event_` prefix) so `bindinput` runs
 * there. The service answers with `setKeyboardValue`, which updates the field
 * when the app rewrote the value.
 */
internal class WechatInputController(
    private val context: Context,
    private val webviewId: Int,
    private val webViewProvider: () -> android.webkit.WebView?,
    private val dispatcher: Dispatcher,
) {
    /** How the overlay talks to the page: service events and view events. */
    interface Dispatcher {
        /**
         * Send a native keyboard event to the service layer. It is delivered
         * raw (no `custom_event_` prefix) with a scalar webview id, which is
         * the route the base library's `bindinput` listens on.
         */
        fun sendKeyboardEvent(event: String, payload: JSONObject)

        /** Deliver an event to this page's visible WebView. */
        fun deliverToView(event: String, payload: Any?)
    }

    private val main = Handler(Looper.getMainLooper())
    private val lock = Any()

    /** Every known input, keyed by the `inputId` the runtime uses after insert/show. */
    private val states = LinkedHashMap<Int, InputState>()

    /**
     * `<input>` on this runtime has no `insertInput`: the first `showKeyboard`
     * carries the component's stable positioning `viewId` and no `inputId`, and
     * the native layer assigns the id it returns. Keep the mapping so focusing
     * the same field again (or focusing a second one) never reuses a sibling's
     * state.
     */
    private val inputIdsByView = HashMap<Int, Int>()

    private val density: Float =
        context.resources.displayMetrics.density.takeIf { it > 0f } ?: 1f

    private var focusedId = 0
    private var overlayVisible = false
    private var keyboardHeightDp = 0.0

    private var parent: ViewGroup? = null
    private var overlay: Overlay? = null
    private var suppressWatcher = false
    private var disposed = false

    /** The last selection seen, readable from the bridge thread. */
    @Volatile
    private var cachedSelectionStart = -1

    @Volatile
    private var cachedSelectionEnd = -1

    // ---- page lifecycle -----------------------------------------------------

    /** The page WebView was added to its container; the overlay attaches here. */
    fun onAttached(parent: ViewGroup) {
        runOnMain {
            if (disposed) return@runOnMain
            this.parent?.removeOnLayoutChangeListener(layoutListener)
            this.parent = parent
            parent.addOnLayoutChangeListener(layoutListener)
            webViewProvider()?.setOnScrollChangeListener { _, _, _, _, _ ->
                if (focusedId != 0) render()
            }
            render()
        }
    }

    /** A new page covered this one (`navigateTo`): drop the keyboard. */
    fun onPageCovered() {
        runOnMain { hideNow(notifyComplete = true) }
    }

    /** A tab was parked (`switchTab`): drop the keyboard, keep the state. */
    fun onPageHidden() {
        runOnMain { hideNow(notifyComplete = true) }
    }

    /** The page is going away: hide the keyboard and detach the overlay. */
    fun dispose() {
        disposed = true
        runOnMain {
            val view = overlay
            overlay = null
            if (view != null) {
                try {
                    view.removeTextChangedListener(watcher)
                } catch (_: Exception) {
                    // Not attached.
                }
                (view.parent as? ViewGroup)?.removeView(view)
            }
            parent?.removeOnLayoutChangeListener(layoutListener)
            parent = null
            hideIme()
            synchronized(lock) {
                states.clear()
                focusedId = 0
                overlayVisible = false
            }
        }
    }

    // ---- native API surface -------------------------------------------------

    /**
     * Answer one input API. The returned payload is the synchronous result the
     * runtime reads from its callback; all UI work is posted to the main
     * thread, so this never blocks the JavaScript bridge thread.
     */
    fun handle(api: String, args: JSONObject): JSONObject = when (api) {
        "insertInput" -> {
            insert(args, textarea = false)
            JSONObject().put("errMsg", "insertInput:ok")
        }

        "insertTextArea" -> {
            val info = insert(args, textarea = true)
            JSONObject()
                .put("errMsg", "insertTextArea:ok")
                .put("inputId", info.first)
                .put("height", info.second)
                .put("lineCount", info.third)
        }

        "updateInput", "updateTextArea" -> {
            update(args)
            JSONObject().put("errMsg", "$api:ok")
        }

        "removeInput", "removeTextArea" -> {
            remove(args)
            JSONObject().put("errMsg", "$api:ok")
        }

        "showKeyboard" -> show(args, "showKeyboard")
        "focusInput" -> show(args, "focusInput")

        "hideKeyboard" -> {
            hide(args)
            JSONObject().put("errMsg", "hideKeyboard:ok")
        }

        "setKeyboardValue" -> {
            applyValue(args)
            JSONObject().put("errMsg", "setKeyboardValue:ok")
        }

        "getSelectedTextRange" -> selectedTextRange()

        else -> JSONObject().put("errMsg", "$api:ok")
    }

    private fun insert(args: JSONObject, textarea: Boolean): Triple<Int, Float, Int> {
        val id = args.optInt("inputId", 0)
        val viewId = args.optInt("viewId", 0)
        val state = stateFrom(args, id, textarea)
        var height = 0f
        var lines = 0
        synchronized(lock) {
            states[id] = state
            if (viewId != 0) inputIdsByView[viewId] = id
            if (textarea) {
                lines = countLines(state)
                height = measureTextArea(state)
                state.measuredHeight = height
            }
        }
        runOnMain { render() }
        return Triple(id, height, lines)
    }

    private fun update(args: JSONObject) {
        val id = args.optInt("inputId", 0)
        synchronized(lock) {
            val state = states[id] ?: return
            state.style = state.style.merge(args.optJSONObject("style"))
            if (args.has("placeholderStyle")) {
                state.placeholderStyle =
                    WechatPlaceholderStyle.fromJson(args.optJSONObject("placeholderStyle"))
            }
            if (args.has("value")) state.value = args.optString("value", "")
            if (args.has("placeholder")) state.placeholder = args.optString("placeholder", "")
            if (args.has("maxLength")) state.maxLength = args.optInt("maxLength", 0)
            if (args.has("disabled")) state.disabled = args.optBoolean("disabled", false)
            if (args.has("confirmType")) state.confirmType = args.optString("confirmType", "done")
            if (args.has("confirmHold")) state.confirmHold = args.optBoolean("confirmHold", false)
            if (args.has("autoSize")) state.autoSize = args.optBoolean("autoSize", false)
            if (state.textarea && state.autoSize) state.measuredHeight = measureTextArea(state)
        }
        runOnMain { render() }
    }

    private fun remove(args: JSONObject) {
        val id = args.optInt("inputId", 0)
        synchronized(lock) {
            states.remove(id)
            inputIdsByView.entries.removeAll { it.value == id }
            if (focusedId == id) {
                focusedId = 0
                overlayVisible = false
            }
        }
        runOnMain {
            render()
            if (focusedId == 0) hideIme()
        }
    }

    private fun show(args: JSONObject, api: String): JSONObject {
        val argId = args.optInt("inputId", 0)
        val viewId = args.optInt("viewId", 0)
        val id = synchronized(lock) {
            // `<input>` identifies itself by `viewId` on the first focus; its
            // `inputId` only exists after the native layer answers. `<textarea>`
            // (and a later focus) already carries the id.
            val existing = when {
                argId != 0 -> states[argId]
                viewId != 0 -> inputIdsByView[viewId]?.let { states[it] }
                else -> null
            }
            val resolved = if (existing == null) {
                val created = if (argId != 0) argId else nextTransientId()
                states[created] = stateFrom(args, created, textarea = false)
                if (viewId != 0) inputIdsByView[viewId] = created
                created
            } else {
                refresh(existing, args)
                existing.inputId
            }
            focusedId = resolved
            overlayVisible = true
            resolved
        }
        runOnMain {
            render()
            focusOverlay()
            // The runtime sets `_inputId` from the showKeyboard callback, so
            // the view event must not race ahead of that JS evaluation.
            main.postDelayed({
                if (!disposed && isFocused(id)) {
                    dispatcher.deliverToView(
                        "onKeyboardShow",
                        JSONObject()
                            .put("inputId", id)
                            .put("height", keyboardHeightDp)
                            .put("duration", 0),
                    )
                }
            }, VIEW_EVENT_DELAY_MS)
        }
        return JSONObject().put("errMsg", "$api:ok").put("inputId", id)
    }

    /**
     * Refresh a field from the full argument set `showKeyboard` sends.
     *
     * Only keys that are actually present are applied: `<textarea>` focuses
     * with `{inputId, cursor}` alone, which must never blank its value.
     */
    private fun refresh(state: InputState, args: JSONObject) {
        if (args.has("style")) state.style = state.style.merge(args.optJSONObject("style"))
        if (args.has("placeholderStyle")) {
            state.placeholderStyle =
                WechatPlaceholderStyle.fromJson(args.optJSONObject("placeholderStyle"))
        }
        if (args.has("defaultValue")) state.value = args.optString("defaultValue", "")
        if (args.has("value")) state.value = args.optString("value", "")
        if (args.has("placeholder")) state.placeholder = args.optString("placeholder", "")
        if (args.has("maxLength")) state.maxLength = args.optInt("maxLength", 0)
        if (args.has("type")) state.type = args.optString("type", "text")
        if (args.has("password")) state.password = args.optBoolean("password", false)
        if (args.has("disabled")) state.disabled = args.optBoolean("disabled", false)
        if (args.has("confirmType")) state.confirmType = args.optString("confirmType", "done")
        if (args.has("confirmHold")) state.confirmHold = args.optBoolean("confirmHold", false)
        if (args.has("adjustPosition")) {
            state.adjustPosition = args.optBoolean("adjustPosition", true)
        }
        if (args.has("autoSize")) state.autoSize = args.optBoolean("autoSize", false)
        if (args.has("data")) state.data = args.optString("data", "")
        state.selectionStart = args.optInt("selectionStart", state.selectionStart)
        state.selectionEnd = args.optInt("selectionEnd", state.selectionEnd)
        state.cursor = args.optInt("cursor", state.cursor)
        if (state.textarea && state.autoSize) state.measuredHeight = measureTextArea(state)
    }

    private fun hide(args: JSONObject) {
        val requested = args.optInt("inputId", 0)
        runOnMain {
            val current = synchronized(lock) { focusedId }
            if (requested != 0 && current != 0 && requested != current) return@runOnMain
            hideNow(notifyComplete = true)
        }
    }

    /**
     * `setKeyboardValue` is the service echoing a value the page's `bindinput`
     * rewrote, or a new value pushed by `wx.setKeyboardValue`. Only the text is
     * touched here: the runtime already knows the value through its own events.
     */
    private fun applyValue(args: JSONObject) {
        val id = args.optInt("inputId", 0)
        val value = args.optString("value", "")
        val cursor = args.optInt("cursor", -1)
        runOnMain {
            val shouldApply = synchronized(lock) {
                val state = states[id] ?: return@runOnMain
                state.value = value
                if (cursor >= 0) state.cursor = cursor
                focusedId == id && overlayVisible
            }
            if (shouldApply) {
                synchronized(lock) { states[id] }?.let { applyText(it, value, cursor) }
            }
        }
    }

    private fun selectedTextRange(): JSONObject {
        val start = cachedSelectionStart
        val end = cachedSelectionEnd
        if (start < 0 || end < 0) {
            return JSONObject().put("errMsg", "getSelectedTextRange:fail no focused input")
        }
        return JSONObject()
            .put("errMsg", "getSelectedTextRange:ok")
            .put("start", start)
            .put("end", end)
    }

    // ---- rendering (main thread) -------------------------------------------

    private fun render() {
        if (disposed) return
        val state: InputState?
        val visible: Boolean
        synchronized(lock) {
            state = states[focusedId]
            visible = overlayVisible && state != null && !state.disabled
        }
        if (state == null || !visible) {
            synchronized(lock) { overlayVisible = false }
            overlay?.visibility = View.GONE
            return
        }
        val view = ensureOverlay() ?: return
        val container = parent ?: return
        if (view.parent == null) container.addView(view)
        container.bringChildToFront(view)

        val style = state.style
        // An identity/showKeyboard call without geometry (the nickname
        // accessory) must not paint a stray 1x1 field at the page origin.
        if (style.width <= 0f && style.height <= 0f) {
            synchronized(lock) { overlayVisible = false }
            overlay?.visibility = View.GONE
            return
        }
        val widthPx = max(1f, style.width * density)
        val heightPx = max(
            1f,
            if (state.textarea && state.autoSize && state.measuredHeight > 0f) {
                state.measuredHeight * density
            } else {
                style.height * density
            },
        )
        val screen = screenPosition(style)
        val params = view.layoutParams as? FrameLayout.LayoutParams
            ?: FrameLayout.LayoutParams(widthPx.toInt(), heightPx.toInt())
        params.width = widthPx.toInt()
        params.height = heightPx.toInt()
        params.leftMargin = screen.first.toInt()
        params.topMargin = screen.second.toInt()
        params.gravity = Gravity.TOP or Gravity.START
        view.layoutParams = params

        // The wrapper already subtracted padding/border from `style.width` and
        // `style.height`; drawing the field edge-to-edge is what makes the
        // native caret and text land on the DOM wrapper's box.
        view.setPadding(0, 0, 0, 0)
        view.isEnabled = !state.disabled
        view.isFocusable = !state.disabled
        view.isFocusableInTouchMode = !state.disabled
        view.isCursorVisible = true
        view.setSingleLine(!state.textarea)
        view.inputType = inputType(state)
        view.imeOptions = imeOptions(state)
        view.setTextSize(TypedValue.COMPLEX_UNIT_PX, max(1f, style.fontSize * density))
        view.setTextColor(style.color)
        view.typeface = if (style.bold) Typeface.DEFAULT_BOLD else Typeface.DEFAULT
        // A single-line field centres its text in the wrapper box; a textarea
        // starts at the top, where its first line box is in the DOM.
        val vertical = if (state.textarea) Gravity.TOP else Gravity.CENTER_VERTICAL
        view.gravity = when (style.textAlign) {
            "center" -> Gravity.CENTER_HORIZONTAL or vertical
            "right" -> Gravity.END or vertical
            else -> Gravity.START or vertical
        }
        view.setLineSpacing(max(0f, style.lineSpace * density), 1f)
        view.setIncludeFontPadding(false)
        view.setFilters(
            if (state.maxLength > 0) {
                arrayOf<InputFilter>(InputFilter.LengthFilter(state.maxLength))
            } else {
                emptyArray<InputFilter>()
            },
        )
        view.hint = state.placeholder
        view.setHintTextColor(state.placeholderStyle.color)
        view.setBackgroundColor(Color.TRANSPARENT)
        view.isVerticalScrollBarEnabled = false
        applyText(state, state.value, initialCursor(state))
        view.visibility = View.VISIBLE
        synchronized(lock) { overlayVisible = true }
    }

    /**
     * Push [value] into the field without disturbing an identical field.
     *
     * Composing text (Vietnamese, CJK) is an in-progress IME region: moving the
     * selection or replacing the text under it cancels composition, so both are
     * skipped when the field already matches.
     */
    private fun applyText(state: InputState, value: String, cursor: Int) {
        val view = overlay ?: return
        suppressWatcher = true
        try {
            val textChanged = view.text?.toString() != value
            if (textChanged) view.setText(value)
            val textLength = value.length
            val start = if (cursor in 0..textLength) {
                cursor
            } else {
                when {
                    state.selectionStart in 0..textLength -> state.selectionStart
                    state.selectionEnd in 0..textLength -> state.selectionEnd
                    else -> textLength
                }
            }
            val end = if (state.selectionEnd in 0..textLength) state.selectionEnd else start
            val startClamped = start.coerceIn(0, textLength)
            val endClamped = end.coerceIn(0, textLength)
            if (textChanged || view.selectionStart != startClamped || view.selectionEnd != endClamped) {
                view.setSelection(startClamped, endClamped)
            }
            cachedSelectionStart = startClamped
            cachedSelectionEnd = endClamped
            if (state.textarea && state.autoSize) {
                state.measuredHeight = measureTextArea(state)
                resizeHeight(state)
            }
        } finally {
            suppressWatcher = false
        }
    }

    private fun resizeHeight(state: InputState) {
        val view = overlay ?: return
        val params = view.layoutParams as? FrameLayout.LayoutParams ?: return
        val height = max(1f, state.measuredHeight * density)
        if (params.height != height.toInt()) {
            params.height = height.toInt()
            view.layoutParams = params
        }
    }

    private fun ensureOverlay(): Overlay? {
        overlay?.let { return it }
        val host = parent ?: return null
        val view = Overlay(context)
        view.addTextChangedListener(watcher)
        view.setOnEditorActionListener { _, actionId, event -> onEditorAction(actionId, event) }
        overlay = view
        host.addView(view)
        return view
    }

    private fun focusOverlay() {
        val view = overlay ?: return
        if (view.parent == null || view.visibility != View.VISIBLE) return
        view.requestFocus()
        view.post {
            if (disposed || !view.hasFocus()) return@post
            val imm = context.getSystemService(Context.INPUT_METHOD_SERVICE) as? InputMethodManager
            imm?.showSoftInput(view, InputMethodManager.SHOW_IMPLICIT)
        }
    }

    /**
     * Close the field and tell the runtime, so the wrapper restores its value
     * (`updateShowValue`) instead of staying blank for the next visit.
     */
    private fun hideNow(notifyComplete: Boolean) {
        val view = overlay
        val (id, value, cursor) = synchronized(lock) {
            val state = states[focusedId]
            val snapshot = Triple(
                focusedId,
                state?.value ?: "",
                cachedSelectionEnd,
            )
            focusedId = 0
            overlayVisible = false
            snapshot
        }
        if (view != null) {
            view.visibility = View.GONE
            hideIme()
            view.clearFocus()
        }
        if (notifyComplete && id != 0) {
            dispatcher.deliverToView(
                "onKeyboardComplete",
                JSONObject()
                    .put("inputId", id)
                    .put("value", value)
                    .put("cursor", if (cursor < 0) value.length else cursor)
                    .put("switchingCustomEmojiKeyboard", false),
            )
        }
        // `wx.getSelectedTextRange` fails once nothing is focused.
        cachedSelectionStart = -1
        cachedSelectionEnd = -1
    }

    private fun hideIme() {
        val view = overlay ?: return
        val imm = context.getSystemService(Context.INPUT_METHOD_SERVICE) as? InputMethodManager
        try {
            imm?.hideSoftInputFromWindow(view.windowToken, 0)
        } catch (_: Exception) {
            // The window is already gone.
        }
    }

    private fun onEditorAction(actionId: Int, event: KeyEvent?): Boolean {
        if (event != null && event.action != KeyEvent.ACTION_UP) return false
        if (actionId == EditorInfo.IME_ACTION_NONE && event == null) return false
        val (id, value, hold) = synchronized(lock) {
            val state = states[focusedId] ?: return false
            Triple(focusedId, state.value, state.confirmHold)
        }
        dispatcher.deliverToView(
            "onKeyboardConfirm",
            JSONObject().put("inputId", id).put("value", value),
        )
        if (!hold) hideNow(notifyComplete = true)
        return true
    }

    private fun storeSelection(start: Int, end: Int) {
        cachedSelectionStart = start
        cachedSelectionEnd = end
        synchronized(lock) {
            states[focusedId]?.let {
                it.selectionStart = start
                it.selectionEnd = end
                it.cursor = end
            }
        }
    }

    private val watcher = object : TextWatcher {
        override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}

        override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {}

        override fun afterTextChanged(s: Editable?) {
            if (suppressWatcher || disposed) return
            val id: Int
            val state: InputState?
            synchronized(lock) {
                id = focusedId
                state = states[id]
            }
            val current = state ?: return
            if (id == 0 || current.disabled) return
            val view = overlay ?: return
            val value = s?.toString() ?: ""
            val cursor = view.selectionStart.coerceAtLeast(0)
            var grew: Float? = null
            synchronized(lock) {
                current.value = value
                current.cursor = cursor
                cachedSelectionStart = cursor
                cachedSelectionEnd = view.selectionEnd.coerceAtLeast(0)
                if (current.textarea && current.autoSize) {
                    val measured = measureTextArea(current)
                    if (measured != current.measuredHeight) {
                        current.measuredHeight = measured
                        grew = measured
                    }
                }
            }
            grew?.let { height ->
                resizeHeight(current)
                // `auto-height` grows the wrapper from the native line count:
                // the runtime listens for this and re-runs the textarea's
                // layout, exactly like the keyboard relaying its own height.
                dispatcher.deliverToView(
                    "onTextAreaHeightChange",
                    JSONObject()
                        .put("inputId", id)
                        .put("height", height)
                        .put("lineCount", countLines(current)),
                )
            }
            dispatcher.sendKeyboardEvent(
                "onKeyboardValueChange",
                JSONObject()
                    .put("inputId", id)
                    .put("value", value)
                    .put("cursor", cursor)
                    .put("data", current.data)
                    .put("keyCode", 0),
            )
        }
    }

    // ---- keyboard height / scroll ------------------------------------------

    private val layoutListener =
        View.OnLayoutChangeListener { _, _, top, _, bottom, _, oldTop, _, oldBottom ->
            val height = bottom - top
            val oldHeight = oldBottom - oldTop
            if (height > 0 && oldHeight > 0 && height != oldHeight) {
                val deltaDp = (oldHeight - height) / density.toDouble()
                if (deltaDp > KEYBOARD_THRESHOLD_DP) {
                    onKeyboardHeight(deltaDp)
                } else if (deltaDp < -KEYBOARD_THRESHOLD_DP) {
                    onKeyboardHeight(0.0)
                }
            }
            if (focusedId != 0) render()
        }

    private fun onKeyboardHeight(height: Double) {
        val id: Int
        val adjust: Boolean
        val style: WechatInputStyle?
        synchronized(lock) {
            if (height > 0 && height == keyboardHeightDp) return
            keyboardHeightDp = height
            id = focusedId
            val state = states[id]
            adjust = state?.adjustPosition ?: false
            style = state?.style
        }
        if (id == 0) return
        val payload = JSONObject()
            .put("inputId", id)
            .put("viewId", webviewId)
            .put("height", height)
            .put("duration", 0)
        // The service layer fires `bindkeyboardheightchange`; the view updates
        // `wx.onKeyboardHeightChange` and its cached height from the same data.
        dispatcher.sendKeyboardEvent("onKeyboardHeightChange", payload)
        dispatcher.deliverToView("onKeyboardHeightChange", payload)
        if (height > 0 && adjust && style != null) adjustPosition(style, height)
    }

    private fun adjustPosition(style: WechatInputStyle, keyboardHeightDp: Double) {
        val view = webViewProvider() ?: return
        val containerHeight = parent?.height ?: return
        if (containerHeight <= 0) return
        val visibleCss = containerHeight / density - keyboardHeightDp
        val scrollCss = view.scrollY / density
        val bottomCss = style.top + style.height - scrollCss
        val overflow = bottomCss + INPUT_MARGIN_DP - visibleCss
        if (overflow > 0.5f) {
            view.evaluateJavascript("window.scrollBy(0,$overflow);", null)
        }
    }

    private fun screenPosition(style: WechatInputStyle): Pair<Float, Float> {
        val view = webViewProvider()
        val scrollX = view?.scrollX ?: 0
        val scrollY = view?.scrollY ?: 0
        return (style.left * density - scrollX) to (style.top * density - scrollY)
    }

    // ---- helpers ------------------------------------------------------------

    private fun stateFrom(args: JSONObject, id: Int, textarea: Boolean): InputState {
        val password = args.optBoolean("password", false) ||
            args.optString("type") in PASSWORD_TYPES
        return InputState(
            inputId = id,
            textarea = textarea,
            style = WechatInputStyle.fromJson(args.optJSONObject("style")),
            placeholderStyle =
                WechatPlaceholderStyle.fromJson(args.optJSONObject("placeholderStyle")),
            value = args.optString("defaultValue", args.optString("value", "")),
            placeholder = args.optString("placeholder", ""),
            maxLength = args.optInt("maxLength", 0),
            password = password,
            disabled = args.optBoolean("disabled", false),
            type = args.optString("type", "text"),
            data = args.optString("data", ""),
            confirmType = args.optString("confirmType", "done"),
            confirmHold = args.optBoolean("confirmHold", false),
            adjustPosition = args.optBoolean("adjustPosition", true),
            autoSize = args.optBoolean("autoSize", false),
            selectionStart = args.optInt("selectionStart", -1),
            selectionEnd = args.optInt("selectionEnd", -1),
            cursor = args.optInt("cursor", -1),
        )
    }

    private fun countLines(state: InputState): Int =
        max(1, state.value.count { it == '\n' } + 1)

    private fun measureTextArea(state: InputState): Float {
        // The runtime computes `lineSpace` as `line-height - 1.2 * font-size`,
        // so adding it back to a 1.2 line box gives the DOM line height.
        val lineHeight = state.style.fontSize * 1.2f + state.style.lineSpace
        var height = lineHeight * countLines(state)
        if (state.style.minHeight > 0f) height = max(height, state.style.minHeight)
        if (state.style.maxHeight > 0f) height = minOf(height, state.style.maxHeight)
        return max(1f, height)
    }

    private fun inputType(state: InputState): Int {
        if (state.textarea) {
            return InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_MULTI_LINE
        }
        if (state.password || state.type in PASSWORD_TYPES) {
            return InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD
        }
        return when (state.type) {
            "number" -> InputType.TYPE_CLASS_NUMBER
            "digit" -> InputType.TYPE_CLASS_NUMBER or InputType.TYPE_NUMBER_FLAG_DECIMAL
            "idcard" -> InputType.TYPE_CLASS_TEXT or
                InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD
            else -> InputType.TYPE_CLASS_TEXT
        }
    }

    private fun imeOptions(state: InputState): Int {
        if (state.textarea) {
            return EditorInfo.IME_ACTION_NONE or EditorInfo.IME_FLAG_NO_ENTER_ACTION
        }
        return when (state.confirmType) {
            "next" -> EditorInfo.IME_ACTION_NEXT
            "search" -> EditorInfo.IME_ACTION_SEARCH
            "go" -> EditorInfo.IME_ACTION_GO
            "send" -> EditorInfo.IME_ACTION_SEND
            else -> EditorInfo.IME_ACTION_DONE
        }
    }

    private fun initialCursor(state: InputState): Int =
        if (state.cursor in 0..state.value.length) state.cursor else state.value.length

    private fun isFocused(id: Int): Boolean = synchronized(lock) {
        focusedId == id && overlayVisible
    }

    private fun nextTransientId(): Int {
        var id = -2
        while (states.containsKey(id)) id -= 1
        return id
    }

    private fun runOnMain(block: () -> Unit) {
        if (Looper.myLooper() == Looper.getMainLooper()) block() else main.post(block)
    }

    // ---- model --------------------------------------------------------------

    private class InputState(
        val inputId: Int,
        val textarea: Boolean,
        var style: WechatInputStyle,
        var placeholderStyle: WechatPlaceholderStyle,
        var value: String,
        var placeholder: String,
        var maxLength: Int,
        var password: Boolean,
        var disabled: Boolean,
        var type: String,
        var data: String,
        var confirmType: String,
        var confirmHold: Boolean,
        var adjustPosition: Boolean,
        var autoSize: Boolean,
        var selectionStart: Int,
        var selectionEnd: Int,
        var cursor: Int,
    ) {
        var measuredHeight: Float = 0f
    }

    /**
     * The native field. It is only on screen while focused, so consuming
     * touches here moves the caret; the tap that focuses it was offered to the
     * page WebView first, whose wrapper called `showKeyboard`.
     */
    private inner class Overlay(context: Context) : EditText(context) {
        override fun onTouchEvent(event: MotionEvent?): Boolean =
            super.onTouchEvent(event)

        override fun onKeyPreIme(keyCode: Int, event: KeyEvent): Boolean {
            if (keyCode == KeyEvent.KEYCODE_BACK && event.action == KeyEvent.ACTION_UP) {
                val active = synchronized(lock) { focusedId != 0 }
                if (active) {
                    hideNow(notifyComplete = true)
                    return true
                }
            }
            return super.onKeyPreIme(keyCode, event)
        }

        override fun onSelectionChanged(selStart: Int, selEnd: Int) {
            super.onSelectionChanged(selStart, selEnd)
            if (!suppressWatcher) storeSelection(selStart, selEnd)
        }
    }

    private companion object {
        val PASSWORD_TYPES = setOf("password", "safe-password")
        const val VIEW_EVENT_DELAY_MS = 40L
        const val KEYBOARD_THRESHOLD_DP = 40.0
        const val INPUT_MARGIN_DP = 12f
    }
}

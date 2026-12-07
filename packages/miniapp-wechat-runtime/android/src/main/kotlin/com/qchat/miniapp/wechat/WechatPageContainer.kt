package com.qchat.miniapp.wechat

import android.annotation.SuppressLint
import android.content.Context
import android.view.MotionEvent
import android.view.VelocityTracker
import android.view.ViewConfiguration
import android.widget.FrameLayout
import kotlin.math.abs

/**
 * The container the page WebViews live in, with WeChat's interactive back
 * gesture: a horizontal drag that starts inside the left edge slides the top
 * page to the right, revealing the page under it, and either completes the pop
 * or settles back.
 *
 * The container does not own the page stack. It reports the drag to the
 * [EdgeBackListener] (the bridge), which moves the two page views and decides
 * whether the pop completes, so the gesture and the programmatic
 * `navigateBack` share one stack.
 */
class WechatPageContainer(context: Context) : FrameLayout(context) {

    /** The bridge side of the gesture. All calls are on the main thread. */
    interface EdgeBackListener {
        /** A page is above the entry page, so a pop is possible. */
        fun canGoBack(): Boolean

        /** The drag passed the touch slop, so the pages may start following. */
        fun onEdgeDragStart()

        /** [dx] is the finger's travel from the press, in pixels. */
        fun onEdgeDrag(dx: Float)

        /** [dx] at release and the horizontal velocity in pixels/second. */
        fun onEdgeDragRelease(dx: Float, velocityX: Float)

        /** The system took the gesture away; snap the pages back. */
        fun onEdgeDragCancel()
    }

    var edgeBackListener: EdgeBackListener? = null

    private val edgeWidth = EDGE_WIDTH_DP * resources.displayMetrics.density
    private val touchSlop = ViewConfiguration.get(context).scaledTouchSlop
    private val velocityTracker = VelocityTracker.obtain()

    private var downX = 0f
    private var downY = 0f
    private var candidate = false
    private var dragging = false

    override fun onInterceptTouchEvent(ev: MotionEvent): Boolean {
        val listener = edgeBackListener ?: return super.onInterceptTouchEvent(ev)
        when (ev.actionMasked) {
            MotionEvent.ACTION_DOWN -> {
                candidate = listener.canGoBack() && ev.x <= edgeWidth
                dragging = false
                downX = ev.x
                downY = ev.y
                velocityTracker.clear()
                velocityTracker.addMovement(ev)
            }

            MotionEvent.ACTION_MOVE -> {
                if (!candidate) return false
                velocityTracker.addMovement(ev)
                if (dragging) return true
                val dx = ev.x - downX
                val dy = abs(ev.y - downY)
                // A mostly horizontal movement that starts in the strip is a
                // back drag; anything else stays with the page (a vertical
                // scroll, a tap, a carousel swipe away from the edge).
                if (dx > touchSlop && dx > dy * 1.5f) {
                    dragging = true
                    listener.onEdgeDragStart()
                    listener.onEdgeDrag(dx)
                    return true
                }
            }

            MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                candidate = false
            }
        }
        return super.onInterceptTouchEvent(ev)
    }

    @SuppressLint("ClickableViewAccessibility")
    override fun onTouchEvent(ev: MotionEvent): Boolean {
        val listener = edgeBackListener
        if (!dragging || listener == null) return super.onTouchEvent(ev)
        velocityTracker.addMovement(ev)
        when (ev.actionMasked) {
            MotionEvent.ACTION_MOVE ->
                listener.onEdgeDrag((ev.x - downX).coerceAtLeast(0f))

            MotionEvent.ACTION_UP -> {
                velocityTracker.computeCurrentVelocity(1000)
                val velocityX = velocityTracker.xVelocity
                dragging = false
                candidate = false
                listener.onEdgeDragRelease(
                    (ev.x - downX).coerceAtLeast(0f),
                    velocityX,
                )
            }

            MotionEvent.ACTION_CANCEL -> {
                dragging = false
                candidate = false
                listener.onEdgeDragCancel()
            }
        }
        return true
    }

    override fun requestDisallowInterceptTouchEvent(disallowIntercept: Boolean) {
        // A WebView asks the parent to stop intercepting as soon as its scroll
        // starts. The left edge must still be able to begin a back drag, so the
        // request is not honoured; onInterceptTouchEvent only takes over for a
        // horizontal movement that started in the edge strip.
        super.requestDisallowInterceptTouchEvent(false)
    }

    companion object {
        /** How wide, in dp, the strip that starts a back drag is. */
        private const val EDGE_WIDTH_DP = 24f
    }
}

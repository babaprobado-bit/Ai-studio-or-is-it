package com.aistudio.alpha1

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.graphics.Bitmap
import android.graphics.Path
import android.hardware.HardwareBuffer
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.util.Base64
import android.util.DisplayMetrics
import android.view.Display
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

class PhoneControlAccessibilityService : AccessibilityService() {
    companion object {
        @Volatile private var activeService: PhoneControlAccessibilityService? = null

        fun active(): PhoneControlAccessibilityService? = activeService
        fun isRunning(): Boolean = activeService != null
    }

    private val handler = Handler(Looper.getMainLooper())
    private val screenshotExecutor = Executors.newSingleThreadExecutor()
    private val captureInFlight = AtomicBoolean(false)
    @Volatile private var frameConsumer: ((String) -> Unit)? = null

    private val captureTick = object : Runnable {
        override fun run() {
            capturePhoneFrame()
        }
    }

    override fun onServiceConnected() {
        super.onServiceConnected()
        activeService = this
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        // Events are intentionally not recorded or forwarded.
    }

    override fun onInterrupt() {
        stopSharing()
    }

    override fun onDestroy() {
        stopSharing()
        if (activeService === this) activeService = null
        screenshotExecutor.shutdownNow()
        super.onDestroy()
    }

    fun startSharing(consumer: (String) -> Unit) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) {
            throw IllegalStateException("Phone screen sharing requires Android 11 or newer.")
        }
        frameConsumer = consumer
        handler.removeCallbacks(captureTick)
        handler.post(captureTick)
    }

    fun stopSharing() {
        frameConsumer = null
        handler.removeCallbacks(captureTick)
    }

    private fun capturePhoneFrame() {
        if (frameConsumer == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.R ||
            !captureInFlight.compareAndSet(false, true)) return
        takeScreenshot(Display.DEFAULT_DISPLAY, screenshotExecutor, object : TakeScreenshotCallback {
            override fun onSuccess(result: ScreenshotResult) {
                try {
                    val hardware = result.hardwareBuffer
                    val source = Bitmap.wrapHardwareBuffer(hardware, result.colorSpace)
                        ?: throw IllegalStateException("Android could not read the shared screen.")
                    val maxWidth = 720
                    val targetWidth = minOf(source.width, maxWidth)
                    val targetHeight = (source.height.toFloat() * targetWidth / source.width).toInt().coerceAtLeast(1)
                    val scaled = if (targetWidth != source.width) {
                        Bitmap.createScaledBitmap(source, targetWidth, targetHeight, true)
                    } else {
                        source.copy(Bitmap.Config.ARGB_8888, false)
                    }
                    if (scaled !== source) source.recycle()
                    hardware.close()
                    val bytes = ByteArrayOutputStream()
                    scaled.compress(Bitmap.CompressFormat.JPEG, 42, bytes)
                    scaled.recycle()
                    val encoded = Base64.encodeToString(bytes.toByteArray(), Base64.NO_WRAP)
                    val frame = JSONObject()
                        .put("type", "phone-frame")
                        .put("width", targetWidth)
                        .put("height", targetHeight)
                        .put("data", encoded)
                    frameConsumer?.invoke(frame.toString())
                } catch (_: Exception) {
                    // A failed frame does not stop the user-approved session.
                } finally {
                    captureInFlight.set(false)
                    if (frameConsumer != null) handler.postDelayed(captureTick, 850)
                }
            }

            override fun onFailure(errorCode: Int) {
                captureInFlight.set(false)
                if (frameConsumer != null) handler.postDelayed(captureTick, 1400)
            }
        })
    }

    fun applyRemoteAction(action: JSONObject) {
        handler.post {
            when (action.optString("action")) {
                "tap" -> {
                    val x = action.optDouble("x", -1.0)
                    val y = action.optDouble("y", -1.0)
                    if (x in 0.0..1.0 && y in 0.0..1.0) {
                        dispatchTouch(x, y, x, y, 70)
                    }
                }
                "swipe" -> {
                    val x1 = action.optDouble("x1", -1.0)
                    val y1 = action.optDouble("y1", -1.0)
                    val x2 = action.optDouble("x2", -1.0)
                    val y2 = action.optDouble("y2", -1.0)
                    val duration = action.optLong("durationMs", 300L).coerceIn(80L, 1000L)
                    if (listOf(x1, y1, x2, y2).all { it in 0.0..1.0 }) {
                        dispatchTouch(x1, y1, x2, y2, duration)
                    }
                }
                "back" -> performGlobalAction(GLOBAL_ACTION_BACK)
                "type_text" -> typeIntoFocusedField(action.optString("text"))
            }
        }
    }

    private fun dispatchTouch(x1: Double, y1: Double, x2: Double, y2: Double, duration: Long) {
        val metrics = DisplayMetrics()
        val manager = getSystemService(WINDOW_SERVICE) as? android.view.WindowManager ?: return
        @Suppress("DEPRECATION")
        manager.defaultDisplay.getRealMetrics(metrics)
        val width = metrics.widthPixels.toFloat()
        val height = metrics.heightPixels.toFloat()
        val path = Path().apply {
            moveTo((x1.toFloat() * width).coerceIn(0f, width - 1f), (y1.toFloat() * height).coerceIn(0f, height - 1f))
            lineTo((x2.toFloat() * width).coerceIn(0f, width - 1f), (y2.toFloat() * height).coerceIn(0f, height - 1f))
        }
        val gesture = GestureDescription.Builder()
            .addStroke(GestureDescription.StrokeDescription(path, 0, duration))
            .build()
        dispatchGesture(gesture, null, null)
    }

    private fun typeIntoFocusedField(text: String) {
        if (text.isBlank() || text.length > 500 || text.any { it.code < 32 && it != '\n' && it != '\t' }) return
        val root = rootInActiveWindow ?: return
        val node = root.findFocus(AccessibilityNodeInfo.FOCUS_INPUT) ?: return
        try {
            // Password fields are deliberately excluded.
            if (!node.isEditable || node.isPassword) return
            val args = Bundle().apply {
                putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, text)
            }
            node.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)
        } finally {
            node.recycle()
            root.recycle()
        }
    }
}

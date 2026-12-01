package com.aistudio.alpha1

import android.accessibilityservice.AccessibilityService
import android.app.AlertDialog
import android.content.Intent
import android.provider.Settings
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONObject
import java.net.URL
import java.security.MessageDigest
import java.security.cert.CertificateException
import java.security.cert.X509Certificate
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import javax.net.ssl.HostnameVerifier
import javax.net.ssl.SSLContext
import javax.net.ssl.X509TrustManager

@CapacitorPlugin(name = "PhoneControl")
class PhoneControlPlugin : Plugin() {
    private val executor = Executors.newSingleThreadExecutor()
    @Volatile private var socket: WebSocket? = null
    @Volatile private var client: OkHttpClient? = null
    @Volatile private var sessionActive = false

    @PluginMethod
    fun openAccessibilitySettings(call: PluginCall) {
        try {
            activity.startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))
            call.resolve(JSObject().put("opened", true))
        } catch (error: Exception) {
            call.reject(error.message ?: "Accessibility settings could not be opened.")
        }
    }

    @PluginMethod
    fun startSession(call: PluginCall) {
        val address = call.getString("address") ?: ""
        val fingerprint = call.getString("fingerprint") ?: ""
        val token = call.getString("token") ?: ""
        if (token.isBlank() || token.length > 4096) {
            call.reject("Pair this phone with the Windows PocketPC lobby first.")
            return
        }
        if (!PhoneControlAccessibilityService.isRunning()) {
            call.reject("Enable the AI Studio accessibility service in Android Settings, then try again.")
            return
        }
        if (sessionActive) {
            call.reject("Phone screen sharing is already active.")
            return
        }
        AlertDialog.Builder(activity)
            .setTitle("Share this phone with AI Studio?")
            .setMessage("The paired Windows computer can view the phone screen and send taps, swipes, Back, and text to ordinary input fields. Password fields are excluded. The session stays visible and can be stopped here.")
            .setNegativeButton("Cancel") { _, _ -> call.reject("Phone sharing was cancelled.") }
            .setPositiveButton("Start sharing") { _, _ ->
                executor.execute { connectAndShare(address, fingerprint, token, call) }
            }
            .show()
    }

    @PluginMethod
    fun stopSession(call: PluginCall) {
        sessionActive = false
        PhoneControlAccessibilityService.active()?.stopSharing()
        socket?.close(1000, "Phone user stopped sharing")
        socket = null
        client?.dispatcher?.executorService?.shutdown()
        client = null
        call.resolve(JSObject().put("stopped", true))
    }

    private fun connectAndShare(address: String, fingerprint: String, token: String, call: PluginCall) {
        try {
            val target = validateTarget(address, fingerprint)
            val http = createPinnedClient(target.second)
            val body = JSONObject().put("deviceName", "AI Studio Android")
                .toString().toRequestBody("application/json; charset=utf-8".toMediaType())
            val request = Request.Builder()
                .url("https://" + target.first + ":8787/api/stream/phone-host-ticket")
                .header("Authorization", "Bearer " + token)
                .post(body)
                .build()
            val response = http.newCall(request).execute()
            val responseText = response.body?.string() ?: "{}"
            if (!response.isSuccessful) {
                throw IllegalStateException("Windows PocketPC returned HTTP " + response.code + ": " +
                    JSONObject(responseText).optString("error", "Could not start the phone-control session."))
            }
            val ticket = JSONObject(responseText).getString("ticket")
            val socketRequest = Request.Builder()
                .url("wss://" + target.first + ":8787/api/phone-control/signal?ticket=" + ticket)
                .build()
            client = http
            val opened = AtomicBoolean(false)
            socket = http.newWebSocket(socketRequest, object : WebSocketListener() {
                override fun onOpen(webSocket: WebSocket, response: Response) {
                    opened.set(true)
                    sessionActive = true
                    val service = PhoneControlAccessibilityService.active()
                    if (service == null) {
                        webSocket.close(1000, "Accessibility service unavailable")
                        sessionActive = false
                        call.reject("The AI Studio accessibility service is no longer active.")
                        return
                    }
                    service.startSharing { frame ->
                        if (sessionActive) webSocket.send(frame)
                    }
                    val result = JSObject()
                    result.put("started", true)
                    call.resolve(result)
                }

                override fun onMessage(webSocket: WebSocket, text: String) {
                    if (text.length > 8192) return
                    try {
                        val message = JSONObject(text)
                        if (message.optString("type") == "phone-input") {
                            message.optJSONObject("action")?.let {
                                PhoneControlAccessibilityService.active()?.applyRemoteAction(it)
                            }
                        } else if (message.optString("type") == "stop" ||
                            message.optString("type") == "peer-disconnected") {
                            sessionActive = false
                            PhoneControlAccessibilityService.active()?.stopSharing()
                        }
                    } catch (_: Exception) {}
                }

                override fun onFailure(webSocket: WebSocket, error: Throwable, response: Response?) {
                    sessionActive = false
                    PhoneControlAccessibilityService.active()?.stopSharing()
                    if (!opened.get()) call.reject(error.message ?: "Secure phone-control connection failed.")
                }

                override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                    sessionActive = false
                    PhoneControlAccessibilityService.active()?.stopSharing()
                }
            })
        } catch (error: Exception) {
            sessionActive = false
            PhoneControlAccessibilityService.active()?.stopSharing()
            call.reject(error.message ?: "Could not start phone sharing.")
        }
    }

    private fun validateTarget(address: String, fingerprint: String): Pair<String, ByteArray> {
        val url = URL(address)
        val parts = url.host.split(".")
        val ipv4 = parts.size == 4 && parts.all {
            it.matches(Regex("^(0|[1-9][0-9]{0,2})$")) && (it.toIntOrNull() ?: 999) <= 255
        }
        val values = if (ipv4) parts.map { it.toInt() } else emptyList()
        val privateIp = ipv4 && (values[0] == 10 ||
            (values[0] == 192 && values[1] == 168) ||
            (values[0] == 172 && values[1] in 16..31))
        if (url.protocol != "https" || !privateIp || url.port != 8787 ||
            (url.path.isNotEmpty() && url.path != "/") || url.userInfo != null ||
            url.query != null || url.ref != null) {
            throw IllegalArgumentException("Use the paired Windows private Wi-Fi address on HTTPS port 8787.")
        }
        val normalized = fingerprint.replace(":", "").replace(" ", "").trim().uppercase()
        if (!normalized.matches(Regex("^[A-F0-9]{64}$"))) {
            throw IllegalArgumentException("The Windows SHA-256 certificate fingerprint is invalid.")
        }
        return Pair(url.host, normalized.chunked(2).map { it.toInt(16).toByte() }.toByteArray())
    }

    private fun createPinnedClient(expected: ByteArray): OkHttpClient {
        val manager = object : X509TrustManager {
            override fun getAcceptedIssuers(): Array<X509Certificate> = emptyArray()
            override fun checkClientTrusted(chain: Array<X509Certificate>, authType: String) {
                throw CertificateException("Client certificates are not used by PocketPC.")
            }
            override fun checkServerTrusted(chain: Array<X509Certificate>, authType: String) {
                val cert = chain.firstOrNull() ?: throw CertificateException("Windows certificate is missing.")
                cert.checkValidity()
                val actual = MessageDigest.getInstance("SHA-256").digest(cert.encoded)
                if (!MessageDigest.isEqual(actual, expected)) {
                    throw CertificateException("Windows PocketPC certificate fingerprint mismatch.")
                }
            }
        }
        val ssl = SSLContext.getInstance("TLS")
        ssl.init(null, arrayOf(manager), null)
        val verifier = HostnameVerifier { _, session ->
            try {
                val cert = session.peerCertificates.firstOrNull() as? X509Certificate ?: return@HostnameVerifier false
                MessageDigest.isEqual(MessageDigest.getInstance("SHA-256").digest(cert.encoded), expected)
            } catch (_: Exception) {
                false
            }
        }
        return OkHttpClient.Builder()
            .sslSocketFactory(ssl.socketFactory, manager)
            .hostnameVerifier(verifier)
            .followRedirects(false)
            .followSslRedirects(false)
            .build()
    }
}

package com.aistudio.alpha1

import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.codescanner.GmsBarcodeScannerOptions
import com.google.mlkit.vision.codescanner.GmsBarcodeScanning
import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.net.Proxy
import java.net.URL
import java.nio.charset.StandardCharsets
import java.security.MessageDigest
import java.security.SecureRandom
import java.security.cert.CertificateException
import java.security.cert.X509Certificate
import java.util.Locale
import java.util.concurrent.Executors
import javax.net.ssl.HostnameVerifier
import javax.net.ssl.HttpsURLConnection
import javax.net.ssl.SSLContext
import javax.net.ssl.SSLSession
import javax.net.ssl.TrustManager
import javax.net.ssl.X509TrustManager

private const val MAX_REQUEST_BYTES = 32 * 1024
private const val MAX_RESPONSE_BYTES = 24 * 1024 * 1024

/**
 * HTTPS-only PocketPC client for AI Studio Android.
 *
 * Requests are restricted to a private IPv4 lobby and the exact SHA-256
 * certificate fingerprint shown by Windows. This plugin does not execute
 * computer actions; it only exposes PocketPC's existing permission API.
 */
@CapacitorPlugin(name = "PocketPcNative")
class PocketPcNativePlugin : Plugin() {
    private val executor = Executors.newCachedThreadPool()

    private data class PinnedTarget(val baseUrl: String, val fingerprint: String)

    @PluginMethod
    fun scanLobbyQr(call: PluginCall) {
        val options = GmsBarcodeScannerOptions.Builder()
            .setBarcodeFormats(Barcode.FORMAT_QR_CODE)
            .build()
        val scanner = GmsBarcodeScanning.getClient(activity, options)
        scanner.startScan()
            .addOnSuccessListener { barcode ->
                val rawValue = barcode.rawValue?.trim()
                if (rawValue.isNullOrEmpty()) {
                    call.reject("The QR code did not contain a pairing payload.")
                } else {
                    val result = JSObject()
                    result.put("rawValue", rawValue)
                    call.resolve(result)
                }
            }
            .addOnCanceledListener {
                call.reject("QR scan cancelled.")
            }
            .addOnFailureListener { error ->
                call.reject("QR scanner unavailable: " + (error.message ?: "Google Play Services could not start the scanner."))
            }
    }

    @PluginMethod
    fun request(call: PluginCall) {
        val address = call.getString("address")
        val fingerprint = call.getString("fingerprint")
        val path = call.getString("path")
        val method = (call.getString("method") ?: "GET").uppercase(Locale.ROOT)
        val token = call.getString("token") ?: ""
        val body = call.getObject("body")

        val target = try {
            validateTarget(address, fingerprint)
        } catch (error: Exception) {
            call.reject(error.message ?: "PocketPC address or certificate pin is invalid.")
            return
        }
        if (path == null || !isAllowedPath(path)) {
            call.reject("PocketPC API path is not allowed.")
            return
        }
        if (method != "GET" && method != "POST") {
            call.reject("Only GET and POST are supported.")
            return
        }
        if ((path == "/api/health" || path == "/api/session") != (method == "GET")) {
            call.reject("HTTP method is not allowed for this PocketPC endpoint.")
            return
        }
        if (token.length > 4096) {
            call.reject("PocketPC session token is too long.")
            return
        }

        val bodyBytes = (body?.toString() ?: "{}").toByteArray(StandardCharsets.UTF_8)
        if (method == "POST" && bodyBytes.size > MAX_REQUEST_BYTES) {
            call.reject("PocketPC request body is too large.")
            return
        }
        executor.execute {
            try {
                val response = executePinnedRequest(target, path, method, token, bodyBytes)
                val payload = JSObject()
                val keys = response.keys()
                while (keys.hasNext()) {
                    val key = keys.next()
                    payload.put(key, response.get(key))
                }
                call.resolve(payload)
            } catch (error: Exception) {
                call.reject(error.message ?: "PocketPC secure request failed.")
            }
        }
    }

    private fun validateTarget(address: String?, fingerprint: String?): PinnedTarget {
        if (address.isNullOrBlank() || address.length > 180) {
            throw IllegalArgumentException("Enter the Windows PocketPC HTTPS address.")
        }
        val url = URL(address)
        val path = url.path
        if (!url.protocol.equals("https", ignoreCase = true) ||
            !isPrivateIpv4(url.host) || url.port != 8787 ||
            (path != null && path.isNotEmpty() && path != "/") ||
            url.userInfo != null || url.query != null || url.ref != null) {
            throw IllegalArgumentException(
                "Use the Windows private-LAN HTTPS address, for example https://192.168.1.20:8787."
            )
        }
        val normalized = (fingerprint ?: "")
            .replace(":", "")
            .replace(" ", "")
            .trim()
            .uppercase(Locale.ROOT)
        if (!Regex("^[A-F0-9]{64}$").matches(normalized)) {
            throw IllegalArgumentException("Enter the full 64-character SHA-256 certificate fingerprint.")
        }
        return PinnedTarget("https://" + url.host + ":8787", normalized)
    }

    private fun isPrivateIpv4(host: String?): Boolean {
        if (host.isNullOrBlank()) return false
        val pieces = host.split(".")
        if (pieces.size != 4) return false
        val values = pieces.map { part ->
            if (!Regex("^(0|[1-9][0-9]{0,2})$").matches(part)) return false
            val value = part.toIntOrNull() ?: return false
            if (value !in 0..255) return false
            value
        }
        return values[0] == 10 ||
            (values[0] == 192 && values[1] == 168) ||
            (values[0] == 172 && values[1] in 16..31)
    }

    private fun isAllowedPath(path: String): Boolean {
        val fixed = setOf(
            "/api/health", "/api/pair", "/api/session",
            "/api/connect/hoptodesk", "/api/read/screenshot",
            "/api/read/windows", "/api/read/accessibility/tree", "/api/read/accessibility/find",
            "/api/actions/propose", "/api/unpair",
            "/api/automation/start", "/api/automation/renew", "/api/automation/stop"
        )
        return path in fixed ||
            Regex("^/api/actions/[a-fA-F0-9-]{8,64}/(approve|deny|execute)$").matches(path)
    }

    private fun executePinnedRequest(
        target: PinnedTarget,
        path: String,
        method: String,
        token: String,
        bodyBytes: ByteArray
    ): org.json.JSONObject {
        val trustManager = object : X509TrustManager {
            override fun checkClientTrusted(chain: Array<out X509Certificate>?, authType: String?) {
                throw CertificateException("Client certificates are not used by AI Studio.")
            }
            override fun checkServerTrusted(chain: Array<out X509Certificate>?, authType: String?) {
                verifyCertificateChain(chain, target.fingerprint)
            }
            override fun getAcceptedIssuers(): Array<X509Certificate> = emptyArray()
        }
        val sslContext = SSLContext.getInstance("TLS")
        sslContext.init(null, arrayOf<TrustManager>(trustManager), SecureRandom())

        val connection = URL(target.baseUrl + path)
            .openConnection(Proxy.NO_PROXY) as HttpsURLConnection
        try {
            connection.sslSocketFactory = sslContext.socketFactory
            connection.hostnameVerifier = HostnameVerifier { _, session ->
                verifySession(session, target.fingerprint)
            }
            connection.connectTimeout = 8000
            connection.readTimeout = 30000
            connection.requestMethod = method
            connection.instanceFollowRedirects = false
            connection.useCaches = false
            connection.setRequestProperty("Accept", "application/json")
            connection.setRequestProperty("Connection", "close")
            if (token.isNotEmpty()) connection.setRequestProperty("Authorization", "Bearer " + token)
            if (method == "POST") {
                connection.doOutput = true
                connection.setRequestProperty("Content-Type", "application/json; charset=utf-8")
                connection.setFixedLengthStreamingMode(bodyBytes.size)
                connection.outputStream.use { it.write(bodyBytes) }
            }
            val status = connection.responseCode
            val stream = if (status in 200..299) connection.inputStream else connection.errorStream
            val bytes = stream?.use { readBounded(it) } ?: ByteArray(0)
            val responseText = String(bytes, StandardCharsets.UTF_8)
            val result = try {
                org.json.JSONObject(responseText)
            } catch (_: Exception) {
                throw IllegalStateException("The Windows PocketPC agent returned an invalid JSON response.")
            }
            if (status !in 200..299) {
                throw IllegalStateException(
                    "PocketPC HTTP " + status + ": " + result.optString("error", "Request failed")
                )
            }
            return result
        } finally {
            connection.disconnect()
        }
    }

    private fun readBounded(stream: InputStream): ByteArray {
        val output = ByteArrayOutputStream()
        val buffer = ByteArray(16 * 1024)
        while (true) {
            val count = stream.read(buffer)
            if (count < 0) break
            if (output.size() + count > MAX_RESPONSE_BYTES) {
                throw IllegalStateException("PocketPC response is larger than the permitted limit.")
            }
            output.write(buffer, 0, count)
        }
        return output.toByteArray()
    }

    private fun verifyCertificateChain(
        chain: Array<out X509Certificate>?,
        expectedFingerprint: String
    ) {
        val certificate = chain?.firstOrNull()
            ?: throw CertificateException("The Windows PocketPC agent did not provide a certificate.")
        certificate.checkValidity()
        if (!matchesFingerprint(certificate, expectedFingerprint)) {
            throw CertificateException("PocketPC certificate fingerprint mismatch. Secure pairing was stopped.")
        }
    }

    private fun verifySession(session: SSLSession, expectedFingerprint: String): Boolean {
        return try {
            val certificate = session.peerCertificates.firstOrNull() as? X509Certificate ?: return false
            certificate.checkValidity()
            matchesFingerprint(certificate, expectedFingerprint)
        } catch (_: Exception) {
            false
        }
    }

    private fun matchesFingerprint(certificate: X509Certificate, expectedFingerprint: String): Boolean {
        val actual = MessageDigest.getInstance("SHA-256").digest(certificate.encoded)
        val expected = ByteArray(32) { index ->
            expectedFingerprint.substring(index * 2, index * 2 + 2).toInt(16).toByte()
        }
        return MessageDigest.isEqual(actual, expected)
    }
}

package com.pocketpcai;

import org.json.JSONObject;

import java.net.URL;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.security.cert.CertificateException;
import java.security.cert.X509Certificate;
import java.util.Locale;
import java.util.concurrent.TimeUnit;

import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLSession;
import javax.net.ssl.TrustManager;
import javax.net.ssl.X509TrustManager;

import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;
import okhttp3.WebSocket;
import okhttp3.WebSocketListener;

final class PinnedClient {
    private static final MediaType JSON = MediaType.get("application/json; charset=utf-8");

    private final String baseUrl;
    private final String fingerprint;
    private final OkHttpClient client;

    PinnedClient(String address, String expectedFingerprint) throws Exception {
        URL parsed = new URL(address);
        String path = parsed.getPath();
        if (!"https".equalsIgnoreCase(parsed.getProtocol()) ||
            parsed.getHost() == null || parsed.getHost().isEmpty() ||
            parsed.getUserInfo() != null ||
            parsed.getPort() < 1024 || parsed.getPort() > 65535 ||
            (path != null && !path.isEmpty() && !"/".equals(path)) ||
            parsed.getQuery() != null || parsed.getRef() != null) {
            throw new IllegalArgumentException("Use a full HTTPS address such as https://192.168.1.20:8787");
        }
        this.baseUrl = address.endsWith("/")
            ? address.substring(0, address.length() - 1)
            : address;

        String normalized = normalizeFingerprint(expectedFingerprint);
        if (!normalized.matches("[0-9A-F]{64}")) {
            throw new IllegalArgumentException("Enter the full SHA-256 certificate fingerprint (64 hex characters).");
        }
        this.fingerprint = normalized;

        X509TrustManager pinningTrustManager = new X509TrustManager() {
            @Override
            public void checkClientTrusted(X509Certificate[] chain, String authType)
                throws CertificateException {
                throw new CertificateException("Client certificates are not used by this app.");
            }

            @Override
            public void checkServerTrusted(X509Certificate[] chain, String authType)
                throws CertificateException {
                verifyChain(chain);
            }

            @Override
            public X509Certificate[] getAcceptedIssuers() {
                return new X509Certificate[0];
            }
        };

        SSLContext sslContext = SSLContext.getInstance("TLS");
        sslContext.init(null, new TrustManager[] { pinningTrustManager }, new SecureRandom());

        this.client = new OkHttpClient.Builder()
            .sslSocketFactory(sslContext.getSocketFactory(), pinningTrustManager)
            .hostnameVerifier((host, session) -> verifySession(session))
            .connectTimeout(8, TimeUnit.SECONDS)
            .readTimeout(20, TimeUnit.SECONDS)
            .writeTimeout(15, TimeUnit.SECONDS)
            .callTimeout(30, TimeUnit.SECONDS)
            .retryOnConnectionFailure(false)
            .build();
    }

    JSONObject get(String path, String token) throws Exception {
        Request.Builder builder = new Request.Builder().url(baseUrl + path).get();
        addAuthorization(builder, token);
        return execute(builder.build());
    }

    JSONObject post(String path, JSONObject body, String token) throws Exception {
        Request.Builder builder = new Request.Builder()
            .url(baseUrl + path)
            .post(RequestBody.create(JSON, body.toString()));
        addAuthorization(builder, token);
        return execute(builder.build());
    }

    WebSocket openSignalSocket(String ticket, WebSocketListener listener) {
        if (ticket == null || !ticket.matches("[a-fA-F0-9]{64}")) {
            throw new IllegalArgumentException("The one-time stream ticket is invalid.");
        }
        String socketBase = baseUrl.replaceFirst("^https://", "wss://");
        Request request = new Request.Builder()
            .url(socketBase + "/api/stream/signal?ticket=" + ticket)
            .get()
            .build();
        return client.newWebSocket(request, listener);
    }

    private void addAuthorization(Request.Builder builder, String token) {
        if (token != null && !token.isEmpty()) builder.header("Authorization", "Bearer " + token);
        builder.header("Accept", "application/json");
    }

    private JSONObject execute(Request request) throws Exception {
        try (Response response = client.newCall(request).execute()) {
            String body = response.body() == null ? "{}" : response.body().string();
            JSONObject result;
            try {
                result = new JSONObject(body);
            } catch (Exception error) {
                throw new IllegalStateException("The Windows agent returned an invalid response.");
            }
            if (!response.isSuccessful()) {
                throw new IllegalStateException(result.optString("error", "Request failed (" + response.code() + ")"));
            }
            return result;
        }
    }

    private void verifyChain(X509Certificate[] chain) throws CertificateException {
        if (chain == null || chain.length == 0) {
            throw new CertificateException("The Windows agent did not provide a certificate.");
        }
        X509Certificate certificate = chain[0];
        certificate.checkValidity();
        try {
            byte[] actual = MessageDigest.getInstance("SHA-256").digest(certificate.getEncoded());
            StringBuilder hex = new StringBuilder(64);
            for (byte value : actual) hex.append(String.format(Locale.ROOT, "%02X", value));
            if (!constantTimeEquals(hex.toString(), fingerprint)) {
                throw new CertificateException("Certificate fingerprint mismatch. Pairing was stopped.");
            }
        } catch (CertificateException error) {
            throw error;
        } catch (Exception error) {
            throw new CertificateException("Could not verify the Windows certificate.", error);
        }
    }

    private boolean verifySession(SSLSession session) {
        try {
            java.security.cert.Certificate[] certificates = session.getPeerCertificates();
            if (certificates.length == 0 || !(certificates[0] instanceof X509Certificate)) return false;
            verifyChain(new X509Certificate[] { (X509Certificate) certificates[0] });
            return true;
        } catch (Exception error) {
            return false;
        }
    }

    private static String normalizeFingerprint(String value) {
        if (value == null) return "";
        return value.replace(":", "").replace(" ", "").trim().toUpperCase(Locale.ROOT);
    }

    private static boolean constantTimeEquals(String left, String right) {
        if (left == null || right == null || left.length() != right.length()) return false;
        int difference = 0;
        for (int index = 0; index < left.length(); index++) {
            difference |= left.charAt(index) ^ right.charAt(index);
        }
        return difference == 0;
    }
}
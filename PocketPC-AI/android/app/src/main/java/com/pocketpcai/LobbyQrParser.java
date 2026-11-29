package com.pocketpcai;

import android.net.Uri;
import org.json.JSONObject;
import java.net.URL;
import java.util.Locale;

final class LobbyQrParser {
    private LobbyQrParser() {}

    static JSONObject parse(String raw) throws Exception {
        if (raw == null || raw.length() > 1024) throw new IllegalArgumentException("QR payload is too large.");
        Uri uri = Uri.parse(raw);
        if (!"pocketpc".equals(uri.getScheme()) || !"join".equals(uri.getHost()) ||
            !"1".equals(uri.getQueryParameter("v")) || uri.getQueryParameterNames().size() != 4) {
            throw new IllegalArgumentException("Unsupported PocketPC lobby QR.");
        }
        String address = uri.getQueryParameter("address");
        String fingerprint = uri.getQueryParameter("fingerprint");
        String code = uri.getQueryParameter("code");
        if (address == null) throw new IllegalArgumentException("Missing lobby address.");
        URL endpoint = new URL(address);
        String host = endpoint.getHost();
        boolean privateIpv4 = host.matches("^(10\\.|192\\.168\\.|172\\.(1[6-9]|2[0-9]|3[01])\\.)[0-9.]+$");
        if (!privateIpv4 || !"https".equalsIgnoreCase(endpoint.getProtocol()) ||
            endpoint.getPort() != 8787 || (endpoint.getPath() != null && !endpoint.getPath().isEmpty() && !"/".equals(endpoint.getPath())) ||
            endpoint.getUserInfo() != null || endpoint.getQuery() != null || endpoint.getRef() != null) {
            throw new IllegalArgumentException("QR address is not a private HTTPS PocketPC endpoint.");
        }
        String normalized = fingerprint == null ? "" : fingerprint.replace(":", "").replace(" ", "").toUpperCase(Locale.ROOT);
        if (!normalized.matches("[A-F0-9]{64}") || code == null || !code.matches("[0-9]{6}")) {
            throw new IllegalArgumentException("QR pairing data is invalid.");
        }
        return new JSONObject().put("address", address).put("fingerprint", normalized).put("code", code);
    }
}

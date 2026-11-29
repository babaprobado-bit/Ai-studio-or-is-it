package com.pocketpcai;

import android.net.Uri;
import org.json.JSONObject;
import java.net.URL;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;

final class LobbyQrParser {
    private static final Set<String> REQUIRED_PARAMETERS = new HashSet<>(
        Arrays.asList("v", "address", "fingerprint", "code")
    );

    private LobbyQrParser() {}

    static JSONObject parse(String raw) throws Exception {
        if (raw == null || raw.length() > 1024) throw new IllegalArgumentException("QR payload is too large.");
        Uri uri = Uri.parse(raw);
        if (!"pocketpc".equals(uri.getScheme()) || !"join".equals(uri.getHost()) ||
            !REQUIRED_PARAMETERS.equals(uri.getQueryParameterNames())) {
            throw new IllegalArgumentException("Unsupported PocketPC lobby QR.");
        }
        for (String key : REQUIRED_PARAMETERS) {
            if (uri.getQueryParameters(key).size() != 1) {
                throw new IllegalArgumentException("QR parameters must not be duplicated.");
            }
        }
        if (!"1".equals(uri.getQueryParameter("v"))) {
            throw new IllegalArgumentException("Unsupported PocketPC lobby QR version.");
        }

        String address = uri.getQueryParameter("address");
        String fingerprint = uri.getQueryParameter("fingerprint");
        String code = uri.getQueryParameter("code");
        if (address == null) throw new IllegalArgumentException("Missing lobby address.");
        URL endpoint = new URL(address);
        String host = endpoint.getHost();
        if (!isPrivateIpv4(host) || !"https".equalsIgnoreCase(endpoint.getProtocol()) ||
            endpoint.getPort() != 8787 ||
            (endpoint.getPath() != null && !endpoint.getPath().isEmpty() && !"/".equals(endpoint.getPath())) ||
            endpoint.getUserInfo() != null || endpoint.getQuery() != null || endpoint.getRef() != null) {
            throw new IllegalArgumentException("QR address is not a private HTTPS PocketPC endpoint.");
        }
        String normalized = fingerprint == null ? "" :
            fingerprint.replace(":", "").replaceAll("\\s", "").toUpperCase(Locale.ROOT);
        if (!normalized.matches("[A-F0-9]{64}") || code == null || !code.matches("[0-9]{6}")) {
            throw new IllegalArgumentException("QR pairing data is invalid.");
        }
        return new JSONObject().put("address", address)
            .put("fingerprint", normalized)
            .put("code", code);
    }

    private static boolean isPrivateIpv4(String host) {
        if (host == null) return false;
        String[] octets = host.split("\\.", -1);
        if (octets.length != 4) return false;
        int[] values = new int[4];
        try {
            for (int i = 0; i < octets.length; i++) {
                if (!octets[i].matches("[0-9]{1,3}") ||
                    (octets[i].length() > 1 && octets[i].startsWith("0"))) return false;
                values[i] = Integer.parseInt(octets[i]);
                if (values[i] > 255) return false;
            }
        } catch (NumberFormatException error) {
            return false;
        }
        return values[0] == 10 ||
            (values[0] == 192 && values[1] == 168) ||
            (values[0] == 172 && values[1] >= 16 && values[1] <= 31);
    }
}

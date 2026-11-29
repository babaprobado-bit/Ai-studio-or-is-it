package com.pocketpcai;

import android.content.Context;
import android.net.nsd.NsdManager;
import android.net.nsd.NsdServiceInfo;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.nio.charset.StandardCharsets;
import java.util.Map;

final class LobbyDiscovery {
    interface Listener {
        void onFound(String name, String address, String fingerprint);
        void onError(String message);
    }

    private final NsdManager manager;
    private NsdManager.DiscoveryListener discoveryListener;
    private boolean active;
    private boolean stopRequested;

    LobbyDiscovery(Context context) {
        manager = (NsdManager) context.getSystemService(Context.NSD_SERVICE);
    }

    void start(Listener listener) {
        if (manager == null) {
            listener.onError("Wi-Fi discovery is not available on this device.");
            return;
        }
        stopRequested = false;
        discoveryListener = new NsdManager.DiscoveryListener() {
            @Override public void onDiscoveryStarted(String serviceType) {
                active = true;
                if (stopRequested) stopServiceDiscovery();
            }

            @Override public void onStartDiscoveryFailed(String serviceType, int errorCode) {
                active = false;
                if (!stopRequested) listener.onError("Could not search this Wi-Fi network (code " + errorCode + ").");
            }

            @Override public void onStopDiscoveryFailed(String serviceType, int errorCode) {
                active = false;
            }

            @Override public void onDiscoveryStopped(String serviceType) {
                active = false;
            }

            @Override public void onServiceLost(NsdServiceInfo serviceInfo) {}

            @Override public void onServiceFound(NsdServiceInfo serviceInfo) {
                if (stopRequested || !"_pocketpcai._tcp.".equals(serviceInfo.getServiceType())) return;
                manager.resolveService(serviceInfo, new NsdManager.ResolveListener() {
                    @Override public void onResolveFailed(NsdServiceInfo info, int errorCode) {}

                    @Override public void onServiceResolved(NsdServiceInfo info) {
                        if (stopRequested) return;
                        try {
                            Map<String, byte[]> attributes = info.getAttributes();
                            byte[] version = attributes.get("version");
                            byte[] pin = attributes.get("fingerprint");
                            if (version == null || !"1".equals(new String(version, StandardCharsets.UTF_8)) || pin == null) return;
                            String fingerprint = new String(pin, StandardCharsets.UTF_8).toUpperCase(java.util.Locale.ROOT);
                            if (!fingerprint.matches("[A-F0-9]{64}") || info.getPort() != 8787) return;

                            InetAddress resolvedHost = info.getHost();
                            if (!(resolvedHost instanceof Inet4Address)) return;
                            String host = resolvedHost.getHostAddress();
                            if (!isPrivateIpv4(host)) return;

                            String address = "https://" + host + ":" + info.getPort();
                            stop();
                            listener.onFound(info.getServiceName(), address, fingerprint);
                        } catch (Exception ignored) {}
                    }
                });
            }
        };
        try {
            manager.discoverServices("_pocketpcai._tcp.", NsdManager.PROTOCOL_DNS_SD, discoveryListener);
        } catch (Exception error) {
            stopRequested = true;
            discoveryListener = null;
            listener.onError("Could not start Wi-Fi discovery.");
        }
    }

    void stop() {
        stopRequested = true;
        if (active) stopServiceDiscovery();
    }

    private void stopServiceDiscovery() {
        if (manager == null || discoveryListener == null || !active) return;
        try {
            manager.stopServiceDiscovery(discoveryListener);
        } catch (Exception ignored) {}
        active = false;
    }

    private static boolean isPrivateIpv4(String address) {
        String[] parts = address.split("\\.", -1);
        if (parts.length != 4) return false;
        int[] octets = new int[4];
        try {
            for (int i = 0; i < parts.length; i++) {
                if (!parts[i].matches("[0-9]{1,3}") ||
                    (parts[i].length() > 1 && parts[i].startsWith("0"))) return false;
                octets[i] = Integer.parseInt(parts[i]);
                if (octets[i] > 255) return false;
            }
        } catch (NumberFormatException error) {
            return false;
        }
        return octets[0] == 10 ||
            (octets[0] == 192 && octets[1] == 168) ||
            (octets[0] == 172 && octets[1] >= 16 && octets[1] <= 31);
    }
}

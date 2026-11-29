package com.pocketpcai;

import android.content.Context;
import android.net.nsd.NsdManager;
import android.net.nsd.NsdServiceInfo;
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

    LobbyDiscovery(Context context) {
        manager = (NsdManager) context.getSystemService(Context.NSD_SERVICE);
    }

    void start(Listener listener) {
        if (manager == null) {
            listener.onError("Wi-Fi discovery is not available on this device.");
            return;
        }
        discoveryListener = new NsdManager.DiscoveryListener() {
            @Override public void onDiscoveryStarted(String serviceType) { active = true; }
            @Override public void onStartDiscoveryFailed(String serviceType, int errorCode) {
                active = false;
                listener.onError("Could not search this Wi-Fi network (code " + errorCode + ").");
            }
            @Override public void onStopDiscoveryFailed(String serviceType, int errorCode) {
                active = false;
                listener.onError("Could not stop Wi-Fi discovery.");
            }
            @Override public void onDiscoveryStopped(String serviceType) { active = false; }
            @Override public void onServiceLost(NsdServiceInfo serviceInfo) {}
            @Override public void onServiceFound(NsdServiceInfo serviceInfo) {
                if (!"_pocketpcai._tcp.".equals(serviceInfo.getServiceType())) return;
                manager.resolveService(serviceInfo, new NsdManager.ResolveListener() {
                    @Override public void onResolveFailed(NsdServiceInfo info, int errorCode) {}
                    @Override public void onServiceResolved(NsdServiceInfo info) {
                        try {
                            Map<String, byte[]> attributes = info.getAttributes();
                            byte[] version = attributes.get("version");
                            byte[] pin = attributes.get("fingerprint");
                            if (version == null || !"1".equals(new String(version, StandardCharsets.UTF_8)) || pin == null) return;
                            String fingerprint = new String(pin, StandardCharsets.UTF_8);
                            String address = "https://" + info.getHost().getHostAddress() + ":" + info.getPort();
                            listener.onFound(info.getServiceName(), address, fingerprint);
                        } catch (Exception ignored) {}
                    }
                });
            }
        };
        manager.discoverServices("_pocketpcai._tcp.", NsdManager.PROTOCOL_DNS_SD, discoveryListener);
    }

    void stop() {
        if (manager != null && discoveryListener != null && active) {
            try { manager.stopServiceDiscovery(discoveryListener); } catch (Exception ignored) {}
        }
        active = false;
        discoveryListener = null;
    }
}

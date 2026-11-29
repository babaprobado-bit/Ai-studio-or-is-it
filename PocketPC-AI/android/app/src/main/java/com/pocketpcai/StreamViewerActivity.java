package com.pocketpcai;

import android.app.Activity;
import android.app.AlertDialog;
import android.graphics.Color;
import android.os.Bundle;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

import okhttp3.Response;
import okhttp3.WebSocket;
import okhttp3.WebSocketListener;

import org.json.JSONObject;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public final class StreamViewerActivity extends Activity {
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private WebView webView;
    private TextView statusView;
    private volatile WebSocket signalSocket;
    private volatile PinnedClient api;
    private volatile JSONObject savedSession;
    private volatile boolean pageReady;
    private volatile boolean signalingStarted;
    private volatile boolean stopped;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().setStatusBarColor(Color.rgb(9, 13, 18));
        getWindow().setNavigationBarColor(Color.rgb(9, 13, 18));

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(Color.rgb(9, 13, 18));
        root.setPadding(12, 12, 12, 12);

        statusView = new TextView(this);
        statusView.setTextColor(Color.rgb(165, 203, 185));
        statusView.setTextSize(12);
        statusView.setText("Preparing secure live view…");
        root.addView(statusView, new LinearLayout.LayoutParams(-1, -2));

        webView = new WebView(this);
        webView.setBackgroundColor(Color.rgb(9, 13, 18));
        webView.getSettings().setJavaScriptEnabled(true);
        webView.getSettings().setMediaPlaybackRequiresUserGesture(false);
        webView.getSettings().setDomStorageEnabled(false);
        webView.getSettings().setAllowFileAccess(true);
        webView.getSettings().setAllowContentAccess(false);
        webView.getSettings().setAllowFileAccessFromFileURLs(false);
        webView.getSettings().setAllowUniversalAccessFromFileURLs(false);
        webView.addJavascriptInterface(new StreamBridge(), "PocketPCBridge");
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return !("file".equals(request.getUrl().getScheme()) &&
                    "/android_asset/stream-viewer.html".equals(request.getUrl().getPath()));
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                if ("file:///android_asset/stream-viewer.html".equals(url)) {
                    pageReady = true;
                    startSignaling();
                }
            }
        });
        root.addView(webView, new LinearLayout.LayoutParams(-1, 0, 1f));

        Button stop = new Button(this);
        stop.setText("Stop live stream");
        stop.setAllCaps(false);
        root.addView(stop, new LinearLayout.LayoutParams(-1, -2));
        stop.setOnClickListener(view -> {
            closeStream(true);
            finish();
        });
        setContentView(root);
        webView.loadUrl("file:///android_asset/stream-viewer.html");
    }

    private void startSignaling() {
        if (!pageReady || signalingStarted || stopped) return;
        signalingStarted = true;
        String address = getIntent().getStringExtra("address");
        String fingerprint = getIntent().getStringExtra("fingerprint");
        String token = getIntent().getStringExtra("token");
        if (address == null || fingerprint == null || token == null) {
            updateStatus("The saved secure session is incomplete.");
            finish();
            return;
        }

        io.execute(() -> {
            try {
                PinnedClient client = new PinnedClient(address, fingerprint);
                JSONObject session = new JSONObject();
                session.put("token", token);
                api = client;
                savedSession = session;
                JSONObject ticketResult = client.post("/api/stream/viewer-ticket", new JSONObject(), token);
                String ticket = ticketResult.getString("ticket");
                signalSocket = client.openSignalSocket(ticket, new WebSocketListener() {
                    @Override
                    public void onOpen(WebSocket webSocket, Response response) {
                        runOnUiThread(() -> {
                            if (stopped) return;
                            updateStatus("Secure signaling connected · waiting for Windows…");
                            webView.evaluateJavascript("window.viewerSocketReady && window.viewerSocketReady()", null);
                        });
                    }

                    @Override
                    public void onMessage(WebSocket webSocket, String text) {
                        String quoted = JSONObject.quote(text);
                        runOnUiThread(() -> {
                            if (webView != null && !stopped) {
                                webView.evaluateJavascript("window.onNativeSignal && window.onNativeSignal(" + quoted + ")", null);
                            }
                        });
                    }

                    @Override
                    public void onFailure(WebSocket webSocket, Throwable error, Response response) {
                        runOnUiThread(() -> updateStatus("Stream signaling failed: " +
                            (error.getMessage() == null ? "connection unavailable" : error.getMessage())));
                    }

                    @Override
                    public void onClosed(WebSocket webSocket, int code, String reason) {
                        runOnUiThread(() -> {
                            if (!stopped) updateStatus("Live stream disconnected.");
                        });
                    }
                });
            } catch (Exception error) {
                runOnUiThread(() -> {
                    updateStatus(error.getMessage() == null ? "Could not start the live stream." : error.getMessage());
                    signalingStarted = false;
                });
            }
        });
    }

    private final class StreamBridge {
        @JavascriptInterface
        public void sendSignal(String value) {
            if (value == null || value.length() > 64 * 1024) return;
            try {
                new JSONObject(value);
                WebSocket socket = signalSocket;
                if (socket != null) socket.send(value);
            } catch (Exception ignored) {}
        }

        @JavascriptInterface
        public void updateStatus(String value) {
            if (value != null) runOnUiThread(() -> StreamViewerActivity.this.updateStatus(value));
        }

        @JavascriptInterface
        public void requestMouseAction(String tool, int x, int y, String button, int clickCount) {
            if (!("mouse_move".equals(tool) || "mouse_click".equals(tool)) ||
                x < 0 || y < 0 || x > 16384 || y > 16384) return;
            JSONObject args = new JSONObject();
            try {
                args.put("x", x);
                args.put("y", y);
                if ("mouse_click".equals(tool)) {
                    if (!("left".equals(button) || "right".equals(button) || "middle".equals(button)) ||
                        clickCount < 1 || clickCount > 2) return;
                    args.put("button", button);
                    args.put("click_count", clickCount);
                }
            } catch (Exception ignored) { return; }
            proposeMouseAction(tool, args);
        }

        @JavascriptInterface
        public void requestMouseDrag(int fromX, int fromY, int toX, int toY, String button) {
            if (fromX < 0 || fromY < 0 || toX < 0 || toY < 0 ||
                fromX > 16384 || fromY > 16384 || toX > 16384 || toY > 16384 ||
                !("left".equals(button) || "right".equals(button) || "middle".equals(button))) return;
            JSONObject args = new JSONObject();
            try {
                args.put("from_x", fromX);
                args.put("from_y", fromY);
                args.put("to_x", toX);
                args.put("to_y", toY);
                args.put("button", button);
            } catch (Exception ignored) { return; }
            proposeMouseAction("mouse_drag", args);
        }
    }

    private void proposeMouseAction(String tool, JSONObject args) {
        PinnedClient client = api;
        JSONObject session = savedSession;
        if (client == null || session == null || stopped) return;
        io.execute(() -> {
            try {
                JSONObject body = new JSONObject();
                body.put("tool", tool);
                body.put("args", args);
                JSONObject response = client.post("/api/actions/propose", body, session.getString("token"));
                JSONObject proposal = response.getJSONObject("proposal");
                runOnUiThread(() -> showApprovalDialog(proposal));
            } catch (Exception error) {
                runOnUiThread(() -> updateStatus(error.getMessage() == null ? "Mouse request failed." : error.getMessage()));
            }
        });
    }

    private void showApprovalDialog(JSONObject proposal) {
        String id = proposal.optString("id");
        String tool = proposal.optString("tool").replace('_', ' ');
        String details = proposal.optJSONObject("args") == null ? "" : proposal.optJSONObject("args").toString();
        new AlertDialog.Builder(this)
            .setTitle("Approve " + tool + "?")
            .setMessage("This changes the connected PC.\\n\\n" + details + "\\n\\nNothing is sent until you approve.")
            .setNegativeButton("Deny", (dialog, which) -> denyAction(id))
            .setPositiveButton("Review & approve", (dialog, which) -> approveAction(id, tool))
            .show();
    }

    private void denyAction(String id) {
        runActionRequest(id, "deny");
    }

    private void approveAction(String id, String tool) {
        io.execute(() -> {
            try {
                JSONObject body = new JSONObject();
                body.put("confirm", true);
                api.post("/api/actions/" + id + "/approve", body, savedSession.getString("token"));
                runOnUiThread(() -> new AlertDialog.Builder(this)
                    .setTitle("Execute approved action?")
                    .setMessage("The action is approved but has not run yet.\\n\\n" + tool)
                    .setNegativeButton("Cancel approval", (dialog, which) -> runActionRequest(id, "cancel"))
                    .setPositiveButton("Execute now", (dialog, which) -> runActionRequest(id, "execute"))
                    .show());
            } catch (Exception error) {
                runOnUiThread(() -> updateStatus(error.getMessage() == null ? "Approval failed." : error.getMessage()));
            }
        });
    }

    private void runActionRequest(String id, String operation) {
        io.execute(() -> {
            try {
                JSONObject result = api.post("/api/actions/" + id + "/" + operation, new JSONObject(),
                    savedSession.getString("token"));
                runOnUiThread(() -> updateStatus("Mouse action " + operation + "."));
            } catch (Exception error) {
                runOnUiThread(() -> updateStatus(error.getMessage() == null ? "Action request failed." : error.getMessage()));
            }
        });
    }

    private void updateStatus(String value) {
        if (statusView != null) statusView.setText(value);
    }

    private void closeStream(boolean notifyPeer) {
        stopped = true;
        WebSocket socket = signalSocket;
        signalSocket = null;
        if (socket != null) {
            if (notifyPeer) socket.send("{\"type\":\"stop\"}");
            socket.close(1000, "Viewer stopped");
        }
        if (webView != null) {
            webView.evaluateJavascript("window.stopViewer && window.stopViewer()", null);
            webView.stopLoading();
        }
    }

    @Override
    protected void onStop() {
        closeStream(true);
        super.onStop();
    }

    @Override
    protected void onDestroy() {
        closeStream(false);
        if (webView != null) {
            webView.removeJavascriptInterface("PocketPCBridge");
            webView.destroy();
            webView = null;
        }
        io.shutdownNow();
        super.onDestroy();
    }
}

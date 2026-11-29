package com.pocketpcai;

import android.app.Activity;
import android.content.Intent;
import android.app.AlertDialog;
import android.net.nsd.NsdManager;
import android.net.nsd.NsdServiceInfo;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Matrix;
import android.graphics.Color;
import android.graphics.Typeface;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.text.InputType;
import android.view.MotionEvent;
import android.view.View;
import android.widget.Button;
import android.widget.EditText;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import org.json.JSONObject;

import com.google.mlkit.vision.barcode.common.Barcode;
import com.google.mlkit.vision.codescanner.GmsBarcodeScanner;
import com.google.mlkit.vision.codescanner.GmsBarcodeScannerOptions;
import com.google.mlkit.vision.codescanner.GmsBarcodeScanning;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public final class MainActivity extends Activity {
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final Runnable livePreviewTick = () -> refreshScreenInternal(true);

    private EditText addressInput;
    private EditText fingerprintInput;
    private EditText codeInput;
    private LobbyDiscovery lobbyDiscovery;
    private boolean lobbyDiscoveryActive;
    private Runnable lobbyDiscoveryTimeout;
    private EditText nameInput;
    private EditText textInput;
    private TextView statusView;
    private TextView sessionTitle;
    private LinearLayout pairingPanel;
    private LinearLayout controlPanel;
    private ImageView screenImage;
    private Button livePreviewButton;
    private JSONObject savedSession;
    private PinnedClient api;
    private boolean livePreviewRunning = false;
    private boolean screenshotInFlight = false;
    private float pointerDownX;
    private float pointerDownY;
    private boolean pointerMoved;
    private Runnable pendingSingleClick;
    private long pendingTapTime;
    private int pendingTapX;
    private int pendingTapY;

    private int dp(float value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().setStatusBarColor(Color.rgb(17, 21, 27));
        getWindow().setNavigationBarColor(Color.rgb(17, 21, 27));
        buildInterface();
        savedSession = SessionStore.load(this);
        if (savedSession != null) {
            addressInput.setText(savedSession.optString("address"));
            fingerprintInput.setText(savedSession.optString("fingerprint"));
            nameInput.setText(savedSession.optString("deviceName", "Android phone"));
            connectSavedSession();
        } else {
            showPairing();
        }
    }

    private void buildInterface() {
        ScrollView scroll = new ScrollView(this);
        scroll.setFillViewport(true);
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setPadding(dp(18), dp(24), dp(18), dp(28));
        root.setBackgroundColor(Color.rgb(17, 21, 27));
        scroll.addView(root);
        setContentView(scroll);

        TextView brand = text("POCKETPC AI", 11, Color.rgb(145, 190, 172), true);
        brand.setLetterSpacing(0.14f);
        root.addView(brand);

        TextView title = text("Remote session", 29, Color.rgb(238, 241, 243), true);
        LinearLayout.LayoutParams titleParams = new LinearLayout.LayoutParams(-1, -2);
        titleParams.topMargin = dp(9);
        root.addView(title, titleParams);

        TextView intro = text("Secure connection to your Windows PC", 13, Color.rgb(143, 155, 166), false);
        LinearLayout.LayoutParams introParams = new LinearLayout.LayoutParams(-1, -2);
        introParams.topMargin = dp(5);
        root.addView(intro, introParams);

        statusView = text("Not paired", 12, Color.rgb(205, 190, 143), true);
        LinearLayout.LayoutParams statusParams = new LinearLayout.LayoutParams(-1, -2);
        statusParams.topMargin = dp(18);
        root.addView(statusView, statusParams);

        pairingPanel = new LinearLayout(this);
        pairingPanel.setOrientation(LinearLayout.VERTICAL);
        stylePanel(pairingPanel);
        LinearLayout.LayoutParams pairingParams = new LinearLayout.LayoutParams(-1, -2);
        pairingParams.topMargin = dp(20);
        root.addView(pairingPanel, pairingParams);

        pairingPanel.addView(heading("Pair this phone"));
        pairingPanel.addView(hint("Scan the QR shown in the Windows lobby, or find the PC on the same Wi-Fi and enter its one-time lobby code."));
        Button scanQrButton = button("Scan lobby QR");
        pairingPanel.addView(scanQrButton);
        scanQrButton.setOnClickListener(view -> scanLobbyQr());
        Button findPcButton = button("Find PC on this Wi-Fi");
        pairingPanel.addView(findPcButton);
        findPcButton.setOnClickListener(view -> discoverLobby());

        addressInput = input("https://192.168.1.20:8787", InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        fingerprintInput = input("SHA-256 certificate fingerprint", InputType.TYPE_CLASS_TEXT);
        codeInput = input("6-digit pairing code", InputType.TYPE_CLASS_NUMBER | InputType.TYPE_NUMBER_VARIATION_PASSWORD);
        nameInput = input("Device name", InputType.TYPE_CLASS_TEXT);
        nameInput.setText("Android phone");
        pairingPanel.addView(addressInput);
        pairingPanel.addView(fingerprintInput);
        pairingPanel.addView(codeInput);
        pairingPanel.addView(nameInput);
        Button pairButton = button("Pair securely");
        pairingPanel.addView(pairButton);
        pairButton.setOnClickListener(view -> pairDevice());

        controlPanel = new LinearLayout(this);
        controlPanel.setOrientation(LinearLayout.VERTICAL);
        stylePanel(controlPanel);
        LinearLayout.LayoutParams controlParams = new LinearLayout.LayoutParams(-1, -2);
        controlParams.topMargin = dp(20);
        root.addView(controlPanel, controlParams);

        sessionTitle = heading("Windows workstation");
        controlPanel.addView(sessionTitle);

        LinearLayout desktopActions = new LinearLayout(this);
        desktopActions.setOrientation(LinearLayout.HORIZONTAL);
        Button screenshotButton = button("Refresh screen");
        Button windowsButton = button("Open windows");
        screenshotButton.setTextSize(10);
        windowsButton.setTextSize(10);
        desktopActions.addView(screenshotButton, weightParams());
        desktopActions.addView(windowsButton, weightParams());
        controlPanel.addView(desktopActions);
        screenshotButton.setOnClickListener(view -> refreshScreen());
        windowsButton.setOnClickListener(view -> readWindows());

        livePreviewButton = button("Start live preview · ~1 fps");
        livePreviewButton.setBackgroundTintList(android.content.res.ColorStateList.valueOf(Color.rgb(56, 76, 69)));
        livePreviewButton.setTextColor(Color.rgb(213, 230, 221));
        controlPanel.addView(livePreviewButton);
        livePreviewButton.setOnClickListener(view -> toggleLivePreview());

        Button webRtcButton = button("Open low-latency live stream");
        controlPanel.addView(webRtcButton);
        webRtcButton.setOnClickListener(view -> {
            if (savedSession == null) return;
            Intent intent = new Intent(this, StreamViewerActivity.class);
            intent.putExtra("address", savedSession.optString("address"));
            intent.putExtra("fingerprint", savedSession.optString("fingerprint"));
            intent.putExtra("token", savedSession.optString("token"));
            startActivity(intent);
        });

        screenImage = new ImageView(this);
        screenImage.setBackgroundColor(Color.rgb(9, 13, 18));
        screenImage.setScaleType(ImageView.ScaleType.FIT_CENTER);
        LinearLayout.LayoutParams imageParams = new LinearLayout.LayoutParams(-1, dp(250));
        imageParams.topMargin = dp(12);
        controlPanel.addView(screenImage, imageParams);
        screenImage.setOnTouchListener((view, event) -> {
            if (screenImage.getDrawable() == null) return true;
            if (event.getAction() == MotionEvent.ACTION_DOWN) {
                pointerDownX = event.getX();
                pointerDownY = event.getY();
                pointerMoved = false;
                return true;
            }
            if (event.getAction() == MotionEvent.ACTION_MOVE) {
                float dx = event.getX() - pointerDownX;
                float dy = event.getY() - pointerDownY;
                if (Math.sqrt(dx * dx + dy * dy) > dp(12)) pointerMoved = true;
                return true;
            }
            if (event.getAction() != MotionEvent.ACTION_UP) return true;

            float[] point = { event.getX(), event.getY() };
            float[] startPoint = { pointerDownX, pointerDownY };
            Matrix inverse = new Matrix();
            if (!screenImage.getImageMatrix().invert(inverse)) return true;
            inverse.mapPoints(point);
            inverse.mapPoints(startPoint);
            float x = point[0];
            float y = point[1];
            float startX = startPoint[0];
            float startY = startPoint[1];
            float imageWidth = screenImage.getDrawable().getIntrinsicWidth();
            float imageHeight = screenImage.getDrawable().getIntrinsicHeight();
            if (x < 0 || y < 0 || x >= imageWidth || y >= imageHeight ||
                startX < 0 || startY < 0 || startX >= imageWidth || startY >= imageHeight) return true;

            int targetX = Math.round(x);
            int targetY = Math.round(y);
            boolean longPress = event.getEventTime() - event.getDownTime() >= 500;
            if (pointerMoved) {
                cancelPendingTap();
                requestAction("mouse_drag", mouseDragArgs(
                    Math.round(startX), Math.round(startY), targetX, targetY, "left"));
            } else if (longPress) {
                cancelPendingTap();
                requestAction("mouse_click", mouseClickArgs(targetX, targetY, "right", 1));
            } else {
                handleScreenTap(targetX, targetY, event.getEventTime());
            }
            return true;
        });

        controlPanel.addView(hint("Drag to move or resize · Tap for left-click · Double-tap for double-click · Hold for right-click. Each action needs approval."));

        LinearLayout keyRow = new LinearLayout(this);
        keyRow.setOrientation(LinearLayout.HORIZONTAL);
        Button enterButton = smallButton("Enter");
        Button tabButton = smallButton("Tab");
        Button escapeButton = smallButton("Esc");
        keyRow.addView(enterButton, weightParams());
        keyRow.addView(tabButton, weightParams());
        keyRow.addView(escapeButton, weightParams());
        controlPanel.addView(keyRow);
        enterButton.setOnClickListener(view -> requestKey("Enter"));
        tabButton.setOnClickListener(view -> requestKey("Tab"));
        escapeButton.setOnClickListener(view -> requestKey("Escape"));

        textInput = input("Text to type on the computer", InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_MULTI_LINE | InputType.TYPE_TEXT_FLAG_CAP_SENTENCES);
        controlPanel.addView(textInput);
        Button sendText = button("Request keyboard input");
        controlPanel.addView(sendText);
        sendText.setOnClickListener(view -> {
            String value = textInput.getText().toString();
            if (!value.trim().isEmpty()) {
                JSONObject args = new JSONObject();
                try { args.put("text", value); } catch (Exception ignored) {}
                requestAction("type_text", args);
            }
        });

        Button revokeButton = button("Disconnect & revoke phone access");
        revokeButton.setBackgroundTintList(android.content.res.ColorStateList.valueOf(Color.rgb(92, 51, 53)));
        revokeButton.setTextColor(Color.rgb(245, 224, 224));
        controlPanel.addView(revokeButton);
        revokeButton.setOnClickListener(view -> revokeDevice());

        showPairing();
    }

    private LinearLayout.LayoutParams weightParams() {
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(0, -2, 1f);
        params.setMargins(dp(3), 0, dp(3), 0);
        return params;
    }

    private Button smallButton(String label) {
        Button button = button(label);
        button.setTextSize(11);
        return button;
    }

    private void stylePanel(LinearLayout panel) {
        panel.setPadding(dp(14), dp(14), dp(14), dp(14));
        panel.setBackgroundColor(Color.rgb(26, 33, 41));
    }

    private TextView text(String value, float size, int color, boolean bold) {
        TextView view = new TextView(this);
        view.setText(value);
        view.setTextSize(size);
        view.setTextColor(color);
        if (bold) view.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
        return view;
    }

    private TextView heading(String value) {
        TextView view = text(value, 17, Color.rgb(230, 235, 237), true);
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(-1, -2);
        params.bottomMargin = dp(10);
        view.setLayoutParams(params);
        return view;
    }

    private TextView hint(String value) {
        TextView view = text(value, 11, Color.rgb(145, 157, 168), false);
        view.setLineSpacing(dp(3), 1f);
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(-1, -2);
        params.bottomMargin = dp(10);
        view.setLayoutParams(params);
        return view;
    }

    private EditText input(String placeholder, int inputType) {
        EditText field = new EditText(this);
        boolean multiline = (inputType & InputType.TYPE_TEXT_FLAG_MULTI_LINE) != 0;
        field.setSingleLine(!multiline);
        field.setHint(placeholder);
        field.setTextSize(12);
        field.setTextColor(Color.rgb(233, 238, 240));
        field.setHintTextColor(Color.rgb(111, 124, 137));
        field.setInputType(inputType);
        field.setPadding(dp(11), dp(8), dp(11), dp(8));
        field.setBackgroundTintList(android.content.res.ColorStateList.valueOf(Color.rgb(75, 91, 101)));
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(-1, -2);
        params.bottomMargin = dp(8);
        field.setLayoutParams(params);
        return field;
    }

    private Button button(String label) {
        Button button = new Button(this);
        button.setText(label);
        button.setAllCaps(false);
        button.setTextSize(12);
        button.setTextColor(Color.rgb(16, 29, 23));
        button.setBackgroundTintList(android.content.res.ColorStateList.valueOf(Color.rgb(157, 197, 179)));
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(-1, -2);
        params.topMargin = dp(7);
        button.setLayoutParams(params);
        return button;
    }

    private void showPairing() {
        pairingPanel.setVisibility(View.VISIBLE);
        controlPanel.setVisibility(View.GONE);
    }

    private void showControls() {
        pairingPanel.setVisibility(View.GONE);
        controlPanel.setVisibility(View.VISIBLE);
        statusView.setText("Paired · HTTPS certificate pinned");
        sessionTitle.setText("Connected to " + savedSession.optString("address"));
    }

    private void runIo(Runnable task) {
        io.execute(task);
    }

    private JSONObject mouseClickArgs(int x, int y, String button, int clickCount) {
        JSONObject args = new JSONObject();
        try {
            args.put("x", x);
            args.put("y", y);
            args.put("button", button);
            args.put("click_count", clickCount);
        } catch (Exception ignored) {}
        return args;
    }

    private void handleScreenTap(int x, int y, long eventTime) {
        if (pendingSingleClick != null) {
            long elapsed = eventTime - pendingTapTime;
            float dx = x - pendingTapX;
            float dy = y - pendingTapY;
            if (elapsed >= 0 && elapsed <= 360 && Math.sqrt(dx * dx + dy * dy) <= dp(24)) {
                mainHandler.removeCallbacks(pendingSingleClick);
                pendingSingleClick = null;
                pendingTapTime = 0;
                requestAction("mouse_click", mouseClickArgs(x, y, "left", 2));
                return;
            }
            flushPendingTap();
        }

        pendingTapX = x;
        pendingTapY = y;
        pendingTapTime = eventTime;
        pendingSingleClick = () -> {
            pendingSingleClick = null;
            pendingTapTime = 0;
            requestAction("mouse_click", mouseClickArgs(x, y, "left", 1));
        };
        mainHandler.postDelayed(pendingSingleClick, 360);
    }

    private void flushPendingTap() {
        if (pendingSingleClick == null) return;
        mainHandler.removeCallbacks(pendingSingleClick);
        pendingSingleClick = null;
        pendingTapTime = 0;
        requestAction("mouse_click", mouseClickArgs(pendingTapX, pendingTapY, "left", 1));
    }

    private void cancelPendingTap() {
        if (pendingSingleClick == null) return;
        mainHandler.removeCallbacks(pendingSingleClick);
        pendingSingleClick = null;
        pendingTapTime = 0;
    }

    private JSONObject mouseMoveArgs(int x, int y) {
        JSONObject args = new JSONObject();
        try {
            args.put("x", x);
            args.put("y", y);
        } catch (Exception ignored) {}
        return args;
    }

    private JSONObject mouseDragArgs(int fromX, int fromY, int toX, int toY, String button) {
        JSONObject args = new JSONObject();
        try {
            args.put("from_x", fromX);
            args.put("from_y", fromY);
            args.put("to_x", toX);
            args.put("to_y", toY);
            args.put("button", button);
        } catch (Exception ignored) {}
        return args;
    }

    private void requestKey(String key) {
        JSONObject args = new JSONObject();
        try { args.put("key", key); } catch (Exception ignored) {}
        requestAction("key_press", args);
    }

    private void scanLobbyQr() {
        GmsBarcodeScannerOptions options = new GmsBarcodeScannerOptions.Builder()
            .setBarcodeFormats(Barcode.FORMAT_QR_CODE)
            .build();
        GmsBarcodeScanner scanner = GmsBarcodeScanning.getClient(this, options);
        setStatus("Opening QR scanner…", false);
        scanner.startScan()
            .addOnSuccessListener(this, barcode -> {
                try {
                    JSONObject lobby = LobbyQrParser.parse(barcode.getRawValue());
                    addressInput.setText(lobby.getString("address"));
                    fingerprintInput.setText(lobby.getString("fingerprint"));
                    codeInput.setText(lobby.getString("code"));
                    setStatus("QR loaded. Check the Windows address, then pair securely.", false);
                } catch (Exception error) {
                    setStatus("This is not a valid PocketPC AI lobby QR code.", true);
                }
            })
            .addOnCanceledListener(this, () -> setStatus("QR scan cancelled.", false))
            .addOnFailureListener(this, error -> setStatus("QR scanner unavailable: " + error.getMessage(), true));
    }

    private void discoverLobby() {
        if (lobbyDiscovery != null) lobbyDiscovery.stop();
        if (lobbyDiscoveryTimeout != null) mainHandler.removeCallbacks(lobbyDiscoveryTimeout);
        lobbyDiscovery = new LobbyDiscovery(this);
        lobbyDiscoveryActive = true;
        setStatus("Searching for PocketPC AI on this Wi-Fi…", false);
        lobbyDiscovery.start(new LobbyDiscovery.Listener() {
            @Override public void onFound(String name, String address, String fingerprint) {
                runOnUiThread(() -> {
                    lobbyDiscoveryActive = false;
                    if (lobbyDiscoveryTimeout != null) mainHandler.removeCallbacks(lobbyDiscoveryTimeout);
                    addressInput.setText(address);
                    fingerprintInput.setText(fingerprint);
                    setStatus("Found " + name + ". Enter the six-digit lobby code.", false);
                });
                lobbyDiscovery.stop();
            }
            @Override public void onError(String message) {
                runOnUiThread(() -> {
                    lobbyDiscoveryActive = false;
                    if (lobbyDiscoveryTimeout != null) mainHandler.removeCallbacks(lobbyDiscoveryTimeout);
                    setStatus(message, true);
                });
            }
        });
        lobbyDiscoveryTimeout = () -> {
            if (lobbyDiscoveryActive && lobbyDiscovery != null) {
                lobbyDiscoveryActive = false;
                lobbyDiscovery.stop();
                setStatus("No PocketPC AI PC found. Check the same Wi-Fi and open the Windows lobby.", true);
            }
        };
        mainHandler.postDelayed(lobbyDiscoveryTimeout, 12000);
    }

    private void pairDevice() {
        String address = addressInput.getText().toString().trim();
        String fingerprint = fingerprintInput.getText().toString().trim();
        String code = codeInput.getText().toString().trim();
        String deviceName = nameInput.getText().toString().trim();
        if (code.length() != 6 || deviceName.isEmpty()) {
            setStatus("Enter the 6-digit code and a device name.", true);
            return;
        }
        setStatus("Verifying the Windows certificate and pairing code…", false);
        runIo(() -> {
            try {
                PinnedClient client = new PinnedClient(address, fingerprint);
                JSONObject body = new JSONObject();
                body.put("code", code);
                body.put("deviceName", deviceName);
                JSONObject result = client.post("/api/pair", body, null);
                JSONObject device = result.getJSONObject("device");
                JSONObject session = new JSONObject();
                session.put("address", address.endsWith("/") ? address.substring(0, address.length() - 1) : address);
                session.put("fingerprint", fingerprint);
                session.put("token", result.getString("token"));
                session.put("deviceId", device.getString("id"));
                session.put("deviceName", device.getString("name"));
                SessionStore.save(this, session);
                savedSession = session;
                api = client;
                runOnUiThread(() -> {
                    codeInput.setText("");
                    showControls();
                    setStatus("Phone paired securely.", false);
                    refreshScreen();
                });
            } catch (Exception error) {
                runOnUiThread(() -> setStatus(error.getMessage(), true));
            }
        });
    }

    private void connectSavedSession() {
        setStatus("Checking saved secure session…", false);
        runIo(() -> {
            try {
                PinnedClient client = new PinnedClient(
                    savedSession.getString("address"),
                    savedSession.getString("fingerprint")
                );
                client.get("/api/session", savedSession.getString("token"));
                api = client;
                runOnUiThread(() -> {
                    showControls();
                    setStatus("Secure session restored.", false);
                    refreshScreen();
                });
            } catch (Exception error) {
                SessionStore.clear(this);
                savedSession = null;
                api = null;
                runOnUiThread(() -> {
                    showPairing();
                    setStatus("Saved session is unavailable. Pair again: " + error.getMessage(), true);
                });
            }
        });
    }

    private void toggleLivePreview() {
        if (livePreviewRunning) {
            stopLivePreview();
            setStatus("Live preview stopped.", false);
            return;
        }
        if (api == null || savedSession == null) return;
        livePreviewRunning = true;
        livePreviewButton.setText("Stop live preview");
        setStatus("Live snapshots active · approximately 1 frame per second.", false);
        refreshScreenInternal(true);
    }

    private void stopLivePreview() {
        livePreviewRunning = false;
        mainHandler.removeCallbacks(livePreviewTick);
        if (livePreviewButton != null) livePreviewButton.setText("Start live preview · ~1 fps");
    }

    private void refreshScreen() {
        refreshScreenInternal(false);
    }

    private void refreshScreenInternal(boolean liveCycle) {
        if (api == null || savedSession == null) return;
        if (screenshotInFlight) {
            if (liveCycle && livePreviewRunning) mainHandler.postDelayed(livePreviewTick, 250);
            return;
        }
        screenshotInFlight = true;
        runIo(() -> {
            try {
                JSONObject result = api.post("/api/read/screenshot", new JSONObject(),
                    savedSession.getString("token"));
                JSONObject image = result.optJSONObject("image");
                if (image == null) throw new IllegalStateException(result.optString("text", "No screen image returned."));
                byte[] decoded = android.util.Base64.decode(image.getString("data"), android.util.Base64.DEFAULT);
                Bitmap bitmap = BitmapFactory.decodeByteArray(decoded, 0, decoded.length);
                if (bitmap == null) throw new IllegalStateException("The screenshot could not be decoded.");
                runOnUiThread(() -> {
                    screenshotInFlight = false;
                    screenImage.setImageBitmap(bitmap);
                    if (liveCycle && livePreviewRunning) {
                        setStatus("Live snapshots active · approximately 1 frame per second.", false);
                        mainHandler.postDelayed(livePreviewTick, 1000);
                    } else if (!liveCycle) {
                        setStatus("Desktop snapshot updated.", false);
                    }
                });
            } catch (Exception error) {
                runOnUiThread(() -> {
                    screenshotInFlight = false;
                    if (liveCycle) stopLivePreview();
                    setStatus(error.getMessage(), true);
                });
            }
        });
    }


    private void readWindows() {
        if (api == null || savedSession == null) return;
        setStatus("Reading open windows…", false);
        runIo(() -> {
            try {
                JSONObject result = api.post("/api/read/windows", new JSONObject(),
                    savedSession.getString("token"));
                String details = result.optString("text", "No window information returned.");
                runOnUiThread(() -> new AlertDialog.Builder(this)
                    .setTitle("Open windows")
                    .setMessage(details.isEmpty() ? "No window information returned." : details)
                    .setPositiveButton("Close", null)
                    .show());
            } catch (Exception error) {
                runOnUiThread(() -> setStatus(error.getMessage(), true));
            }
        });
    }

    private void requestAction(String tool, JSONObject args) {
        if (api == null || savedSession == null) return;
        runIo(() -> {
            try {
                JSONObject body = new JSONObject();
                body.put("tool", tool);
                body.put("args", args);
                JSONObject response = api.post("/api/actions/propose", body,
                    savedSession.getString("token"));
                JSONObject proposal = response.getJSONObject("proposal");
                runOnUiThread(() -> showApprovalDialog(proposal));
            } catch (Exception error) {
                runOnUiThread(() -> setStatus(error.getMessage(), true));
            }
        });
    }

    private void showApprovalDialog(JSONObject proposal) {
        String id = proposal.optString("id");
        String tool = proposal.optString("tool").replace('_', ' ');
        String details = proposal.optJSONObject("args") == null
            ? "" : proposal.optJSONObject("args").toString();
        new AlertDialog.Builder(this)
            .setTitle("Approve " + tool + "?")
            .setMessage("This changes the connected PC.\n\n" + details + "\n\nNothing is sent until you approve.")
            .setNegativeButton("Deny", (dialog, which) -> denyAction(id))
            .setPositiveButton("Review & approve", (dialog, which) -> approveAction(id, tool))
            .show();
    }

    private void denyAction(String id) {
        runIo(() -> {
            try {
                api.post("/api/actions/" + id + "/deny", new JSONObject(), savedSession.getString("token"));
                runOnUiThread(() -> setStatus("Action denied.", false));
            } catch (Exception error) {
                runOnUiThread(() -> setStatus(error.getMessage(), true));
            }
        });
    }

    private void approveAction(String id, String tool) {
        runIo(() -> {
            try {
                JSONObject body = new JSONObject();
                body.put("confirm", true);
                api.post("/api/actions/" + id + "/approve", body, savedSession.getString("token"));
                runOnUiThread(() -> new AlertDialog.Builder(this)
                    .setTitle("Execute approved action?")
                    .setMessage("The action is approved but has not run yet.\n\n" + tool)
                    .setNegativeButton("Cancel approval", (dialog, which) -> cancelAction(id))
                    .setPositiveButton("Execute now", (dialog, which) -> executeAction(id))
                    .show());
            } catch (Exception error) {
                runOnUiThread(() -> setStatus(error.getMessage(), true));
            }
        });
    }

    private void cancelAction(String id) {
        runIo(() -> {
            try {
                api.post("/api/actions/" + id + "/cancel", new JSONObject(), savedSession.getString("token"));
                runOnUiThread(() -> setStatus("Approval cancelled. Nothing was sent.", false));
            } catch (Exception error) {
                runOnUiThread(() -> setStatus(error.getMessage(), true));
            }
        });
    }

    private void executeAction(String id) {
        runIo(() -> {
            try {
                api.post("/api/actions/" + id + "/execute", new JSONObject(), savedSession.getString("token"));
                runOnUiThread(() -> setStatus("Approved action executed.", false));
            } catch (Exception error) {
                runOnUiThread(() -> setStatus(error.getMessage(), true));
            }
        });
    }

    private void revokeDevice() {
        if (api == null || savedSession == null) return;
        new AlertDialog.Builder(this)
            .setTitle("Revoke this phone?")
            .setMessage("The Windows agent will remove this phone's access token.")
            .setNegativeButton("Keep paired", null)
            .setPositiveButton("Revoke access", (dialog, which) -> {
                stopLivePreview();
                runIo(() -> {
                    try {
                        api.post("/api/unpair", new JSONObject(), savedSession.getString("token"));
                    } catch (Exception ignored) {
                        // Clear the local session even if the Windows PC is currently unavailable.
                    }
                    SessionStore.clear(this);
                    savedSession = null;
                    api = null;
                    runOnUiThread(() -> {
                        screenImage.setImageDrawable(null);
                        showPairing();
                        setStatus("Phone access revoked locally.", false);
                    });
                });
            })
            .show();
    }

    private void setStatus(String value, boolean error) {
        statusView.setText(value == null ? "Request failed." : value);
        statusView.setTextColor(error ? Color.rgb(232, 150, 150) : Color.rgb(157, 197, 179));
    }

    @Override
    protected void onStop() {
        boolean wasLive = livePreviewRunning;
        stopLivePreview();
        cancelPendingTap();
        if (wasLive && statusView != null) {
            setStatus("Live preview paused while the app is in the background.", false);
        }
        super.onStop();
    }

    @Override
    protected void onDestroy() {
        if (lobbyDiscovery != null) lobbyDiscovery.stop();
        stopLivePreview();
        mainHandler.removeCallbacksAndMessages(null);
        io.shutdownNow();
        super.onDestroy();
    }
}
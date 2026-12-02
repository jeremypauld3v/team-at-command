package com.teamatcommand.app;

import android.content.Intent;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import androidx.core.content.ContextCompat;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private volatile boolean keepAliveActive = false;
    private int lastSafeTopDp = 34;

    public class TacNativeBridge {
        @JavascriptInterface
        public void setKeepAlive(final boolean active, final String statusText) {
            keepAliveActive = active;
            runOnUiThread(() -> {
                try {
                    Intent svc = new Intent(MainActivity.this, TacKeepAliveService.class);
                    if (active) {
                        svc.setAction(TacKeepAliveService.ACTION_START);
                        svc.putExtra(
                            TacKeepAliveService.EXTRA_STATUS,
                            statusText != null ? statusText : "AI agents are working..."
                        );
                        ContextCompat.startForegroundService(MainActivity.this, svc);
                        if (bridge != null && bridge.getWebView() != null) {
                            bridge.getWebView().resumeTimers();
                            bridge.getWebView().setNetworkAvailable(true);
                        }
                    } else {
                        svc.setAction(TacKeepAliveService.ACTION_STOP);
                        startService(svc);
                    }
                } catch (Throwable ignored) {
                    // Safe fallback on restricted background start states
                }
            });
        }
    }

    private void applyImmersiveFullscreen() {
        Window window = getWindow();
        if (window == null) return;

        window.setStatusBarColor(Color.TRANSPARENT);
        window.setNavigationBarColor(Color.parseColor("#191411"));
        window.getDecorView().setBackgroundColor(Color.parseColor("#191411"));

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            WindowManager.LayoutParams lp = window.getAttributes();
            lp.layoutInDisplayCutoutMode =
                WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            window.setAttributes(lp);
        }

        WindowCompat.setDecorFitsSystemWindows(window, false);
        View decorView = window.getDecorView();
        WindowInsetsControllerCompat controller =
            WindowCompat.getInsetsController(window, decorView);
        if (controller != null) {
            controller.setSystemBarsBehavior(
                WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            );
            controller.hide(
                WindowInsetsCompat.Type.statusBars() | WindowInsetsCompat.Type.navigationBars()
            );
        }
    }

    private boolean lastImeOpen = false;

    private void pushSafeTopToWebView(final boolean imeVisible) {
        WebView webView = (this.bridge != null) ? this.bridge.getWebView() : null;
        if (webView == null) return;
        final int topDp = this.lastSafeTopDp;
        final String kbFlag = imeVisible ? "true" : "false";
        webView.post(() -> webView.evaluateJavascript(
            "(function(){ try { var r = document.documentElement; if (r) { r.classList.add('is-native-android'); r.style.setProperty('--tac-safe-top', '" + topDp + "px'); window.__tacImeOpen = " + kbFlag + "; window.dispatchEvent(new CustomEvent('tac-ime-change', { detail: { open: " + kbFlag + " } })); } } catch(_e){} })()",
            null
        ));
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        applyImmersiveFullscreen();

        View contentView = findViewById(android.R.id.content);
        if (contentView != null) {
            contentView.setBackgroundColor(Color.parseColor("#191411"));
            ViewCompat.setOnApplyWindowInsetsListener(contentView, (v, insets) -> {
                Insets ime = insets.getInsets(WindowInsetsCompat.Type.ime());
                Insets cutout = insets.getInsets(WindowInsetsCompat.Type.displayCutout());
                Insets statusBar = insets.getInsetsIgnoringVisibility(WindowInsetsCompat.Type.statusBars());
                float density = Math.max(1f, v.getResources().getDisplayMetrics().density);
                int rawTopPx = Math.max(cutout.top, statusBar.top);
                int computedDp = Math.max(32, Math.round(rawTopPx / density));
                if (computedDp != lastSafeTopDp) {
                    lastSafeTopDp = computedDp;
                }
                int imeBottom = Math.max(0, ime.bottom);
                lastImeOpen = imeBottom > 0;
                v.setPadding(0, 0, 0, imeBottom);
                pushSafeTopToWebView(lastImeOpen);
                // Consume IME inset here so Chromium WebView never double-subtracts keyboard height!
                return new WindowInsetsCompat.Builder(insets)
                    .setInsets(WindowInsetsCompat.Type.ime(), Insets.NONE)
                    .build();
            });
        }

        if (this.bridge != null && this.bridge.getWebView() != null) {
            WebView wv = this.bridge.getWebView();
            wv.setBackgroundColor(Color.parseColor("#191411"));
            wv.addJavascriptInterface(new TacNativeBridge(), "TacNative");

            WebSettings settings = wv.getSettings();
            settings.setTextZoom(100);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                settings.setAlgorithmicDarkeningAllowed(false);
            } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                @SuppressWarnings("deprecation")
                int forceDarkOff = WebSettings.FORCE_DARK_OFF;
                settings.setForceDark(forceDarkOff);
            }
            wv.postDelayed(() -> pushSafeTopToWebView(lastImeOpen), 350);
            wv.postDelayed(() -> pushSafeTopToWebView(lastImeOpen), 1200);
        }

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView webView = (bridge != null) ? bridge.getWebView() : null;
                if (webView != null) {
                    webView.evaluateJavascript(
                        "(function(){ try { return typeof window.__tacHandleAndroidBack === 'function' ? Boolean(window.__tacHandleAndroidBack()) : false; } catch(_e) { return false; } })()",
                        value -> {
                            if (!"true".equals(value)) {
                                moveTaskToBack(true);
                            }
                        }
                    );
                } else {
                    moveTaskToBack(true);
                }
            }
        });
    }

    @Override
    public void onPause() {
        super.onPause();
        if (keepAliveActive && this.bridge != null && this.bridge.getWebView() != null) {
            this.bridge.getWebView().resumeTimers();
            this.bridge.getWebView().setNetworkAvailable(true);
        }
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            applyImmersiveFullscreen();
            pushSafeTopToWebView(lastImeOpen);
        }
    }

    @Override
    public void onResume() {
        super.onResume();
        applyImmersiveFullscreen();
        if (this.bridge != null && this.bridge.getWebView() != null) {
            this.bridge.getWebView().resumeTimers();
            this.bridge.getWebView().setNetworkAvailable(true);
        }
        pushSafeTopToWebView(lastImeOpen);
    }
}

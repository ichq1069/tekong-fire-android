package com.ichq1069.tekongfire;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.os.Bundle;
import android.util.Log;
import android.webkit.ConsoleMessage;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

/** 安卓版主界面：WebView 加载本机回环服务提供的移动端 Web UI。 */
public class MainActivity extends Activity {
    private WebView webView;
    private AppApi api;
    private LocalApiServer localServer;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        webView = new WebView(this);
        webView.setBackgroundColor(Color.rgb(243, 244, 246));
        WebSettings ws = webView.getSettings();
        ws.setJavaScriptEnabled(true);
        ws.setDomStorageEnabled(true);
        ws.setAllowFileAccess(false);
        ws.setAllowContentAccess(false);
        ws.setSupportZoom(false);
        ws.setBuiltInZoomControls(false);
        ws.setDisplayZoomControls(false);
        ws.setTextZoom(100);
        ws.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        ws.setCacheMode(WebSettings.LOAD_NO_CACHE);
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                String u = request != null && request.getUrl() != null ? request.getUrl().toString() : "";
                return !u.startsWith("http://127.0.0.1:");
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return !(url != null && url.startsWith("http://127.0.0.1:"));
            }
        });
        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onConsoleMessage(ConsoleMessage cm) {
                try { Log.d("TKWeb", cm.message() + " @" + cm.lineNumber()); } catch (Exception ignore) {}
                return true;
            }
        });
        setContentView(webView);

        api = new AppApi(this);
        api.init();
        try {
            localServer = new LocalApiServer(this, api::handle);
            int port = localServer.start();
            webView.loadUrl("http://127.0.0.1:" + port + "/index.html");
        } catch (Exception e) {
            String msg = String.valueOf(e.getMessage()).replace("<", "&lt;");
            webView.loadDataWithBaseURL(null,
                    "<html><body style='font-family:sans-serif;padding:24px'><h3>启动失败</h3><p>" + msg + "</p></body></html>",
                    "text/html", "utf-8", null);
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (api != null) api.onActivityResult(requestCode, resultCode, data);
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (api != null) api.onRequestPermissionsResult(requestCode, permissions, grantResults);
    }

    @Override
    public void onBackPressed() {
        if (webView == null) {
            super.onBackPressed();
            return;
        }
        webView.evaluateJavascript("(window.__tkBack ? window.__tkBack() : 'exit')", value -> {
            if (value == null || value.contains("exit")) finish();
        });
    }

    @Override
    protected void onPause() {
        if (webView != null) webView.evaluateJavascript("window.__tkPause && window.__tkPause()", null);
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) webView.evaluateJavascript("window.__tkResume && window.__tkResume()", null);
    }

    @Override
    protected void onDestroy() {
        if (isFinishing()) {
            try { if (localServer != null) localServer.stop(); } catch (Exception ignore) {}
            try { if (api != null) api.shutdown(); } catch (Exception ignore) {}
        }
        super.onDestroy();
    }
}

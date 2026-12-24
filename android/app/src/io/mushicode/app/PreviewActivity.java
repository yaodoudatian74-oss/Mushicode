package io.mushicode.app;

import android.app.Activity;
import android.os.Bundle;
import android.view.WindowManager;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.util.Map;

/** Runs a web page or game the agent wrote, served from its project folder. */
public final class PreviewActivity extends Activity {
    static final String PROJECT = "project";
    static final String PATH = "path";

    private WebView web;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        File root = new File(new Home(this).projects, getIntent().getStringExtra(PROJECT));
        // One origin per project, so saved game data does not mix. `.invalid`
        // never exists on the internet, and https is what modules need.
        String origin = "p" + Integer.toHexString(root.getName().hashCode()) + ".invalid";
        web = new WebView(this);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.getSettings().setMediaPlaybackRequiresUserGesture(false);
        // Without a chrome client, alert() and confirm() do nothing.
        web.setWebChromeClient(new WebChromeClient());
        web.setWebViewClient(new WebViewClient() {
            // A page that uses up the memory must not take the session with it.
            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                finish();
                return true;
            }

            @Override
            public WebResourceResponse shouldInterceptRequest(
                    WebView view, WebResourceRequest request) {
                if (!origin.equals(request.getUrl().getHost())) return null;
                String path = String.valueOf(request.getUrl().getPath());
                File file = Home.inside(root, path);
                if (file != null && file.isDirectory()) file = new File(file, "index.html");
                try {
                    if (file == null) throw new IOException("missing");
                    return new WebResourceResponse(ProjectsProvider.mimeType(file), "utf-8", 200,
                            "OK", Map.of("Cache-Control", "no-store"), new FileInputStream(file));
                } catch (IOException missing) {
                    return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found",
                            Map.of(), new java.io.ByteArrayInputStream(new byte[0]));
                }
            }
        });
        setContentView(web);
        web.loadUrl(new android.net.Uri.Builder().scheme("https").authority(origin)
                .path(getIntent().getStringExtra(PATH)).build().toString());
    }

    @Override
    protected void onPause() {
        super.onPause();
        web.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
    }

    @Override
    protected void onDestroy() {
        web.destroy();
        super.onDestroy();
    }
}

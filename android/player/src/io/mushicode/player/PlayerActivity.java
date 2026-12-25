package io.mushicode.player;

import android.app.Activity;
import android.os.Bundle;
import android.view.WindowManager;
import android.webkit.MimeTypeMap;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.Map;

/** Plays the game packed under {@code assets/www}. */
public final class PlayerActivity extends Activity {
    private static final String ORIGIN = "game.invalid";
    private WebView web;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        web = new WebView(this);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.getSettings().setMediaPlaybackRequiresUserGesture(false);
        web.setWebChromeClient(new WebChromeClient());
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(
                    WebView view, WebResourceRequest request) {
                if (!ORIGIN.equals(request.getUrl().getHost())) return null;
                String path = String.valueOf(request.getUrl().getPath());
                if (path.endsWith("/")) path += "index.html";
                String type = MimeTypeMap.getSingleton().getMimeTypeFromExtension(
                        path.substring(path.lastIndexOf('.') + 1).toLowerCase(java.util.Locale.ROOT));
                if (path.endsWith(".js") || path.endsWith(".mjs")) type = "text/javascript";
                try {
                    return new WebResourceResponse(type == null ? "application/octet-stream" : type,
                            "utf-8", getAssets().open("www" + path));
                } catch (IOException missing) {
                    return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found",
                            Map.of(), new ByteArrayInputStream(new byte[0]));
                }
            }
        });
        setContentView(web);
        web.loadUrl("https://" + ORIGIN + "/index.html");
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
}

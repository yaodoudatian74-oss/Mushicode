package io.mushicode.app;

import android.app.Activity;
import android.net.Uri;
import android.os.Bundle;
import android.view.WindowManager;
import android.webkit.ConsoleMessage;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashSet;
import java.util.Map;
import java.util.Set;

/** Runs a web page or game the agent wrote, served from its project folder. */
public final class PreviewActivity extends Activity {
    static final String PROJECT = "project";
    static final String PATH = "path";

    /** Hidden, so it is not listed, kept for undo, or counted as a change. */
    static final String ERRORS = ".preview-errors.txt";
    private static final int MOST_ERRORS = 20;
    private static final int LONGEST_ERROR = 300;

    private WebView web;
    private final Set<String> errors = new LinkedHashSet<>();
    private File log;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        File root = new File(new Home(this).projects, getIntent().getStringExtra(PROJECT));
        // Each play starts a new record.
        log = new File(root, ERRORS);
        log.delete();
        // One origin per project, so saved game data does not mix. `.invalid`
        // never exists on the internet, and https is what modules need.
        String origin = "p" + Integer.toHexString(root.getName().hashCode()) + ".invalid";
        web = new WebView(this);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.getSettings().setMediaPlaybackRequiresUserGesture(false);
        // Without a chrome client, alert() and confirm() do nothing.
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onConsoleMessage(ConsoleMessage message) {
                if (message.messageLevel() == ConsoleMessage.MessageLevel.ERROR) {
                    String source = Uri.parse(message.sourceId()).getPath();
                    record(message.message() + " (" + source + ":" + message.lineNumber() + ")");
                }
                return false;
            }
        });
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
                    // Browsers ask for an icon no page has to have.
                    if (!path.equals("/favicon.ico")) {
                        runOnUiThread(() -> record("ファイルが見つかりません: " + path));
                    }
                    return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found",
                            Map.of(), new java.io.ByteArrayInputStream(new byte[0]));
                }
            }
        });
        setContentView(web);
        web.loadUrl(new Uri.Builder().scheme("https").authority(origin)
                .path(getIntent().getStringExtra(PATH)).build().toString());
    }

    private void record(String error) {
        if (errors.size() >= MOST_ERRORS) return;
        if (!errors.add(error.substring(0, Math.min(error.length(), LONGEST_ERROR)))) return;
        try (OutputStream out = new FileOutputStream(log)) {
            out.write(String.join("\n", errors).getBytes(StandardCharsets.UTF_8));
        } catch (IOException ignored) {
            // A record that cannot be kept must not stop the game.
        }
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

package io.mushicode.app;

import android.content.Context;
import android.net.Uri;
import android.webkit.ConsoleMessage;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.util.LinkedHashSet;
import java.util.Map;
import java.util.Set;

/** Runs a project's pages in a WebView and collects what goes wrong in them. */
final class PageServer {
    /** A sound library every page may load without having the file. */
    static final String SOUND = "mushi-sound.js";
    /** The base that Tonbo's quick games are written on, served the same way. */
    static final String GAME = "mushi-game.js";
    private static final int MOST_ERRORS = 20;
    private static final int LONGEST_ERROR = 300;

    /** Told, on the main thread, about each new error. */
    interface Errors {
        void changed(String all);

        default void gone() {}
    }

    private final Set<String> errors = new LinkedHashSet<>();
    private final Errors told;

    private PageServer(Errors told) {
        this.told = told;
    }

    /**
     * Loads {@code path} of {@code root} into {@code web}. Pages with different
     * {@code realm}s do not share saved data.
     */
    static void load(WebView web, File root, String path, String realm, Errors told) {
        Context context = web.getContext();
        PageServer page = new PageServer(told);
        // One origin per project, so saved game data does not mix. `.invalid`
        // never exists on the internet, and https is what modules need.
        String origin = realm + Integer.toHexString(root.getName().hashCode()) + ".invalid";
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.getSettings().setMediaPlaybackRequiresUserGesture(false);
        // Without a chrome client, alert() and confirm() do nothing.
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onConsoleMessage(ConsoleMessage message) {
                if (message.messageLevel() == ConsoleMessage.MessageLevel.ERROR) {
                    String source = Uri.parse(message.sourceId()).getPath();
                    page.record(message.message() + " (" + source + ":" + message.lineNumber() + ")");
                }
                return false;
            }
        });
        web.setWebViewClient(new WebViewClient() {
            // A page that uses up the memory must not take the session with it.
            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                told.gone();
                return true;
            }

            @Override
            public WebResourceResponse shouldInterceptRequest(
                    WebView view, WebResourceRequest request) {
                if (!origin.equals(request.getUrl().getHost())) return null;
                String wanted = String.valueOf(request.getUrl().getPath());
                File file = Home.inside(root, wanted);
                if (file != null && file.isDirectory()) file = new File(file, "index.html");
                try {
                    for (String library : new String[] {SOUND, GAME}) {
                        if (file == null && wanted.endsWith("/" + library)) {
                            return reply("text/javascript", context.getAssets().open(library));
                        }
                    }
                    if (file == null) throw new IOException("missing");
                    return reply(ProjectsProvider.mimeType(file), new FileInputStream(file));
                } catch (IOException missing) {
                    // Browsers ask for an icon no page has to have.
                    if (!wanted.equals("/favicon.ico")) {
                        view.post(() -> page.record("ファイルが見つかりません: " + wanted));
                    }
                    return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found",
                            Map.of(), new ByteArrayInputStream(new byte[0]));
                }
            }
        });
        web.loadUrl(new Uri.Builder().scheme("https").authority(origin).path(path)
                .build().toString());
    }

    private static WebResourceResponse reply(String type, java.io.InputStream body) {
        return new WebResourceResponse(type, "utf-8", 200, "OK",
                Map.of("Cache-Control", "no-store"), body);
    }

    private void record(String error) {
        if (errors.size() >= MOST_ERRORS) return;
        if (!errors.add(error.substring(0, Math.min(error.length(), LONGEST_ERROR)))) return;
        told.changed(String.join("\n", errors));
    }
}

package life.whitedog.game;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.PowerManager;
import android.os.SystemClock;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.provider.MediaStore;
import android.util.Base64;
import android.util.Log;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.ConsoleMessage;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;

/** Shows the game full screen and keeps its saves in the app's private storage. */
public final class MainActivity extends Activity {
    private static final String TAG = "WhiteDogLife";
    private static final String HOST = "appassets.local";
    private static final int LOW_QUALITY_AFTER = 2;
    private static final int GIVE_UP_AFTER = 4;
    private static final long CRASH_WINDOW_MS = 10 * 60_000;
    private WebView web;
    private int crashes;
    private long firstCrash;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        WindowManager.LayoutParams p = getWindow().getAttributes();
        p.preferredRefreshRate = 60f;
        if (Build.VERSION.SDK_INT >= 28) {
            p.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
        }
        getWindow().setAttributes(p);
        start();
        if (Build.VERSION.SDK_INT >= 29) {
            PowerManager power = getSystemService(PowerManager.class);
            power.addThermalStatusListener(status -> js("window.__thermal&&__thermal(" + status + ")"));
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private void start() {
        web = new WebView(this);
        web.setBackgroundColor(0xFF1C2A22);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setTextZoom(100);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        web.setVerticalScrollBarEnabled(false);
        web.setHorizontalScrollBarEnabled(false);
        web.addJavascriptInterface(new Bridge(), "Native");
        web.setWebViewClient(new Assets());
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onConsoleMessage(ConsoleMessage m) {
                Log.i(TAG, m.messageLevel() + " " + m.message() + " @" + m.lineNumber());
                return true;
            }
        });
        WebView.setWebContentsDebuggingEnabled((getApplicationInfo().flags & 2) != 0);
        setContentView(web);
        web.loadUrl("https://" + HOST + "/index.html" + (crashes >= LOW_QUALITY_AFTER ? "?q=low" : ""));
        hideBars();
    }

    /** Tells the player what to try when the page cannot be kept running. */
    private void giveUp() {
        if (isFinishing()) return;
        new AlertDialog.Builder(this)
            .setTitle(R.string.stopped_title)
            .setMessage(R.string.stopped_text)
            .setCancelable(false)
            .setPositiveButton(R.string.retry, (d, w) -> {
                // Still counted as failing, so the light graphics stay on.
                crashes = LOW_QUALITY_AFTER;
                firstCrash = SystemClock.elapsedRealtime();
                start();
            })
            .setNegativeButton(R.string.close, (d, w) -> finish())
            .show();
    }

    private void js(String code) {
        runOnUiThread(() -> { if (web != null) web.evaluateJavascript(code, null); });
    }

    private void hideBars() {
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            WindowInsetsController c = getWindow().getInsetsController();
            if (c != null) {
                c.hide(WindowInsets.Type.systemBars());
                c.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            }
        } else {
            getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
        }
    }

    @Override
    public void onWindowFocusChanged(boolean focus) {
        super.onWindowFocusChanged(focus);
        if (focus) hideBars();
    }

    @Override
    protected void onPause() {
        // The page saves first; only then are its timers stopped.
        final WebView w = web;
        if (w != null) w.evaluateJavascript("window.__pause&&__pause()", v -> { if (!resumed && w == web) w.onPause(); });
        resumed = false;
        super.onPause();
    }

    private boolean resumed;

    @Override
    protected void onResume() {
        super.onResume();
        resumed = true;
        if (web != null) web.onResume();
        js("window.__resume&&__resume()");
        hideBars();
    }

    @Override
    protected void onDestroy() {
        if (web != null) web.destroy();
        web = null;
        super.onDestroy();
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (web == null) finish();
        else web.evaluateJavascript("window.__back?__back():false", v -> { if (!"true".equals(v)) finish(); });
    }

    /** Serves the packaged files to the page; everything else on the network is refused. */
    private final class Assets extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
            Uri u = req.getUrl();
            if (!HOST.equals(u.getHost())) {
                return reply(403, "Forbidden", "text/plain", new ByteArrayInputStream(new byte[0]));
            }
            String path = u.getPath() == null || u.getPath().equals("/") ? "index.html" : u.getPath().substring(1);
            try {
                return reply(200, "OK", mime(path), getAssets().open("www/" + path));
            } catch (IOException e) {
                return reply(404, "Not Found", "text/plain", new ByteArrayInputStream(new byte[0]));
            }
        }

        private WebResourceResponse reply(int code, String reason, String type, InputStream body) {
            Map<String, String> h = new HashMap<>();
            h.put("Cache-Control", "no-store");
            boolean text = type.startsWith("text/");
            return new WebResourceResponse(type, text ? "utf-8" : null, code, reason, h, body);
        }

        private String mime(String p) {
            if (p.endsWith(".html")) return "text/html";
            if (p.endsWith(".js")) return "text/javascript";
            if (p.endsWith(".css")) return "text/css";
            if (p.endsWith(".webp")) return "image/webp";
            if (p.endsWith(".png")) return "image/png";
            return "application/octet-stream";
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
            if (HOST.equals(req.getUrl().getHost())) return false;
            startActivity(new Intent(Intent.ACTION_VIEW, req.getUrl()));
            return true;
        }

        @Override
        public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            // Out of memory or a driver crash: start the page again from the last save.
            long now = SystemClock.elapsedRealtime();
            if (crashes == 0 || now - firstCrash > CRASH_WINDOW_MS) {
                crashes = 0;
                firstCrash = now;
            }
            crashes++;
            Log.w(TAG, "renderer gone, crashed=" + detail.didCrash() + ", times=" + crashes);
            setContentView(new View(MainActivity.this));
            view.destroy();
            web = null;
            if (crashes < GIVE_UP_AFTER) start();
            else giveUp();
            return true;
        }
    }

    /** What the page may ask of the phone. */
    private final class Bridge {
        private File file(String name) throws IOException {
            if (!name.matches("[a-z][a-z.]{0,30}")) throw new IOException("bad name");
            File dir = new File(getFilesDir(), "save");
            if (!dir.isDirectory() && !dir.mkdirs()) throw new IOException("no save directory");
            return new File(dir, name + ".json");
        }

        @JavascriptInterface
        public String load(String name) {
            try (FileInputStream in = new FileInputStream(file(name))) {
                byte[] b = new byte[(int) in.getChannel().size()];
                int n = 0;
                for (int r; n < b.length && (r = in.read(b, n, b.length - n)) > 0; ) n += r;
                return new String(b, 0, n, StandardCharsets.UTF_8);
            } catch (IOException e) {
                return "";
            }
        }

        /** Writes to a temporary file first, so a power cut leaves the old save in place. */
        @JavascriptInterface
        public synchronized boolean save(String name, String text) {
            try {
                File f = file(name);
                File tmp = new File(f.getPath() + ".tmp");
                try (FileOutputStream out = new FileOutputStream(tmp)) {
                    out.write(text.getBytes(StandardCharsets.UTF_8));
                    out.getFD().sync();
                }
                return tmp.renameTo(f);
            } catch (IOException e) {
                Log.e(TAG, "save " + name, e);
                return false;
            }
        }

        @JavascriptInterface
        public boolean remove(String name) {
            try {
                File f = file(name);
                return !f.exists() || f.delete();
            } catch (IOException e) {
                return false;
            }
        }

        @JavascriptInterface
        public void vibrate(int ms) {
            Vibrator v = getSystemService(Vibrator.class);
            if (v != null && v.hasVibrator()) {
                v.vibrate(VibrationEffect.createOneShot(Math.max(1, Math.min(ms, 200)), VibrationEffect.DEFAULT_AMPLITUDE));
            }
        }

        @JavascriptInterface
        public void copy(String text) {
            runOnUiThread(() -> getSystemService(ClipboardManager.class)
                .setPrimaryClip(ClipData.newPlainText("WHITE DOG LIFE", text)));
        }

        /** Adds a photo to the phone's gallery (Android 10 and later need no permission). */
        @JavascriptInterface
        public boolean photo(String base64) {
            if (Build.VERSION.SDK_INT < 29) return false;
            ContentValues v = new ContentValues();
            v.put(MediaStore.Images.Media.DISPLAY_NAME, "whitedog_" + System.currentTimeMillis() + ".jpg");
            v.put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg");
            v.put(MediaStore.Images.Media.RELATIVE_PATH, "Pictures/WhiteDogLife");
            Uri u = getContentResolver().insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, v);
            if (u == null) return false;
            try (OutputStream out = getContentResolver().openOutputStream(u)) {
                out.write(Base64.decode(base64, Base64.DEFAULT));
                return true;
            } catch (IOException | NullPointerException e) {
                getContentResolver().delete(u, null, null);
                return false;
            }
        }
    }
}

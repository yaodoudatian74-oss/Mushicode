package io.mushicode.app;

import android.app.Activity;
import android.os.Handler;
import android.os.Looper;
import android.view.ViewGroup;
import android.webkit.WebView;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.function.Consumer;
import org.json.JSONException;
import org.json.JSONTokener;

/**
 * Plays a project's {@code index.html} behind the screen for a few seconds and
 * reports the errors it ran into and what {@code checks.js} found wrong.
 */
final class Playtest {
    private static final long MILLIS = 8500;
    private static boolean running;

    private Playtest() {}

    /** Calls {@code done} on the main thread with the problems, "" when there were none. */
    static void run(Activity activity, File root, Consumer<String> done) {
        if (running || !new File(root, "index.html").isFile()) {
            done.accept("");
            return;
        }
        String checks;
        try (InputStream in = activity.getAssets().open("checks.js")) {
            ByteArrayOutputStream all = new ByteArrayOutputStream();
            byte[] chunk = new byte[8192];
            for (int n; (n = in.read(chunk)) > 0; ) all.write(chunk, 0, n);
            checks = new String(all.toByteArray(), StandardCharsets.UTF_8);
        } catch (IOException broken) {
            done.accept("");
            return;
        }
        running = true;
        String[] found = {""};
        WebView web = new WebView(activity);
        ViewGroup screen = activity.findViewById(android.R.id.content);
        // Under the app's own page: drawn, so animations run, but not seen.
        screen.addView(web, 0);
        PageServer.load(web, root, "index.html", "test", new PageServer.Errors() {
            @Override
            public void changed(String all) {
                found[0] = all;
            }
        });
        Handler main = new Handler(Looper.getMainLooper());
        main.postDelayed(() -> web.evaluateJavascript(checks, null), 1500);
        main.postDelayed(() -> web.evaluateJavascript("(window.__mushi||[]).join('\\n')", json -> {
            screen.removeView(web);
            web.destroy();
            running = false;
            done.accept((found[0] + "\n" + text(json)).trim());
        }), MILLIS);
    }

    /** The string in {@code evaluateJavascript}'s answer, "" for anything else. */
    private static String text(String json) {
        try {
            Object value = new JSONTokener(json).nextValue();
            return value instanceof String ? (String) value : "";
        } catch (JSONException broken) {
            return "";
        }
    }
}

package io.mushicode.app;

import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import android.widget.Toast;
import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Signing in to Sakana AI through the browser: {@code mushi login} waits for the
 * sign-in page to hand it a key, which then becomes the app's saved key.
 */
final class Login {
    /** The screen to tell, on the main thread. */
    interface Screen {
        /** The page to sign in on. */
        void onLoginPage(String url);

        void onLoggedIn();
    }

    /** The waiting {@code mushi login}, null when none is. Touched on the main thread. */
    private static Process waiting;

    static Screen screen;

    static boolean running() {
        return waiting != null;
    }

    static void cancel() {
        if (waiting != null) waiting.destroy();
        waiting = null;
    }

    /** Starts over if a sign-in is already waiting; {@code form} is the settings screen's. */
    static void start(Context context, JSONObject form) throws IOException {
        cancel();
        Process process = new Home(context).login();
        waiting = process;
        // Android may freeze an app behind the browser, unless a service is up.
        SessionService.begin(context);
        Handler main = new Handler(Looper.getMainLooper());
        new Thread(() -> {
            try (BufferedReader out = new BufferedReader(
                    new InputStreamReader(process.getInputStream(), StandardCharsets.UTF_8))) {
                for (String line; (line = out.readLine()) != null; ) {
                    String url = line.trim();
                    if (url.startsWith("https://") && url.contains("/cli-auth?")) {
                        main.post(() -> {
                            if (waiting == process && screen != null) screen.onLoginPage(url);
                        });
                    }
                }
            } catch (IOException ended) {
                // The exit status says how it went.
            }
            int code;
            try {
                code = process.waitFor();
            } catch (InterruptedException e) {
                code = -1;
            }
            int status = code;
            main.post(() -> finish(context, process, form, status));
        }, "mushi-login").start();
    }

    private static void finish(Context context, Process process, JSONObject form, int status) {
        // Cancelled, or replaced by a newer attempt.
        if (waiting != process) return;
        waiting = null;
        if (SessionService.current == null) SessionService.end(context);
        boolean saved = false;
        if (status == 0) {
            try {
                Home home = new Home(context);
                String key = home.takeLoginKey();
                if (key != null) {
                    home.save(form.put("provider", "sakana").put("key", key));
                    saved = true;
                }
            } catch (IOException | JSONException e) {
                // Reported below.
            }
        }
        // A plain toast also shows while the browser is still in front.
        Toast.makeText(context,
                saved ? "ログインできました。Mushi Code に戻ってください"
                        : "ログインできませんでした。もう一度お試しください",
                Toast.LENGTH_LONG).show();
        if (saved && screen != null) screen.onLoggedIn();
    }
}

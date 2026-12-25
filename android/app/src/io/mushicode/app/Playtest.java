package io.mushicode.app;

import android.app.Activity;
import android.os.Handler;
import android.os.Looper;
import android.view.ViewGroup;
import android.webkit.WebView;
import java.io.File;
import java.util.function.Consumer;

/**
 * Plays a project's {@code index.html} behind the screen for a few seconds,
 * tapping around, and reports the errors it ran into.
 */
final class Playtest {
    private static final long MILLIS = 8000;
    private static boolean running;

    /** Taps buttons and points of the screen, the way a first player would. */
    private static final String TAP = "(function(){var i=0,t=setInterval(function(){"
            + "var b=document.querySelectorAll('button,[onclick],a[href^=\"#\"]');"
            + "var x=innerWidth*[.5,.2,.8,.5,.5][i%5],y=innerHeight*[.5,.7,.7,.85,.3][i%5];"
            + "var e=b.length&&i%2?b[(i>>1)%b.length]:document.elementFromPoint(x,y);"
            + "if(e){var o={bubbles:true,cancelable:true,clientX:x,clientY:y,pointerId:1};"
            + "try{e.dispatchEvent(new PointerEvent('pointerdown',o));"
            + "e.dispatchEvent(new PointerEvent('pointerup',o));"
            + "if(e.click)e.click();}catch(n){console.error(String(n))}}"
            + "dispatchEvent(new KeyboardEvent('keydown',{key:[' ','ArrowLeft','ArrowRight'][i%3]}));"
            + "if(++i>10)clearInterval(t)},500)})()";

    private Playtest() {}

    /** Calls {@code done} on the main thread with the errors, "" when there were none. */
    static void run(Activity activity, File root, Consumer<String> done) {
        if (running || !new File(root, "index.html").isFile()) {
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
        main.postDelayed(() -> web.evaluateJavascript(TAP, null), 1500);
        main.postDelayed(() -> {
            screen.removeView(web);
            web.destroy();
            running = false;
            done.accept(found[0]);
        }, MILLIS);
    }
}

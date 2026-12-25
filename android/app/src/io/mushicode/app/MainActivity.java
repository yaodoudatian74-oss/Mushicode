package io.mushicode.app;

import android.Manifest;
import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.DocumentsContract;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.File;
import java.io.IOException;
import java.util.ArrayDeque;
import java.util.Arrays;
import java.util.Comparator;
import java.util.Deque;
import java.util.concurrent.atomic.AtomicBoolean;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** The one screen: {@code assets/index.html} around the running session. */
public final class MainActivity extends Activity implements Session.Listener, Login.Screen {
    private static final int MAX_LISTED_FILES = 500;
    private static final int PICK_IMAGE = 1;

    private WebView web;
    private Home home;
    private Tools tools;
    /** Whether this screen is what the user sees. */
    volatile boolean inFront;
    /** Set for one start: continue the last conversation, from this time on. */
    private long resumeSince;
    /** Set while a delivery is queued, so a burst of output becomes one update. */
    private final AtomicBoolean delivering = new AtomicBoolean();

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        home = new Home(this);
        WebView.setWebContentsDebuggingEnabled(
                (getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE)
                        != 0);
        web = new WebView(this);
        web.setBackgroundColor(0xFF101410);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.getSettings().setTextZoom(100);
        web.setWebViewClient(new WebViewClient() {
            // This page holds the bridge, so nothing else may ever load in it.
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                openInBrowser(request.getUrl());
                return true;
            }

            // Android may take the page's memory; the session is not in it.
            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                recreate();
                return true;
            }
        });
        web.addJavascriptInterface(new Bridge(), "Android");
        tools = new Tools(this, home);
        web.addJavascriptInterface(tools, "Tool");
        setContentView(web);
        Login.screen = this;
        web.loadUrl("file:///android_asset/index.html");
        if (Build.VERSION.SDK_INT >= 33) {
            requestPermissions(new String[] {Manifest.permission.POST_NOTIFICATIONS}, 0);
        }
    }

    @Override
    protected void onDestroy() {
        if (SessionService.current != null) SessionService.current.detach(this);
        if (Login.screen == this) Login.screen = null;
        web.destroy();
        super.onDestroy();
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        if (result != RESULT_OK || data == null) return;
        if (request != PICK_IMAGE) {
            tools.result(request, data);
            return;
        }
        Uri picture = data.getData();
        File project = home.project();
        // A large photo takes a moment to shrink.
        new Thread(() -> {
            try {
                call("attached", Attachment.save(getContentResolver(), picture, project));
            } catch (IOException | RuntimeException e) {
                tell("画像を読み込めませんでした");
            }
        }).start();
    }

    /** A page played just now may have left errors. */
    @Override
    protected void onResume() {
        super.onResume();
        inFront = true;
        call("played", "");
    }

    @Override
    protected void onPause() {
        inFront = false;
        super.onPause();
    }

    /** Loads the phone's model, which takes a while, and then runs {@code then}. */
    private void wake(Runnable then) {
        call("waking", LocalModel.chosen(this).name);
        SessionService.begin(this);
        LocalModel.ensure(getApplicationContext(), () -> runOnUiThread(() -> {
            call("waking", "");
            then.run();
        }), reason -> runOnUiThread(() -> {
            call("waking", "");
            SessionService.end(this);
            call("failed", reason);
        }));
    }

    /** Starts over in the open project. */
    void reopen() {
        stopSession();
        call("restart", null);
    }

    /** Starts over, continuing the conversation with the service now chosen. */
    void reopenResuming() {
        Session session = SessionService.current;
        resumeSince = session == null ? 0 : session.startedAt;
        stopSession();
        call("resumed", null);
    }

    /** Back closes a panel first, then leaves the session running behind. */
    @Override
    public void onBackPressed() {
        web.evaluateJavascript("ui.back()", handled -> {
            if (!"true".equals(handled)) moveTaskToBack(true);
        });
    }

    private void openInBrowser(Uri uri) {
        String scheme = uri.getScheme();
        if (!"https".equals(scheme) && !"http".equals(scheme)) return;
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, uri));
        } catch (android.content.ActivityNotFoundException none) {
            tell("ブラウザが見つかりません");
        }
    }

    void tell(String message) {
        call("toast", message);
    }

    void call(String function, Object argument) {
        String json = argument instanceof String ? JSONObject.quote((String) argument)
                : String.valueOf(argument);
        runOnUiThread(() -> web.evaluateJavascript("ui." + function + "(" + json + ")", null));
    }

    @Override
    public void onOutput() {
        if (delivering.compareAndSet(false, true)) runOnUiThread(this::deliver);
    }

    private void deliver() {
        delivering.set(false);
        Session session = SessionService.current;
        if (session == null) return;
        byte[] output = session.takeOutput();
        if (output.length > 0) {
            web.evaluateJavascript(
                    "ui.output('" + Base64.encodeToString(output, Base64.NO_WRAP) + "')", null);
        }
    }

    @Override
    public void onExit(int code) {
        runOnUiThread(() -> {
            Session session = SessionService.current;
            if (session == null || session.running()) return;
            deliver();
            SessionService.current = null;
            SessionService.end(this);
            call("exited", code);
        });
    }

    @Override
    public void onLoginPage(String url) {
        call("loginPage", url);
        openInBrowser(Uri.parse(url));
    }

    @Override
    public void onLoggedIn() {
        stopSession();
        call("restart", null);
    }

    /** Ends the session to start another, for which the service stays. */
    private void stopSession() {
        if (SessionService.current != null) SessionService.current.stop();
        SessionService.current = null;
    }

    /** What {@code index.html} may ask for. Called on a WebView thread. */
    private final class Bridge {
        @JavascriptInterface
        public String state() throws JSONException {
            return new JSONObject()
                    .put("configured", home.configured())
                    .put("provider", home.provider())
                    .put("savedKeys", new JSONArray(home.savedKeys()))
                    .put("think", getSharedPreferences("settings", MODE_PRIVATE)
                            .getBoolean("think", false))
                    .put("model", home.get("model", ""))
                    .put("url", home.get("url", ""))
                    .put("long", home.longContext())
                    .put("commands", home.get("commands", "on").equals("on"))
                    .put("project", home.project().getName())
                    .put("projects", new JSONArray(home.projectNames()))
                    .toString();
        }

        /** Shows the running session, or starts one, on a screen of this size. */
        @JavascriptInterface
        public void start(int cols, int rows) {
            runOnUiThread(() -> {
                Session session = SessionService.current;
                if (session == null && home.provider().equals("local")
                        && !LocalModel.ready(MainActivity.this)) {
                    wake(() -> start(cols, rows));
                    return;
                }
                try {
                    if (session == null) {
                        session = home.start(cols, rows, resumeSince > 0);
                        if (resumeSince > 0) session.startedAt = resumeSince;
                        resumeSince = 0;
                        SessionService.current = session;
                        SessionService.begin(MainActivity.this);
                    }
                    session.attach(MainActivity.this);
                    session.resize(cols, rows);
                    onOutput();
                    // It may have ended before anyone listened.
                    if (!session.running()) onExit(session.exitCode());
                } catch (IOException e) {
                    SessionService.end(MainActivity.this);
                    tell("起動できませんでした: " + e.getMessage());
                }
            });
        }

        @JavascriptInterface
        public void write(String text) {
            runOnUiThread(() -> {
                if (SessionService.current != null) SessionService.current.write(text);
            });
        }

        @JavascriptInterface
        public void resize(int cols, int rows) {
            runOnUiThread(() -> {
                if (SessionService.current != null) SessionService.current.resize(cols, rows);
            });
        }

        @JavascriptInterface
        public void save(String form) {
            runOnUiThread(() -> {
                try {
                    Login.cancel();
                    home.save(new JSONObject(form));
                    stopSession();
                    // The model's memory is free for other apps again.
                    if (!home.provider().equals("local")) LocalModel.stop();
                    call("restart", null);
                } catch (JSONException e) {
                    tell("保存できませんでした");
                }
            });
        }

        /** Signs in to Sakana AI in the browser, keeping the form's other answers. */
        @JavascriptInterface
        public void login(String form) {
            runOnUiThread(() -> {
                try {
                    Login.start(getApplicationContext(), new JSONObject(form));
                } catch (IOException | JSONException e) {
                    tell("ログインを始められませんでした");
                }
            });
        }

        /** The conversation for the chat screen; see {@link Chat#read}. */
        @JavascriptInterface
        public String chat(String cleared, String seen) {
            Session session = SessionService.current;
            long since = session == null ? 0 : session.startedAt;
            return Chat.read(home.project(), Math.max(since, Long.parseLong(cleared)), seen);
        }

        /** Opens the built-in browser, at {@code url} when it is a web address. */
        @JavascriptInterface
        public void browse(String url) {
            Intent open = new Intent(MainActivity.this, BrowserActivity.class);
            if (url.startsWith("https://") || url.startsWith("http://")) {
                open.putExtra(BrowserActivity.URL, url);
            }
            runOnUiThread(() -> startActivity(open));
        }

        @JavascriptInterface
        public void pickImage() {
            runOnUiThread(() -> {
                Intent pick = new Intent(Intent.ACTION_GET_CONTENT).setType("image/*")
                        .addCategory(Intent.CATEGORY_OPENABLE);
                try {
                    startActivityForResult(pick, PICK_IMAGE);
                } catch (android.content.ActivityNotFoundException none) {
                    tell("画像を選ぶアプリが見つかりません");
                }
            });
        }

        /** Keeps the project as it is, before a request changes it. */
        @JavascriptInterface
        public void checkpoint() {
            try {
                if (!new Undo(getFilesDir(), home.project()).checkpoint()) {
                    tell("作品が大きいため、戻すための控えは作れません");
                }
            } catch (IOException e) {
                tell("戻すための控えを作れませんでした");
            }
        }

        /** Steps the project back, or forward again with {@code again}. */
        @JavascriptInterface
        public void undo(boolean again) {
            runOnUiThread(() -> {
                Undo undo = new Undo(getFilesDir(), home.project());
                try {
                    boolean done = again ? undo.redo() : undo.undo();
                    tell(done ? (again ? "元に戻すのをやめました" : "1つ前の状態に戻しました")
                            : "戻せる状態がありません");
                } catch (IOException e) {
                    tell("戻せませんでした: " + e.getMessage());
                }
            });
        }

        @JavascriptInterface
        public void openProject(String name) {
            runOnUiThread(() -> {
                try {
                    home.openProject(name);
                    stopSession();
                    call("restart", null);
                } catch (IOException e) {
                    tell(e.getMessage());
                }
            });
        }

        /** Starts a new project from a game template and opens it. */
        @JavascriptInterface
        public void openTemplate(String template, String title) {
            runOnUiThread(() -> {
                try {
                    home.openTemplate(template, title);
                    stopSession();
                    call("restart", null);
                } catch (IOException e) {
                    tell(e.getMessage());
                }
            });
        }

        /** The project's files, newest first, without hidden ones. */
        @JavascriptInterface
        public String files() throws JSONException {
            File root = home.project();
            JSONArray found = new JSONArray();
            Deque<File> folders = new ArrayDeque<>();
            java.util.List<File> files = new java.util.ArrayList<>();
            folders.add(root);
            while (!folders.isEmpty() && files.size() < MAX_LISTED_FILES) {
                File[] children = folders.remove().listFiles();
                if (children == null) continue;
                Arrays.sort(children);
                for (File child : children) {
                    if (child.getName().startsWith(".")
                            || java.nio.file.Files.isSymbolicLink(child.toPath())) continue;
                    if (child.isDirectory()) folders.add(child);
                    else files.add(child);
                }
            }
            files.sort(Comparator.comparingLong(File::lastModified).reversed());
            for (File file : files) {
                found.put(new JSONObject()
                        .put("path", file.getPath().substring(root.getPath().length() + 1))
                        .put("size", file.length())
                        .put("at", file.lastModified()));
            }
            return found.toString();
        }

        /** What went wrong the last time a page was played, or "". */
        @JavascriptInterface
        public String errors() {
            File log = new File(home.project(), PreviewActivity.ERRORS);
            try {
                if (java.nio.file.Files.isSymbolicLink(log.toPath()) || !log.isFile()) return "";
                return new String(java.nio.file.Files.readAllBytes(log.toPath()),
                        java.nio.charset.StandardCharsets.UTF_8);
            } catch (IOException e) {
                return "";
            }
        }

        @JavascriptInterface
        public void clearErrors() {
            new File(home.project(), PreviewActivity.ERRORS).delete();
        }

        /** The file already holding this code, or "". */
        @JavascriptInterface
        public String findFile(String text) {
            try {
                String name = home.findFile(text);
                return name == null ? "" : name;
            } catch (IOException e) {
                return "";
            }
        }

        @JavascriptInterface
        public boolean saveAs(String name, String text) {
            try {
                home.saveAs(name, text);
                return true;
            } catch (IOException e) {
                tell("保存できませんでした: " + e.getMessage());
                return false;
            }
        }

        @JavascriptInterface
        public void saveCode(String kind, String text) {
            try {
                tell("保存しました: " + home.saveCode(kind, text));
            } catch (IOException e) {
                tell("保存できませんでした: " + e.getMessage());
            }
        }

        @JavascriptInterface
        public void preview(String path) {
            runOnUiThread(() -> startActivity(new Intent(MainActivity.this, PreviewActivity.class)
                    .putExtra(PreviewActivity.PROJECT, home.project().getName())
                    .putExtra(PreviewActivity.PATH, path)));
        }

        /** Hands one file to another app. */
        @JavascriptInterface
        public void share(String path) {
            File file = Home.inside(home.project(), path);
            if (file == null) return;
            Uri uri = DocumentsContract.buildDocumentUri(ProjectsProvider.AUTHORITY,
                    home.project().getName() + "/" + path);
            Intent send = new Intent(Intent.ACTION_SEND)
                    .setType(ProjectsProvider.mimeType(file))
                    .putExtra(Intent.EXTRA_STREAM, uri)
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            send.setClipData(ClipData.newRawUri(null, uri));
            runOnUiThread(() -> startActivity(Intent.createChooser(send, file.getName())
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)));
        }

        @JavascriptInterface
        public void copy(String text) {
            runOnUiThread(() -> getSystemService(ClipboardManager.class)
                    .setPrimaryClip(ClipData.newPlainText("Mushi Code", text)));
        }
    }
}

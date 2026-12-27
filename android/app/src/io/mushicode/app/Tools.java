package io.mushicode.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.speech.RecognizerIntent;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.FutureTask;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** The extra tools {@code index.html} may ask for, as {@code Tool}. */
final class Tools {
    private static final int SPEAK = 2;
    private static final int PICK_ZIP = 3;
    private static final String DONE = "done";

    private final MainActivity activity;
    private final Home home;

    Tools(MainActivity activity, Home home) {
        this.activity = activity;
        this.home = home;
    }

    void result(int request, Intent data) {
        if (request == SPEAK) {
            ArrayList<String> heard =
                    data.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS);
            if (heard != null && !heard.isEmpty()) activity.call("heard", heard.get(0));
        } else if (request == PICK_ZIP) {
            importZip(data.getData());
        }
    }

    private void start(Intent intent, int request, String missing) {
        activity.runOnUiThread(() -> {
            try {
                activity.startActivityForResult(intent, request);
            } catch (ActivityNotFoundException none) {
                activity.tell(missing);
            }
        });
    }

    @JavascriptInterface
    public void speak() {
        start(new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL,
                        RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE, "ja-JP"),
                SPEAK, "音声入力が使えるアプリが見つかりません");
    }

    @JavascriptInterface
    public void pickZip() {
        start(new Intent(Intent.ACTION_GET_CONTENT).setType("application/zip")
                .addCategory(Intent.CATEGORY_OPENABLE), PICK_ZIP, "ファイルを選ぶアプリがありません");
    }

    /** Unpacks into a new project, and opens it. */
    private void importZip(Uri zip) {
        activity.runOnUiThread(() -> {
            String name = "読み込んだ作品";
            for (int n = 2; new File(home.projects, name).exists(); n++) name = "読み込んだ作品" + n;
            try (InputStream in = activity.getContentResolver().openInputStream(zip)) {
                home.openProject(name);
                Export.unzip(in, home.project());
                activity.reopen();
                activity.tell("「" + name + "」に読み込みました");
            } catch (IOException | RuntimeException e) {
                activity.tell("読み込めませんでした: " + e.getMessage());
            }
        });
    }

    /** Packs the project as "zip" or "apk" and offers to hand it on. */
    @JavascriptInterface
    public void export(String kind) {
        File project = home.project();
        // Signing and packing take a while.
        new Thread(() -> {
            try {
                String path = kind.equals("apk")
                        ? Export.apk(activity, project) : Export.zip(activity, project);
                activity.tell("作成しました: " + path);
                Uri uri = DocumentsContract.buildDocumentUri(ProjectsProvider.AUTHORITY,
                        project.getName() + "/" + path);
                Intent open = kind.equals("apk")
                        ? new Intent(Intent.ACTION_VIEW)
                                .setDataAndType(uri, "application/vnd.android.package-archive")
                        : Intent.createChooser(new Intent(Intent.ACTION_SEND)
                                .setType("application/zip")
                                .putExtra(Intent.EXTRA_STREAM, uri), path);
                open.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                activity.runOnUiThread(() -> {
                    try {
                        activity.startActivity(open);
                    } catch (ActivityNotFoundException none) {
                        activity.tell("開けるアプリがありません。▶の一覧から送れます");
                    }
                });
            } catch (IOException | RuntimeException e) {
                activity.tell("作成できませんでした: " + e.getMessage());
            }
        }).start();
    }

    /** Opens the installer for an exported app. */
    @JavascriptInterface
    public void install(String path) {
        File project = home.project();
        if (Home.inside(project, path) == null) return;
        Intent open = new Intent(Intent.ACTION_VIEW)
                .setDataAndType(DocumentsContract.buildDocumentUri(ProjectsProvider.AUTHORITY,
                        project.getName() + "/" + path), "application/vnd.android.package-archive")
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        activity.runOnUiThread(() -> {
            try {
                activity.startActivity(open);
            } catch (ActivityNotFoundException none) {
                activity.tell("インストールできるアプリがありません。「送る」で保存してください");
            }
        });
    }

    /** The folder of one skill in the user's own skills, or null for a bad name. */
    private File skillFolder(String name) {
        boolean plain = !name.isEmpty() && name.length() <= 40 && !name.startsWith(".")
                && !name.matches("(?s).*[/\\\\\\p{Cntrl}].*");
        return plain ? new File(activity.getFilesDir(), "home/.mushi/skills/" + name) : null;
    }

    /** The user's skills: [{name, text}]. */
    @JavascriptInterface
    public String skills() throws JSONException {
        File[] folders = new File(activity.getFilesDir(), "home/.mushi/skills")
                .listFiles(File::isDirectory);
        JSONArray found = new JSONArray();
        if (folders == null) return found.toString();
        java.util.Arrays.sort(folders);
        for (File folder : folders) {
            try {
                byte[] text = Files.readAllBytes(new File(folder, "SKILL.md").toPath());
                found.put(new JSONObject().put("name", folder.getName())
                        .put("text", new String(text, StandardCharsets.UTF_8)));
            } catch (IOException notASkill) {
                // A folder without the file is not listed by `mushi` either.
            }
        }
        return found.toString();
    }

    /** Writes a skill's {@code SKILL.md}; {@code mushi} sees it at its next request. */
    @JavascriptInterface
    public boolean saveSkill(String name, String text) {
        File folder = skillFolder(name);
        if (folder == null) return false;
        try {
            folder.mkdirs();
            Files.write(new File(folder, "SKILL.md").toPath(),
                    text.getBytes(StandardCharsets.UTF_8));
            return true;
        } catch (IOException e) {
            return false;
        }
    }

    @JavascriptInterface
    public void deleteSkill(String name) {
        File folder = skillFolder(name);
        if (folder == null) return;
        new File(folder, "SKILL.md").delete();
        // Stays when it holds other files of the user's.
        folder.delete();
    }

    /** The phone's models and how far its download is; see {@link LocalModel#status}. */
    @JavascriptInterface
    public String local() throws JSONException {
        JSONObject status = new JSONObject(LocalModel.status(activity));
        Map<String, String> keys = home.fastKeys();
        status.getJSONObject("tonbo")
                .put("fast", keys.isEmpty() ? "" : keys.containsKey("gemini") ? "Gemini" : "Groq")
                .put("fastOn", home.fastGames());
        return status.toString();
    }

    @JavascriptInterface
    public void download(String size) {
        activity.runOnUiThread(() -> {
            LocalModel.download(activity.getApplicationContext(), size,
                    () -> activity.runOnUiThread(() -> {
                        if (SessionService.current == null) SessionService.end(activity);
                    }));
            // Keeps the download going behind other apps.
            if (LocalModel.downloading()) SessionService.begin(activity);
        });
    }

    @JavascriptInterface
    public void cancelDownload() {
        LocalModel.cancel();
    }

    @JavascriptInterface
    public void deleteModel(String size) {
        LocalModel.delete(activity, size);
    }

    /** Chooses which model the settings screen is about, before it is saved. */
    @JavascriptInterface
    public void chooseSize(String size) {
        activity.getSharedPreferences("settings", android.content.Context.MODE_PRIVATE)
                .edit().putString("localModel", size).commit();
    }

    /** How many requests the phone's model answers at once, from its next start. */
    @JavascriptInterface
    public void setParallel(int count) {
        activity.getSharedPreferences("settings", android.content.Context.MODE_PRIVATE)
                .edit().putInt("localParallel", count).commit();
    }

    /** Downloads what トンボ still lacks, one file after the other. */
    @JavascriptInterface
    public void installTonbo() {
        activity.runOnUiThread(this::nextPart);
    }

    private void nextPart() {
        android.content.Context app = activity.getApplicationContext();
        String next = !LocalModel.file(app, LocalModel.TONBO).isFile() ? LocalModel.TONBO.key
                : !LocalModel.downloaded(app) ? LocalModel.chosen(app).key : "";
        if (!next.isEmpty()) {
            LocalModel.download(app, next, () -> activity.runOnUiThread(() -> {
                if (LocalModel.problem().isEmpty()) {
                    nextPart();
                } else if (SessionService.current == null) {
                    SessionService.end(activity);
                }
            }));
        }
        if (LocalModel.downloading()) {
            SessionService.begin(activity);
        } else if (SessionService.current == null) {
            SessionService.end(activity);
        }
    }

    /** Has トンボ draw into the open project; {@code ui.tonbo} gets the picture. */
    @JavascriptInterface
    public void tonboPicture(String request, int size) {
        activity.runOnUiThread(() -> {
            File project = home.project();
            int number = 1;
            while (new File(project, "images/tonbo-" + number + ".png").exists()) number++;
            String path = "images/tonbo-" + number + ".png";
            tonboJob(() -> {
                Tonbo.Picture picture = Tonbo.draw(activity.getApplicationContext(), request,
                        size == 512 ? 512 : 384, new File(project, path), this::tonboProgress);
                // What each picture shows, for the games made with them.
                try (java.io.FileOutputStream list = new java.io.FileOutputStream(
                        new File(project, "images/list.txt"), true)) {
                    list.write((path + "（" + request.replace('\n', ' ') + "）\n")
                            .getBytes(StandardCharsets.UTF_8));
                }
                byte[] png = java.nio.file.Files.readAllBytes(picture.file.toPath());
                return new JSONObject().put("path", path).put("seconds", picture.seconds)
                        .put("gpu", picture.gpu).put("image", "data:image/png;base64,"
                                + Base64.encodeToString(png, Base64.NO_WRAP));
            });
        });
    }

    /**
     * Has トンボ write a new game, or rewrite the open one; {@code ui.tonbo}
     * gets its title, or a reason.
     */
    @JavascriptInterface
    public boolean tonboSaveKey(String key) {
        return home.saveFastKey(key.trim());
    }

    @JavascriptInterface
    public void tonboFast(boolean fast) {
        home.setFastGames(fast);
    }

    @JavascriptInterface
    public void tonboGame(String request, boolean change) {
        activity.runOnUiThread(() -> {
            File project = home.project();
            tonboJob(() -> {
                File page = new File(project, "index.html");
                String current = change ? new String(
                        java.nio.file.Files.readAllBytes(page.toPath()), StandardCharsets.UTF_8) : null;
                File list = new File(project, "images/list.txt");
                List<String> pictures = new ArrayList<>();
                if (list.isFile()) {
                    for (String line : java.nio.file.Files.readAllLines(list.toPath())) {
                        if (new File(project, line.split("（")[0]).isFile()) pictures.add(line);
                    }
                }
                long start = System.nanoTime();
                Map<String, String> keys = home.fastGames() ? home.fastKeys() : Map.of();
                String html = keys.isEmpty()
                        ? Tonbo.game(activity.getApplicationContext(), request, current,
                                pictures, this::tonboProgress)
                        : Tonbo.fastGame(keys, request, current, pictures, this::tonboProgress);
                JSONObject made = new JSONObject().put("seconds", (System.nanoTime() - start) / 1e9);
                FutureTask<String> save = new FutureTask<>(() -> {
                    if (change && !home.project().equals(project)) {
                        throw new IOException("作品が切り替わったので、保存しませんでした");
                    }
                    if (change) {
                        Undo undo = new Undo(activity.getFilesDir(), project);
                        undo.checkpoint();
                        undo.name(request);
                    }
                    return home.savePage(request, html, change, project, pictures);
                });
                activity.runOnUiThread(save);
                return made.put("title", save.get()).put("opened", !change);
            });
        });
    }

    @JavascriptInterface
    public void tonboStop() {
        Tonbo.stop();
    }

    /** What one of トンボ's jobs does, off the screen's thread. */
    private interface Job {
        JSONObject run() throws Exception;
    }

    private boolean tonboBusy;

    private void tonboJob(Job job) {
        if (tonboBusy) return;
        tonboBusy = true;
        Tonbo.begin();
        // Keeps it working behind other apps.
        SessionService.begin(activity);
        new Thread(() -> {
            JSONObject result = new JSONObject();
            try {
                try {
                    result = job.run();
                } catch (ExecutionException e) {
                    result.put("problem", String.valueOf(e.getCause().getMessage()));
                } catch (Exception e) {
                    result.put("problem", String.valueOf(e.getMessage()));
                }
            } catch (JSONException impossible) {
                throw new IllegalStateException(impossible);
            }
            String done = result.toString();
            activity.runOnUiThread(() -> {
                tonboBusy = false;
                // Gives the text model's memory back when no conversation uses it.
                if (!home.provider().equals("local")) LocalModel.stop();
                if (SessionService.current == null) SessionService.end(activity);
                activity.call("tonbo", done);
            });
        }, "tonbo").start();
    }

    private void tonboProgress(String text) {
        activity.call("tonboProgress", text);
    }

    /**
     * Has テントウ design a game, or change the open one; {@code ui.tento} gets
     * "" and the title when done, or a reason.
     */
    @JavascriptInterface
    public void tento(String request, boolean change) {
        activity.runOnUiThread(() -> {
            // Keeps the model running behind other apps.
            SessionService.begin(activity);
            File project = home.project();
            JSONObject current = change ? home.gameSheet() : null;
            new Thread(() -> {
                JSONObject sheet = null;
                String problem = "";
                try {
                    sheet = Tento.design(activity.getApplicationContext(), request, current);
                } catch (IOException | JSONException e) {
                    problem = e.getMessage();
                }
                JSONObject made = sheet;
                String reason = problem;
                activity.runOnUiThread(() -> tentoMade(request, project, current != null, made, reason));
            }, "tento").start();
        });
    }

    private void tentoMade(String request, File project, boolean change, JSONObject sheet,
            String problem) {
        if (SessionService.current == null) SessionService.end(activity);
        try {
            if (sheet == null) throw new IOException(problem);
            boolean another = !home.project().equals(project);
            if (change && another) throw new IOException("作品が切り替わったので、保存しませんでした");
            if (change) {
                Undo undo = new Undo(activity.getFilesDir(), project);
                undo.checkpoint();
                undo.name(request);
            }
            home.saveGame(sheet, change);
            activity.call("tento", new JSONObject().put("title", sheet.getString("title"))
                    .put("opened", !change).toString());
        } catch (IOException | JSONException e) {
            activity.call("tento", "{\"problem\":" + JSONObject.quote(String.valueOf(e.getMessage())) + "}");
        }
    }

    /** Plays the game unseen; {@code ui.tested} gets its errors. */
    @JavascriptInterface
    public void playtest() {
        activity.runOnUiThread(() ->
                Playtest.run(activity, home.project(), found -> activity.call("tested", found)));
    }

    /** A picture taken while playing, once, or "". */
    @JavascriptInterface
    public String shot() {
        String shot = PreviewActivity.shot;
        PreviewActivity.shot = null;
        return shot == null ? "" : shot;
    }

    @JavascriptInterface
    public String history() {
        try {
            return new Undo(activity.getFilesDir(), home.project()).history();
        } catch (IOException | JSONException e) {
            return "[]";
        }
    }

    /** Names the copy just taken after the request that follows it. */
    @JavascriptInterface
    public void name(String request) {
        new Undo(activity.getFilesDir(), home.project()).name(request);
    }

    @JavascriptInterface
    public void restore(String id) {
        activity.runOnUiThread(() -> {
            try {
                boolean done = new Undo(activity.getFilesDir(), home.project()).restore(id);
                activity.tell(done ? "選んだ時点に戻しました" : "戻せませんでした");
            } catch (IOException e) {
                activity.tell("戻せませんでした: " + e.getMessage());
            }
        });
    }

    /** What differs from before the last request: [{path, before, after}]. */
    @JavascriptInterface
    public String changes() {
        try {
            return new Undo(activity.getFilesDir(), home.project()).changes();
        } catch (IOException | JSONException e) {
            return "[]";
        }
    }

    /** Tokens used by the open project's conversations. */
    @JavascriptInterface
    public String usage() throws JSONException {
        File[] sessions = new File(home.project(), ".mushi/sessions")
                .listFiles((dir, name) -> name.endsWith(".jsonl"));
        long input = 0;
        long output = 0;
        int counted = 0;
        for (File file : sessions == null ? new File[0] : sessions) {
            String[] lines;
            try {
                lines = new String(Files.readAllBytes(file.toPath()), StandardCharsets.UTF_8)
                        .split("\n");
            } catch (IOException gone) {
                continue;
            }
            // Each record holds the conversation's totals so far.
            for (int i = lines.length - 1; i >= 0; i--) {
                if (!lines[i].contains("\"token_usage\"")) continue;
                try {
                    JSONObject record = new JSONObject(lines[i]);
                    if (!record.optString("type").equals("token_usage")) continue;
                    input += record.optLong("total_input_tokens");
                    output += record.optLong("total_output_tokens");
                    counted++;
                    break;
                } catch (JSONException partial) {
                    // A line still being written.
                }
            }
        }
        return new JSONObject().put("input", input).put("output", output)
                .put("conversations", counted).toString();
    }

    /** Tells of finished work when the app is not in front. */
    @JavascriptInterface
    public void done(String text) {
        if (activity.inFront) return;
        NotificationManager manager = activity.getSystemService(NotificationManager.class);
        manager.createNotificationChannel(new NotificationChannel(
                DONE, "完了のお知らせ", NotificationManager.IMPORTANCE_DEFAULT));
        PendingIntent open = PendingIntent.getActivity(activity, 0,
                new Intent(activity, MainActivity.class), PendingIntent.FLAG_IMMUTABLE);
        manager.notify(2, new Notification.Builder(activity, DONE)
                .setSmallIcon(R.drawable.ic_bug)
                .setContentTitle("Mushi Code")
                .setContentText(text)
                .setContentIntent(open)
                .setAutoCancel(true)
                .build());
    }

    /** Switches to another free service with a saved key; returns its name, or "". */
    @JavascriptInterface
    public String failover(String tried) throws JSONException {
        String next = home.otherService(new JSONArray(tried));
        if (next.isEmpty()) return "";
        activity.runOnUiThread(activity::reopenResuming);
        return next;
    }
}

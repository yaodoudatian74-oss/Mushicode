package io.mushicode.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.system.ErrnoException;
import android.system.Os;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.TimeZone;
import java.util.TreeMap;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** The app's private folders and settings, and how {@code mushi} is started in them. */
final class Home {
    static final String FIRST_PROJECT = "はじめての作品";
    private static final String KEY_ENV = "MUSHI_APP_API_KEY";

    private final Context context;
    private final SharedPreferences prefs;
    private final File home;
    final File projects;

    Home(Context context) {
        this.context = context;
        prefs = context.getSharedPreferences("settings", Context.MODE_PRIVATE);
        home = new File(context.getFilesDir(), "home");
        projects = new File(home, "projects");
    }

    String get(String name, String fallback) {
        return prefs.getString(name, fallback);
    }

    /** Whether setup was finished, which needs a key. */
    boolean configured() {
        return !get("key", "").isEmpty() && !get("provider", "").isEmpty();
    }

    /** The settings screen's answers. A blank key keeps the saved one of the same service. */
    void save(JSONObject form) throws JSONException {
        String provider = form.getString("provider");
        String key = form.getString("key").trim();
        String url = form.optString("url").trim();
        if (key.isEmpty() && sameService(provider, url)) key = get("key", "");
        prefs.edit()
                .putString("provider", provider)
                .putString("key", key)
                .putString("model", form.optString("model").trim())
                .putString("url", url)
                .putString("commands", form.optBoolean("commands", true) ? "on" : "off")
                .commit();
    }

    /** A saved key must never be sent to another service's address. */
    private boolean sameService(String provider, String url) {
        return provider.equals(get("provider", ""))
                && (!provider.equals("custom") || url.equals(get("url", "")));
    }

    File project() {
        return new File(projects, get("project", FIRST_PROJECT));
    }

    List<String> projectNames() {
        String[] names = projects.list((dir, name) -> new File(dir, name).isDirectory());
        List<String> sorted = new ArrayList<>(Arrays.asList(names == null ? new String[0] : names));
        sorted.sort(null);
        return sorted;
    }

    /** Opens the project called {@code name}, creating it when it is new. */
    void openProject(String name) throws IOException {
        name = name.trim();
        if (name.isEmpty() || name.length() > 60 || name.startsWith(".")
                || name.matches("(?s).*[/\\p{Cntrl}].*")) {
            throw new IOException("その名前は使えません");
        }
        createProject(new File(projects, name));
        prefs.edit().putString("project", name).commit();
    }

    private void createProject(File dir) throws IOException {
        if (dir.isDirectory()) return;
        if (!dir.mkdirs()) throw new IOException("フォルダを作れませんでした");
        byte[] guide;
        try (InputStream in = context.getAssets().open("AGENTS.md")) {
            guide = readAll(in);
        }
        write(new File(dir, "AGENTS.md"), guide);
        trust(dir, guide);
    }

    /**
     * Records the app's own guide as reviewed, the way {@code mushi} does after
     * its question. Any change to it afterwards makes {@code mushi} ask.
     */
    private void trust(File dir, byte[] guide) throws IOException {
        File file = new File(home, ".mushi/trusted_repos.json");
        try {
            StringBuilder entry = new StringBuilder(dir.getCanonicalPath()).append('\t');
            for (byte b : MessageDigest.getInstance("SHA-256").digest(guide)) {
                entry.append(String.format("%02x", b));
            }
            JSONArray trusted = new JSONArray();
            if (file.exists()) {
                try (InputStream in = new FileInputStream(file)) {
                    trusted = new JSONArray(new String(readAll(in), StandardCharsets.UTF_8));
                }
            }
            write(file, trusted.put(entry.toString()).toString()
                    .getBytes(StandardCharsets.UTF_8));
        } catch (JSONException | NoSuchAlgorithmException e) {
            throw new IOException(e);
        }
    }

    private static byte[] readAll(InputStream in) throws IOException {
        ByteArrayOutputStream all = new ByteArrayOutputStream();
        byte[] chunk = new byte[8192];
        for (int n; (n = in.read(chunk)) > 0; ) all.write(chunk, 0, n);
        return all.toByteArray();
    }

    private static void write(File file, byte[] content) throws IOException {
        file.getParentFile().mkdirs();
        try (FileOutputStream out = new FileOutputStream(file)) {
            out.write(content);
        }
    }

    /** Starts a {@code mushi login} that waits for the browser; both outputs are one. */
    Process login() throws IOException {
        // Another service's entry would leave no Sakana AI to sign in to. It is
        // written again before every session.
        new File(home, ".mushi/providers.json").delete();
        home.mkdirs();
        ProcessBuilder builder = new ProcessBuilder(
                context.getApplicationInfo().nativeLibraryDir + "/libmushi.so",
                "login", "--browser")
                .directory(home)
                .redirectErrorStream(true);
        builder.environment().put("HOME", home.getPath());
        builder.environment().put("TMPDIR", context.getCacheDir().getPath());
        return builder.start();
    }

    /**
     * Takes the key {@code mushi login} stored out of its file, or null. Left
     * there, it would be offered to whichever service is chosen later.
     */
    String takeLoginKey() throws IOException, JSONException {
        File file = new File(home, ".mushi/credentials.json");
        if (!file.exists()) return null;
        JSONObject vault;
        try (InputStream in = new FileInputStream(file)) {
            vault = new JSONObject(new String(readAll(in), StandardCharsets.UTF_8));
        }
        Object key = vault.getJSONObject("credentials").remove("system/api_key");
        write(file, vault.toString().getBytes(StandardCharsets.UTF_8));
        return key instanceof String && !((String) key).isEmpty() ? (String) key : null;
    }

    /** Starts {@code mushi} in the open project. */
    Session start(int cols, int rows) throws IOException {
        createProject(project());
        File bin = new File(context.getFilesDir(), "bin");
        bin.mkdirs();
        // The shell tool runs `bash`; Android's own shell reads the same scripts.
        link("/system/bin/sh", new File(bin, "bash"));
        String mushi = context.getApplicationInfo().nativeLibraryDir + "/libmushi.so";
        link(mushi, new File(bin, "mushi"));

        List<String> argv = new ArrayList<>(List.of(mushi));
        // Android gives apps no kernel sandbox to nest: a confined mode refuses
        // every command, so running commands takes full access. The app's own
        // Android sandbox still keeps them inside this app's data.
        argv.add("--permission-mode");
        argv.add(get("commands", "on").equals("on") ? "full-access" : "workspace-write");
        Map<String, String> env = new TreeMap<>(System.getenv());
        writeProvider(argv, env);
        env.put("HOME", home.getPath());
        env.put("TMPDIR", context.getCacheDir().getPath());
        env.put("PATH", bin + ":/system/bin:/system/xbin:/vendor/bin");
        env.put("SHELL", "/system/bin/sh");
        env.put("TERM", "xterm-256color");
        env.put("COLORTERM", "truecolor");
        env.put("LANG", "ja_JP.UTF-8");
        env.put("TZ", TimeZone.getDefault().getID());
        env.put("MUSHI_THEME", "dark");
        File updated = new File("/apex/com.android.conscrypt/cacerts");
        env.put("SSL_CERT_DIR",
                updated.isDirectory() ? updated.getPath() : "/system/etc/security/cacerts");

        List<String> pairs = new ArrayList<>();
        env.forEach((name, value) -> pairs.add(name + "=" + value));
        return new Session(argv.toArray(new String[0]), pairs.toArray(new String[0]), project(),
                cols, rows);
    }

    /** Points {@code mushi} at the chosen service; the key travels only in the environment. */
    private void writeProvider(List<String> argv, Map<String, String> env) throws IOException {
        File file = new File(home, ".mushi/providers.json");
        String provider = get("provider", "");
        String model = get("model", "");
        if (provider.equals("sakana")) {
            env.put("SAKANA_API_KEY", get("key", ""));
            file.delete();
        } else {
            boolean groq = provider.equals("groq");
            try {
                JSONObject entry = new JSONObject()
                        .put("id", provider)
                        .put("display_name", provider)
                        .put("base_url",
                                groq ? "https://api.groq.com/openai/v1" : get("url", ""))
                        .put("reasoning_efforts", new JSONArray(List.of("low", "medium", "high")))
                        .put("env_keys", new JSONObject().put("api_key", KEY_ENV));
                write(file, new JSONObject().put("providers", new JSONArray().put(entry))
                        .toString(2).getBytes(StandardCharsets.UTF_8));
            } catch (JSONException impossible) {
                throw new IOException(impossible);
            }
            env.put(KEY_ENV, get("key", ""));
            argv.add("--no-web-search");
            if (groq && model.isEmpty()) model = "openai/gpt-oss-120b";
        }
        if (!model.isEmpty()) argv.addAll(List.of("--model", model));
    }

    /** Links again every time: an app update moves the program. */
    private static void link(String target, File link) throws IOException {
        try {
            link.delete();
            Os.symlink(target, link.getPath());
        } catch (ErrnoException e) {
            throw new IOException(e);
        }
    }

    /** {@code path} inside {@code root}, or null when it leads out of it or is missing. */
    static File inside(File root, String path) {
        try {
            File base = root.getCanonicalFile();
            File file = new File(base, path).getCanonicalFile();
            boolean within = file.equals(base) || file.getPath().startsWith(base.getPath() + "/");
            return within && file.exists() ? file : null;
        } catch (IOException e) {
            return null;
        }
    }
}

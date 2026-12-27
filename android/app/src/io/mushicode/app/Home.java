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
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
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
    private static final String NVIDIA_MODEL = "nvidia/nemotron-3.5-super-vl-120b-a12b";
    private static final int LONG_WINDOW = 1_000_000;
    /** SHA-256 of the guides earlier versions wrote; an untouched one is replaced. */
    private static final List<String> OLD_GUIDES = List.of(
            "2ecaada2ceab45790893a093d39390402fec7409a2242a5d28f285d3dea85c70",
            "f057b72dae2fe3e00f0420de54d9acfe0da81ab645df7bc6a1cd0ce265724a67",
            "901f91db6bb0e82b31ac123fbb6e4b656cb40aa190b74238e12ed40a705847d9");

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

    boolean longContext() {
        return prefs.getBoolean("long", false);
    }

    /** The chosen service; Ageha, on the phone, until another is chosen. */
    String provider() {
        return get("provider", "local");
    }

    /** Whether setup was finished: Ageha needs its file, a service needs a key. */
    boolean configured() {
        return provider().equals("local") ? LocalModel.downloaded(context)
                : !get("key", "").isEmpty();
    }

    /** The saved keys that write games quickly, the preferred service first. */
    Map<String, String> fastKeys() {
        Map<String, String> keys = new LinkedHashMap<>();
        String gemini = get("key_gemini", "");
        if (!gemini.isEmpty()) keys.put("gemini", gemini);
        String groq = provider().equals("groq") && !get("key", "").isEmpty()
                ? get("key", "") : get("key_groq", "");
        if (!groq.isEmpty()) keys.put("groq", groq);
        return keys;
    }

    boolean fastGames() {
        return get("tonboFast", "on").equals("on");
    }

    void setFastGames(boolean fast) {
        prefs.edit().putString("tonboFast", fast ? "on" : "off").commit();
    }

    /** Keeps a Gemini or Groq key for Tonbo, leaving the chat's service as it is. */
    boolean saveFastKey(String key) {
        String service = key.startsWith("gsk_") ? "groq"
                : key.startsWith("AIza") || key.startsWith("AQ.") ? "gemini" : "";
        if (service.isEmpty()) return false;
        SharedPreferences.Editor edit = prefs.edit().putString("key_" + service, key);
        if (service.equals(provider())) edit.putString("key", key);
        edit.putString("tonboFast", "on").commit();
        return true;
    }

    /** The services whose key is kept, so switching needs no typing. */
    List<String> savedKeys() {
        List<String> saved = new ArrayList<>();
        for (String provider : List.of("groq", "nvidia", "sakana", "custom")) {
            if (!get("key_" + provider, "").isEmpty()
                    || (provider.equals(provider()) && !get("key", "").isEmpty())) {
                saved.add(provider);
            }
        }
        return saved;
    }

    /** The settings screen's answers. A blank key keeps the saved one of the same service. */
    void save(JSONObject form) throws JSONException {
        String provider = form.getString("provider");
        String key = form.getString("key").trim();
        String url = form.optString("url").trim();
        // Kept per service, to switch back and forth without typing it again.
        if (!get("key", "").isEmpty()) {
            prefs.edit().putString("key_" + provider(), get("key", "")).commit();
        }
        if (key.isEmpty() && sameService(provider, url)) key = get("key_" + provider, "");
        SharedPreferences.Editor edit = prefs.edit()
                .putString("provider", provider)
                .putString("key", key)
                .putString("commands", form.optBoolean("commands", true) ? "on" : "off");
        if (provider.equals("local")) {
            edit.putString("localModel", form.optString("size", "auto"))
                    .putBoolean("think", form.optBoolean("think"));
        } else {
            edit.putString("key_" + provider, key)
                    .putString("model", form.optString("model").trim())
                    .putBoolean("long", form.optBoolean("long"));
            if (provider.equals("custom")) edit.putString("url", url);
        }
        edit.commit();
    }

    /** Switches to a free service not yet tried whose key is saved; "" when none. */
    String otherService(JSONArray tried) throws JSONException {
        String now = provider();
        // What was asked of Ageha stays on the phone.
        if (now.equals("local")) return "";
        List<String> used = new ArrayList<>(List.of(now));
        for (int i = 0; i < tried.length(); i++) used.add(tried.getString(i));
        for (String provider : List.of("groq", "nvidia")) {
            String key = get("key_" + provider, "");
            if (used.contains(provider) || key.isEmpty()) continue;
            prefs.edit()
                    .putString("key_" + now, get("key", ""))
                    .putString("provider", provider)
                    .putString("key", key)
                    .putString("model", "")
                    .putBoolean("long", false)
                    .commit();
            return provider;
        }
        // Ageha has no limit to run into.
        if (!used.contains("local") && LocalModel.downloaded(context)) {
            prefs.edit()
                    .putString("key_" + now, get("key", ""))
                    .putString("provider", "local")
                    .putString("key", "")
                    .commit();
            return "local";
        }
        return "";
    }

    /** A saved key must never be sent to another service's address. */
    private boolean sameService(String provider, String url) {
        return !provider.equals("custom") || url.equals(get("url", ""));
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

    /**
     * Opens a new project holding a copy of one of the game templates. No
     * project that is there is touched.
     */
    void openTemplate(String template, String title) throws IOException {
        if (!template.matches("[a-z]+")) throw new IOException("そのひな形はありません");
        String name = title;
        for (int n = 2; new File(projects, name).exists(); n++) name = title + "-" + n;
        openProject(name);
        for (String file : new String[] {"index.html", "tuning.json"}) {
            try (InputStream in = context.getAssets().open("templates/" + template + "/" + file)) {
                write(new File(project(), file), readAll(in));
            }
        }
    }

    /** The open project's design sheet, or null when テントウ did not make it. */
    JSONObject gameSheet() {
        File file = new File(project(), "game.json");
        if (!file.isFile()) return null;
        try (InputStream in = new FileInputStream(file)) {
            return new JSONObject(new String(readAll(in), StandardCharsets.UTF_8));
        } catch (IOException | JSONException e) {
            return null;
        }
    }

    /**
     * Writes テントウ's game: into the open project when {@code change} is set,
     * else into a new one named after the game.
     */
    void saveGame(JSONObject sheet, boolean change) throws IOException, JSONException {
        if (!change) {
            String title = sheet.getString("title").replaceAll("[/\\\\\\p{Cntrl}.]", "").trim();
            if (title.isEmpty()) title = "テントウのゲーム";
            if (title.length() > 40) title = title.substring(0, 40);
            String name = title;
            for (int n = 2; new File(projects, name).exists(); n++) name = title + "-" + n;
            openProject(name);
        }
        try (InputStream in = context.getAssets().open("tento/index.html")) {
            write(new File(project(), "index.html"), readAll(in));
        }
        write(new File(project(), "game.json"), sheet.toString(2).getBytes(StandardCharsets.UTF_8));
    }

    /**
     * Writes a game トンボ made: over the open project's page, or into a new
     * project named after the request, with the pictures it may use.
     *
     * @return the project's name
     */
    String savePage(String request, String html, boolean change, File from, List<String> pictures)
            throws IOException {
        File project = from;
        if (!change) {
            String title = request.replaceAll("[/\\\\\\p{Cntrl}.]", " ").trim();
            if (title.isEmpty()) title = "トンボのゲーム";
            if (title.length() > 20) title = title.substring(0, 20).trim();
            String name = title;
            for (int n = 2; new File(projects, name).exists(); n++) name = title + "-" + n;
            openProject(name);
            project = project();
            if (!pictures.isEmpty()) {
                new File(project, "images").mkdirs();
                for (String line : pictures) {
                    String path = line.split("（")[0];
                    try (InputStream in = new FileInputStream(new File(from, path))) {
                        write(new File(project, path), readAll(in));
                    }
                }
                write(new File(project, "images/list.txt"),
                        (String.join("\n", pictures) + "\n").getBytes(StandardCharsets.UTF_8));
            }
        }
        write(new File(project, "index.html"), html.getBytes(StandardCharsets.UTF_8));
        return project.getName();
    }

    private void createProject(File dir) throws IOException {
        File file = new File(dir, "AGENTS.md");
        if (dir.isDirectory()) {
            if (!file.isFile() || !OLD_GUIDES.contains(sha256(file))) return;
        } else if (!dir.mkdirs()) {
            throw new IOException("フォルダを作れませんでした");
        }
        byte[] guide;
        try (InputStream in = context.getAssets().open("AGENTS.md")) {
            guide = readAll(in);
        }
        write(file, guide);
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
            entry.append(hex(guide));
            JSONArray trusted = new JSONArray();
            if (file.exists()) {
                try (InputStream in = new FileInputStream(file)) {
                    trusted = new JSONArray(new String(readAll(in), StandardCharsets.UTF_8));
                }
            }
            write(file, trusted.put(entry.toString()).toString()
                    .getBytes(StandardCharsets.UTF_8));
        } catch (JSONException e) {
            throw new IOException(e);
        }
    }

    private static String sha256(File file) throws IOException {
        try (InputStream in = new FileInputStream(file)) {
            return hex(readAll(in));
        }
    }

    private static String hex(byte[] content) throws IOException {
        try {
            StringBuilder hex = new StringBuilder();
            for (byte b : MessageDigest.getInstance("SHA-256").digest(content)) {
                hex.append(String.format("%02x", b));
            }
            return hex.toString();
        } catch (NoSuchAlgorithmException e) {
            throw new IOException(e);
        }
    }

    /** The name of the open project's top file holding exactly this text, or null. */
    String findFile(String text) throws IOException {
        byte[] wanted = text.getBytes(StandardCharsets.UTF_8);
        File[] files = project().listFiles(File::isFile);
        for (File file : files == null ? new File[0] : files) {
            if (file.length() != wanted.length) continue;
            try (InputStream in = new FileInputStream(file)) {
                if (Arrays.equals(readAll(in), wanted)) return file.getName();
            }
        }
        return null;
    }

    /** Saves a reply's code block as a new file and returns its name. */
    String saveCode(String kind, String text) throws IOException {
        String found = findFile(text);
        if (found != null) return found;
        String extension = kind.matches("[A-Za-z0-9]{1,8}") ? kind.toLowerCase(Locale.ROOT) : "txt";
        if (extension.equals("javascript")) extension = "js";
        if (extension.equals("python")) extension = "py";
        String stem = extension.equals("html") ? "index" : "code";
        File file = new File(project(), stem + "." + extension);
        for (int n = 2; file.exists(); n++) file = new File(project(), stem + "-" + n + "." + extension);
        write(file, text.getBytes(StandardCharsets.UTF_8));
        return file.getName();
    }

    /** Writes a page or one of its parts at the top of the open project, under this name. */
    void saveAs(String name, String text) throws IOException {
        if (!name.matches("[^/\\\\.][^/\\\\]{0,60}\\.(html?|css|js|json|txt)")) {
            throw new IOException("その名前では保存できません: " + name);
        }
        write(new File(project(), name), text.getBytes(StandardCharsets.UTF_8));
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
    Session start(int cols, int rows, boolean resume) throws IOException {
        createProject(project());
        File bin = new File(context.getFilesDir(), "bin");
        bin.mkdirs();
        // The shell tool runs `bash`; Android's own shell reads the same scripts.
        link("/system/bin/sh", new File(bin, "bash"));
        String mushi = context.getApplicationInfo().nativeLibraryDir + "/libmushi.so";
        link(mushi, new File(bin, "mushi"));

        List<String> argv = new ArrayList<>(List.of(mushi));
        if (resume) argv.addAll(List.of("resume", "--last"));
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
        String provider = provider();
        String model = get("model", "");
        if (provider.equals("local")) {
            String alias = LocalModel.chosen(context).alias;
            writeEntry(file, "local", LocalModel.baseUrl(), List.of("low"),
                    alias, LocalModel.window(context));
            env.put(KEY_ENV, LocalModel.key());
            // Its own address must not go through a proxy.
            env.put("NO_PROXY", "127.0.0.1");
            argv.add("--no-web-search");
            model = alias;
        } else if (provider.equals("sakana")) {
            env.put("SAKANA_API_KEY", get("key", ""));
            file.delete();
        } else {
            boolean groq = provider.equals("groq");
            boolean nvidia = provider.equals("nvidia");
            if (groq && model.isEmpty()) model = "openai/gpt-oss-120b";
            if (nvidia && model.isEmpty()) model = NVIDIA_MODEL;
            // NVIDIA does not report model sizes, so `mushi` would assume less.
            boolean long1m = model.equals(NVIDIA_MODEL) || prefs.getBoolean("long", false);
            writeEntry(file, provider,
                    groq ? "https://api.groq.com/openai/v1"
                            : nvidia ? "https://integrate.api.nvidia.com/v1" : get("url", ""),
                    List.of("low", "medium", "high"), model, long1m ? LONG_WINDOW : 0);
            env.put(KEY_ENV, get("key", ""));
            argv.add("--no-web-search");
        }
        if (!model.isEmpty()) argv.addAll(List.of("--model", model));
    }

    /** One service in {@code providers.json}; {@code window} 0 leaves its size alone. */
    private static void writeEntry(File file, String id, String url, List<String> efforts,
            String model, int window) throws IOException {
        try {
            JSONObject entry = new JSONObject()
                    .put("id", id)
                    .put("display_name", id)
                    .put("base_url", url)
                    .put("reasoning_efforts", new JSONArray(efforts))
                    .put("env_keys", new JSONObject().put("api_key", KEY_ENV));
            if (window > 0 && !model.isEmpty()) {
                entry.put("model_override", new JSONObject().put(model,
                        new JSONObject().put("context_window", window)));
            }
            write(file, new JSONObject().put("providers", new JSONArray().put(entry))
                    .toString(2).getBytes(StandardCharsets.UTF_8));
        } catch (JSONException impossible) {
            throw new IOException(impossible);
        }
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

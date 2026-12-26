package io.mushicode.app;

import android.app.ActivityManager;
import android.content.Context;
import android.content.SharedPreferences;
import android.net.ConnectivityManager;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.List;
import java.util.function.Consumer;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * The models that run on the phone, each under an insect's name: a file
 * downloaded once and served to {@code mushi} by llama.cpp on an address only
 * this phone has.
 */
final class LocalModel {
    private static final long GIB = 1L << 30;

    /** One model, pinned to the exact file. */
    static final class Model {
        final String key;
        /** What the app and the model itself call it. */
        final String name;
        /** What {@code mushi} calls it. */
        final String alias;
        /** What it was made from, to credit it. */
        final String base;
        final String label;
        /** The asset with the chat template that gives it its name. */
        final String template;
        final String url;
        final long bytes;
        final String sha256;

        private Model(String key, String name, String alias, String base, String label,
                String repo, String revision, String file, long bytes, String sha256) {
            this.key = key;
            this.name = name;
            this.alias = alias;
            this.base = base;
            this.label = label;
            this.template = alias + ".jinja";
            this.url = "https://huggingface.co/" + repo + "/resolve/" + revision + "/" + file;
            this.bytes = bytes;
            this.sha256 = sha256;
        }
    }

    // The first three are one model in the sizes "auto" picks from.
    private static final List<Model> MODELS = List.of(
            new Model("4b", "アゲハ", "ageha", "Qwen3.5 4B（Alibaba）", "アゲハ 大（賢い）",
                    "unsloth/Qwen3.5-4B-GGUF", "e87f176479d0855a907a41277aca2f8ee7a09523",
                    "Qwen3.5-4B-Q4_K_M.gguf", 2740937888L,
                    "00fe7986ff5f6b463e62455821146049db6f9313603938a70800d1fb69ef11a4"),
            new Model("2b", "アゲハ", "ageha", "Qwen3.5 2B（Alibaba）", "アゲハ 中",
                    "unsloth/Qwen3.5-2B-GGUF", "f6d5376be1edb4d416d56da11e5397a961aca8ae",
                    "Qwen3.5-2B-Q4_K_M.gguf", 1280835840L,
                    "aaf42c8b7c3cab2bf3d69c355048d4a0ee9973d48f16c731c0520ee914699223"),
            new Model("08b", "アゲハ", "ageha", "Qwen3.5 0.8B（Alibaba）", "アゲハ 小（簡単な作業だけ）",
                    "unsloth/Qwen3.5-0.8B-GGUF", "6ab461498e2023f6e3c1baea90a8f0fe38ab64d0",
                    "Qwen3.5-0.8B-Q4_K_M.gguf", 532517120L,
                    "bd258782e35f7f458f8aced1adc053e6e92e89bc735ba3be89d38a06121dc517"),
            new Model("gemma", "カブト", "kabuto", "Gemma 4 E2B（Google）", "カブト",
                    "unsloth/gemma-4-E2B-it-GGUF", "0314792d7f1f7e229411f620751375812bb9faf2",
                    "gemma-4-E2B-it-Q4_K_M.gguf", 3106738272L,
                    "740185b21d22ceb83a11c3aa62ad5842ef32c70f6096d756bbee85a1e4ec34b8"),
            new Model("e4b", "クワガタ", "kuwagata", "Gemma 4 E4B（Google）", "クワガタ（大型・12GB以上向け）",
                    "unsloth/gemma-4-E4B-it-GGUF", "bfc15c382204943c3a8fff0c750b94ae2364d7a3",
                    "gemma-4-E4B-it-Q4_K_M.gguf", 4977171584L,
                    "85a896a047553e842f25297ee5b031d64ff30147d9c4af17b1e4b394cd1fab87"));

    /**
     * Not a chat model: the base {@link Tento} adds its game design lessons to.
     */
    static final Model TENTO = new Model("tento", "テントウ", "tento", "Qwen3 0.6B（Alibaba）",
            "テントウ（ゲーム専用）", "Qwen/Qwen3-0.6B-GGUF",
            "23749fefcc72300e3a2ad315e1317431b06b590a", "Qwen3-0.6B-Q8_0.gguf", 639446688L,
            "9465e63a22add5354d9bb4b99e90117043c7124007664907259bd16d043bb031");

    /** The picture model {@link Tonbo} draws with. */
    static final Model TONBO = new Model("tonbo", "トンボ", "tonbo", "SDXS-512 DreamShaper（IDKiro）",
            "トンボ（絵とゲーム）", "concedo/sdxs-512-tinySDdistilled-GGUF",
            "3144d898d61492f8382ffcabec055733fc5b2a0e", "sdxs-512-tinySDdistilled_Q8_0.gguf",
            682847200L, "409ab23582ee074c6b9d5395784fc0741b0599fb9d138686c69087c71678eb6a");

    // One download and one server for the whole app.
    private static Thread download;
    private static volatile Model downloading;
    private static volatile long fetched;
    private static volatile String problem = "";
    private static Process server;
    private static volatile boolean ready;
    private static String serving = "";
    private static int port;
    private static String key = "";
    private static Runnable whenReady;

    private LocalModel() {}

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences("settings", Context.MODE_PRIVATE);
    }

    private static long memory(Context context) {
        ActivityManager.MemoryInfo info = new ActivityManager.MemoryInfo();
        context.getSystemService(ActivityManager.class).getMemoryInfo(info);
        return info.totalMem;
    }

    /** The Ageha that fits this phone; an "8 GB" phone reports somewhat less. */
    private static Model recommended(Context context) {
        long total = memory(context);
        return MODELS.get(total >= 7 * GIB ? 0 : total >= 5 * GIB ? 1 : 2);
    }

    /** The model the settings ask for. */
    static Model chosen(Context context) {
        String wanted = prefs(context).getString("localModel", "auto");
        for (Model model : MODELS) {
            if (model.key.equals(wanted)) return model;
        }
        return recommended(context);
    }

    private static Model model(String key) {
        if (TENTO.key.equals(key)) return TENTO;
        if (TONBO.key.equals(key)) return TONBO;
        for (Model model : MODELS) {
            if (model.key.equals(key)) return model;
        }
        return null;
    }

    static File file(Context context, Model model) {
        return new File(context.getFilesDir(), "models/" + model.key + ".gguf");
    }

    static boolean downloaded(Context context) {
        return file(context, chosen(context)).isFile();
    }

    /** Tokens the model holds at once, kept within the phone's memory. */
    static int window(Context context) {
        Model model = chosen(context);
        if (model.key.equals("08b")) return 8192;
        return memory(context) >= 11 * GIB && !large(model) ? 32768 : 16384;
    }

    /** How many requests the server answers at once, 1 to 6. */
    static int parallel(Context context) {
        return Math.max(1, Math.min(6, prefs(context).getInt("localParallel", 1)));
    }

    /** A file that leaves a phone little room beside it. */
    private static boolean large(Model model) {
        return model.bytes > 4 * GIB;
    }

    static boolean downloading() {
        return downloading != null;
    }

    /** Whether the server is starting and not yet ready. */
    static synchronized boolean loading() {
        return server != null && !ready && server.isAlive();
    }

    /** What the settings screen shows. */
    static String status(Context context) throws JSONException {
        JSONArray models = new JSONArray();
        for (Model model : MODELS) {
            models.put(new JSONObject().put("key", model.key).put("name", model.name)
                    .put("label", model.label).put("base", model.base)
                    .put("gb", model.bytes / 1e9)
                    .put("downloaded", file(context, model).isFile()));
        }
        Model now = downloading;
        ConnectivityManager network = context.getSystemService(ConnectivityManager.class);
        return new JSONObject()
                .put("models", models)
                .put("tento", new JSONObject().put("gb", TENTO.bytes / 1e9)
                        .put("downloaded", file(context, TENTO).isFile()))
                .put("tonbo", new JSONObject().put("gb", TONBO.bytes / 1e9)
                        .put("downloaded", file(context, TONBO).isFile())
                        .put("text", downloaded(context))
                        .put("textGb", chosen(context).bytes / 1e9))
                .put("chosen", chosen(context).key)
                .put("recommended", recommended(context).key)
                .put("memory", memory(context) / (double) GIB)
                .put("downloading", now == null ? "" : now.key)
                .put("progress", now == null ? 0 : (double) fetched / now.bytes)
                .put("metered", network.isActiveNetworkMetered())
                .put("problem", problem)
                .toString();
    }

    /** Fetches one model, going on from where an earlier try stopped. */
    static synchronized void download(Context context, String wanted, Runnable finished) {
        Model model = model(wanted);
        if (model == null || downloading != null) return;
        File target = file(context, model);
        target.getParentFile().mkdirs();
        File part = new File(target.getPath() + ".part");
        problem = "";
        if (target.getParentFile().getUsableSpace() < model.bytes - part.length() + GIB / 2) {
            problem = "スマホの空き容量が足りません";
            finished.run();
            return;
        }
        downloading = model;
        fetched = part.length();
        download = new Thread(() -> {
            try {
                fetch(model, part);
                if (!model.sha256.equals(sha256(part))) {
                    part.delete();
                    throw new IOException("ファイルが壊れていました。もう一度お試しください");
                }
                if (!part.renameTo(target)) throw new IOException("保存できませんでした");
            } catch (IOException e) {
                problem = Thread.currentThread().isInterrupted()
                        ? "中断しました。続きから再開できます"
                        : "ダウンロードできませんでした: " + e.getMessage();
            } finally {
                downloading = null;
                finished.run();
            }
        }, "model-download");
        download.start();
    }

    private static void fetch(Model model, File part) throws IOException {
        if (part.length() >= model.bytes) return;
        HttpURLConnection connection = (HttpURLConnection) new URL(model.url).openConnection();
        connection.setConnectTimeout(30_000);
        connection.setReadTimeout(60_000);
        long from = part.length();
        if (from > 0) connection.setRequestProperty("Range", "bytes=" + from + "-");
        try {
            int status = connection.getResponseCode();
            if (status != 200 && status != 206) throw new IOException("HTTP " + status);
            boolean goOn = status == 206;
            fetched = goOn ? from : 0;
            try (InputStream in = connection.getInputStream();
                    OutputStream out = new FileOutputStream(part, goOn)) {
                byte[] chunk = new byte[1 << 16];
                for (int n; (n = in.read(chunk)) > 0; ) {
                    if (Thread.currentThread().isInterrupted()) throw new IOException("stopped");
                    out.write(chunk, 0, n);
                    fetched += n;
                }
            }
            if (part.length() < model.bytes) throw new IOException("途中で切れました");
        } finally {
            connection.disconnect();
        }
    }

    private static String sha256(File file) throws IOException {
        try (InputStream in = new FileInputStream(file)) {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] chunk = new byte[1 << 20];
            for (int n; (n = in.read(chunk)) > 0; ) digest.update(chunk, 0, n);
            StringBuilder hex = new StringBuilder();
            for (byte b : digest.digest()) hex.append(String.format("%02x", b));
            return hex.toString();
        } catch (NoSuchAlgorithmException e) {
            throw new IOException(e);
        }
    }

    static synchronized void cancel() {
        if (download != null) download.interrupt();
    }

    static synchronized void delete(Context context, String wanted) {
        Model model = model(wanted);
        if (model == null || model == downloading) return;
        if (model.key.equals(serving)) stop();
        file(context, model).delete();
        new File(file(context, model).getPath() + ".part").delete();
    }

    /** The server's address, once it is ready. */
    static synchronized String baseUrl() {
        return "http://127.0.0.1:" + port + "/v1";
    }

    static synchronized int port() {
        return port;
    }

    /** Why the last download stopped, "" when it did not. */
    static String problem() {
        return problem;
    }

    /** Keeps other apps on the phone from using the server. */
    static synchronized String key() {
        return key;
    }

    /** Whether the server holds the model now asked for. */
    static synchronized boolean ready(Context context) {
        return ready && server != null && server.isAlive()
                && serving.equals(description(context));
    }

    /** Whether a server can answer, whatever settings it was started with. */
    static synchronized boolean answering() {
        return ready && server != null && server.isAlive();
    }

    private static String description(Context context) {
        return chosen(context).key + (prefs(context).getBoolean("think", false) ? "+think" : "")
                + "x" + parallel(context);
    }

    /**
     * Starts the server unless it is up. {@code then} runs when it can answer,
     * replacing what an earlier caller left; {@code failed} gets a reason.
     */
    static synchronized void ensure(Context context, Runnable then, Consumer<String> failed) {
        if (ready(context)) {
            then.run();
            return;
        }
        whenReady = then;
        if (server != null && server.isAlive() && serving.equals(description(context))) return;
        stop();
        whenReady = then;
        Model model = chosen(context);
        if (!file(context, model).isFile()) {
            failed.accept(model.name + "がまだダウンロードされていません");
            return;
        }
        File log = new File(context.getCacheDir(), "model.log");
        String libraries = context.getApplicationInfo().nativeLibraryDir;
        try {
            File template = new File(context.getFilesDir(), "models/" + model.template);
            try (InputStream in = context.getAssets().open(model.template);
                    OutputStream out = new FileOutputStream(template)) {
                byte[] chunk = new byte[8192];
                for (int n; (n = in.read(chunk)) > 0; ) out.write(chunk, 0, n);
            }
            try (ServerSocket free = new ServerSocket(0, 1, InetAddress.getByName("127.0.0.1"))) {
                port = free.getLocalPort();
            }
            byte[] secret = new byte[24];
            new SecureRandom().nextBytes(secret);
            StringBuilder hex = new StringBuilder();
            for (byte b : secret) hex.append(String.format("%02x", b));
            key = hex.toString();

            boolean think = prefs(context).getBoolean("think", false);
            int parallel = parallel(context);
            int window = window(context);
            // One store that the requests share: the main one may fill a whole
            // window, and each helper beside it has room for a smaller task.
            int held = window + (parallel - 1) * Math.min(window, 8192);
            List<String> argv = new ArrayList<>(List.of(libraries + "/libllama-server.so",
                    "-m", file(context, model).getPath(), "--alias", model.alias,
                    "--host", "127.0.0.1", "--port", Integer.toString(port),
                    "-c", Integer.toString(held), "-np", Integer.toString(parallel), "-ub", "256",
                    "-ctk", "q8_0", "-ctv", "q8_0", "--cache-ram", "0", "--no-ui",
                    "--chat-template-file", template.getPath(),
                    "-t", Integer.toString(Math.max(2,
                            Math.min(4, Runtime.getRuntime().availableProcessors() / 2))),
                    "--reasoning", think ? "on" : "off",
                    // Text that repeats earlier text, as a rewritten file does, is
                    // guessed several tokens at a time and only checked.
                    "--spec-type", "ngram-mod", "--spec-ngram-mod-n-match", "12",
                    "--spec-ngram-mod-n-min", "4", "--spec-ngram-mod-n-max", "48"));
            if (think) argv.addAll(List.of("--reasoning-budget", "1024"));
            if (parallel > 1) {
                argv.addAll(List.of("--kv-unified", "--kv-unified-per-slot",
                        Integer.toString(window)));
            }
            // A packed copy of the weights is faster but needs twice the memory.
            if (memory(context) < 11 * GIB || large(model)) argv.add("--no-repack");
            ProcessBuilder builder = new ProcessBuilder(argv)
                    .redirectErrorStream(true)
                    .redirectOutput(log);
            // Not on the command line, where `ps` would show it.
            builder.environment().put("LLAMA_API_KEY", key);
            builder.environment().put("LD_LIBRARY_PATH", libraries);
            builder.environment().put("HOME", context.getFilesDir().getPath());
            server = builder.start();
            serving = description(context);
        } catch (IOException e) {
            failed.accept(model.name + "を起動できませんでした: " + e.getMessage());
            return;
        }
        Process started = server;
        int at = port;
        String name = model.name;
        new Thread(() -> await(started, at, name, failed), "model-start").start();
    }

    private static void await(Process started, int at, String name, Consumer<String> failed) {
        for (int i = 0; i < 1200 && started.isAlive(); i++) {
            if (healthy(at)) {
                Runnable then;
                synchronized (LocalModel.class) {
                    if (server != started) return;
                    ready = true;
                    then = whenReady;
                    whenReady = null;
                }
                if (then != null) then.run();
                return;
            }
            try {
                Thread.sleep(500);
            } catch (InterruptedException e) {
                return;
            }
        }
        synchronized (LocalModel.class) {
            if (server != started) return;
            stop();
        }
        failed.accept(name + "を起動できませんでした。メモリが足りない場合は、設定で小さいモデルを選んでください");
    }

    /** A plain socket: the app's Java side may not use unencrypted HTTP. */
    static boolean healthy(int at) {
        try (Socket socket = new Socket("127.0.0.1", at)) {
            socket.setSoTimeout(3000);
            socket.getOutputStream().write(("GET /health HTTP/1.1\r\nHost: 127.0.0.1\r\n"
                    + "Connection: close\r\n\r\n").getBytes(StandardCharsets.US_ASCII));
            byte[] head = new byte[15];
            int n = socket.getInputStream().read(head);
            return n >= 12 && new String(head, 0, n, StandardCharsets.US_ASCII).contains(" 200");
        } catch (IOException notYet) {
            return false;
        }
    }

    static synchronized void stop() {
        if (server != null) server.destroy();
        server = null;
        ready = false;
        serving = "";
        whenReady = null;
    }
}

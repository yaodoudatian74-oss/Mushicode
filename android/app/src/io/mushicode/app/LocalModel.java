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
 * Ageha, the model that runs on the phone: a Qwen3.5 file downloaded once and
 * served to {@code mushi} by llama.cpp on an address only this phone has.
 */
final class LocalModel {
    static final String ALIAS = "ageha";
    private static final long GIB = 1L << 30;

    /** One size of the model, pinned to the exact file. */
    static final class Size {
        final String key;
        final String label;
        final String url;
        final long bytes;
        final String sha256;

        private Size(String key, String label, String repo, String revision, String file,
                long bytes, String sha256) {
            this.key = key;
            this.label = label;
            this.url = "https://huggingface.co/" + repo + "/resolve/" + revision + "/" + file;
            this.bytes = bytes;
            this.sha256 = sha256;
        }
    }

    private static final List<Size> SIZES = List.of(
            new Size("4b", "大（4B・賢い）", "unsloth/Qwen3.5-4B-GGUF",
                    "e87f176479d0855a907a41277aca2f8ee7a09523", "Qwen3.5-4B-Q4_K_M.gguf",
                    2740937888L,
                    "00fe7986ff5f6b463e62455821146049db6f9313603938a70800d1fb69ef11a4"),
            new Size("2b", "中（2B）", "unsloth/Qwen3.5-2B-GGUF",
                    "f6d5376be1edb4d416d56da11e5397a961aca8ae", "Qwen3.5-2B-Q4_K_M.gguf",
                    1280835840L,
                    "aaf42c8b7c3cab2bf3d69c355048d4a0ee9973d48f16c731c0520ee914699223"),
            new Size("08b", "小（0.8B・簡単な作業だけ）", "unsloth/Qwen3.5-0.8B-GGUF",
                    "6ab461498e2023f6e3c1baea90a8f0fe38ab64d0", "Qwen3.5-0.8B-Q4_K_M.gguf",
                    532517120L,
                    "bd258782e35f7f458f8aced1adc053e6e92e89bc735ba3be89d38a06121dc517"));

    // One download and one server for the whole app.
    private static Thread download;
    private static volatile Size downloading;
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

    /** The size that fits this phone; an "8 GB" phone reports somewhat less. */
    private static Size recommended(Context context) {
        long total = memory(context);
        return SIZES.get(total >= 7 * GIB ? 0 : total >= 5 * GIB ? 1 : 2);
    }

    /** The size the settings ask for. */
    static Size chosen(Context context) {
        String wanted = prefs(context).getString("localSize", "auto");
        for (Size size : SIZES) {
            if (size.key.equals(wanted)) return size;
        }
        return recommended(context);
    }

    private static Size size(String key) {
        for (Size size : SIZES) {
            if (size.key.equals(key)) return size;
        }
        return null;
    }

    private static File file(Context context, Size size) {
        return new File(context.getFilesDir(), "models/" + size.key + ".gguf");
    }

    static boolean downloaded(Context context) {
        return file(context, chosen(context)).isFile();
    }

    /** Tokens the model holds at once, kept within the phone's memory. */
    static int window(Context context) {
        if (chosen(context).key.equals("08b")) return 8192;
        return memory(context) >= 11 * GIB ? 32768 : 16384;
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
        JSONArray sizes = new JSONArray();
        for (Size size : SIZES) {
            sizes.put(new JSONObject().put("key", size.key).put("label", size.label)
                    .put("gb", size.bytes / 1e9)
                    .put("downloaded", file(context, size).isFile()));
        }
        Size now = downloading;
        ConnectivityManager network = context.getSystemService(ConnectivityManager.class);
        return new JSONObject()
                .put("sizes", sizes)
                .put("setting", prefs(context).getString("localSize", "auto"))
                .put("chosen", chosen(context).key)
                .put("recommended", recommended(context).key)
                .put("memory", memory(context) / (double) GIB)
                .put("window", window(context))
                .put("downloading", now == null ? "" : now.key)
                .put("progress", now == null ? 0 : (double) fetched / now.bytes)
                .put("metered", network.isActiveNetworkMetered())
                .put("problem", problem)
                .toString();
    }

    /** Fetches one size, going on from where an earlier try stopped. */
    static synchronized void download(Context context, String wanted, Runnable finished) {
        Size size = size(wanted);
        if (size == null || downloading != null) return;
        File target = file(context, size);
        target.getParentFile().mkdirs();
        File part = new File(target.getPath() + ".part");
        problem = "";
        if (target.getParentFile().getUsableSpace() < size.bytes - part.length() + GIB / 2) {
            problem = "スマホの空き容量が足りません";
            finished.run();
            return;
        }
        downloading = size;
        fetched = part.length();
        download = new Thread(() -> {
            try {
                fetch(size, part);
                if (!size.sha256.equals(sha256(part))) {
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
        }, "ageha-download");
        download.start();
    }

    private static void fetch(Size size, File part) throws IOException {
        if (part.length() >= size.bytes) return;
        HttpURLConnection connection = (HttpURLConnection) new URL(size.url).openConnection();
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
            if (part.length() < size.bytes) throw new IOException("途中で切れました");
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
        Size size = size(wanted);
        if (size == null || size == downloading) return;
        if (size.key.equals(serving)) stop();
        file(context, size).delete();
        new File(file(context, size).getPath() + ".part").delete();
    }

    /** The server's address, once it is ready. */
    static synchronized String baseUrl() {
        return "http://127.0.0.1:" + port + "/v1";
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

    private static String description(Context context) {
        return chosen(context).key + (prefs(context).getBoolean("think", false) ? "+think" : "");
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
        Size size = chosen(context);
        if (!file(context, size).isFile()) {
            failed.accept("アゲハがまだダウンロードされていません");
            return;
        }
        File log = new File(context.getCacheDir(), "ageha.log");
        String libraries = context.getApplicationInfo().nativeLibraryDir;
        try {
            File template = new File(context.getFilesDir(), "models/ageha.jinja");
            try (InputStream in = context.getAssets().open("ageha.jinja");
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
            List<String> argv = new ArrayList<>(List.of(libraries + "/libllama-server.so",
                    "-m", file(context, size).getPath(), "--alias", ALIAS,
                    "--host", "127.0.0.1", "--port", Integer.toString(port),
                    "-c", Integer.toString(window(context)), "-np", "1", "-ub", "256",
                    "-ctk", "q8_0", "-ctv", "q8_0", "--cache-ram", "0", "--no-ui",
                    "--chat-template-file", template.getPath(),
                    "-t", Integer.toString(Math.max(2,
                            Math.min(4, Runtime.getRuntime().availableProcessors() / 2))),
                    "--reasoning", think ? "on" : "off"));
            if (think) argv.addAll(List.of("--reasoning-budget", "1024"));
            // A packed copy of the weights is faster but needs twice the memory.
            if (memory(context) < 11 * GIB) argv.add("--no-repack");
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
            failed.accept("アゲハを起動できませんでした: " + e.getMessage());
            return;
        }
        Process started = server;
        int at = port;
        new Thread(() -> await(started, at, failed), "ageha-start").start();
    }

    private static void await(Process started, int at, Consumer<String> failed) {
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
        failed.accept("アゲハを起動できませんでした。メモリが足りない場合は、設定で小さいモデルを選んでください");
    }

    /** A plain socket: the app's Java side may not use unencrypted HTTP. */
    private static boolean healthy(int at) {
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

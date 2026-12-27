package io.mushicode.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.os.Build;
import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.Socket;
import java.net.UnknownHostException;
import java.net.URL;
import java.net.HttpURLConnection;
import java.net.SocketTimeoutException;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.TimeUnit;
import java.util.function.Consumer;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * トンボ: draws pictures with a one-step public image model (run by
 * stable-diffusion.cpp) and writes whole games with the phone's text model.
 */
final class Tonbo {
    private static final int WRITE_SILENCE_MILLIS = 600_000;
    private static final String GEMINI_URL =
            "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";
    private static final String GEMINI_MODEL = "gemini-3.5-flash-lite";
    private static final String GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
    private static final String GROQ_MODEL = "openai/gpt-oss-120b";
    private static final int CLOUD_SILENCE_MILLIS = 90_000;
    private static final String FAST_RULES = "\n守ること：\n"
            + "- 依頼されたジャンル、遊び方、勝ち負け、操作をそのとおりに作る。"
            + "よけるだけ・集めるだけの別の遊びに置き換えない。\n"
            + "- 画像・音・フォントのファイルは読み込まない（「使える画像ファイル」に書かれたものを除く）。"
            + "キャラクターや物は大きな絵文字を canvas に描く。\n"
            + "- canvas は画面全体の大きさにする。文字やボタンは指で押せる大きさにする。\n"
            + "- 開始画面に題名と遊び方を出し、タップで開始する。終了画面からタップでもう一度遊べる。\n"
            + "- 背景の色分け、当たったときの演出、だんだん難しくなる仕組みを入れる。\n"
            + "- 使う関数と変数はすべて定義する。コードは400行以内。";
    private static volatile HttpURLConnection online;
    private static final int DRAW_SECONDS = 900;
    private static final String GAME_RULES = "あなたはスマホ向けのゲームを作るプログラマーです。"
            + "1つの index.html だけで完結するゲームを書きます。外部のライブラリや通信は使いません"
            + "（下に書いた画像ファイルだけは使えます）。画面いっぱいに表示し、pointer イベントで"
            + "指で操作できるようにします。開始、点数、終了、もう一度遊ぶ、を必ず入れます。"
            + "説明は書かず、```html のコードブロックを1つだけ返してください。";
    /** Words a picture is not drawn for. */
    private static final Pattern REFUSED = Pattern.compile(
            "(?i)\\b(nude|naked|nsfw|porn\\w*|sex|sexual|sexy|hentai|erotic|topless|genital\\w*"
                    + "|breasts?|nipples?)\\b|裸|ヌード|エロ|性的|全裸|下着姿");

    private static volatile boolean stopped;
    private static volatile Process drawing;
    private static volatile Socket writing;

    private Tonbo() {}

    /** One picture and how it was made. */
    static final class Picture {
        final File file;
        final double seconds;
        final boolean gpu;

        private Picture(File file, double seconds, boolean gpu) {
            this.file = file;
            this.seconds = seconds;
            this.gpu = gpu;
        }
    }

    /** Ends what is being drawn or written. */
    static void stop() {
        stopped = true;
        Process process = drawing;
        if (process != null) process.destroy();
        HttpURLConnection cloud = online;
        // Closing a connection may touch the network, which the screen's thread may not.
        if (cloud != null) new Thread(cloud::disconnect).start();
        Socket socket = writing;
        if (socket != null) {
            try {
                socket.close();
            } catch (IOException ignored) {
                // It is being thrown away.
            }
        }
    }

    static void begin() {
        stopped = false;
    }

    /**
     * Draws {@code request} into {@code target}, a square of {@code size}
     * pixels. Blocks until done; {@code progress} hears what is going on.
     */
    static Picture draw(Context context, String request, int size, File target,
            Consumer<String> progress) throws IOException, JSONException {
        File model = LocalModel.file(context, LocalModel.TONBO);
        if (!model.isFile()) throw new IOException("トンボがまだ入っていません");
        // The engine is built for this version and up (android/build.sh).
        if (Build.VERSION.SDK_INT < 28) throw new IOException("絵を作るには Android 9 以上が必要です");
        if (REFUSED.matcher(request).find()) throw new IOException("この内容の絵は作れません");
        String prompt = english(context, request, progress);
        if (REFUSED.matcher(prompt).find()) throw new IOException("この内容の絵は作れません");
        File folder = target.getParentFile();
        if (!folder.isDirectory() && !folder.mkdirs()) {
            throw new IOException("フォルダを作れませんでした");
        }

        SharedPreferences prefs = context.getSharedPreferences("settings", Context.MODE_PRIVATE);
        // Which is faster differs from phone to phone, so both are tried once
        // and the quicker one is kept: the processor first, then the graphics.
        String verdict = prefs.getString("tonboDevice", "");
        float cpu = prefs.getFloat("tonboCpu", 0);
        boolean gpu = canUseGraphics(context)
                && (verdict.equals("gpu") || (verdict.isEmpty() && cpu > 0));
        if (gpu) {
            progress.accept("絵を描いています（GPU）…");
            // A driver may hang; give up well after the processor would be done.
            int allowed = cpu > 0 ? (int) Math.min(DRAW_SECONDS, cpu * size * size * 3 + 90)
                    : DRAW_SECONDS;
            try {
                double seconds = run(context, "libsdgpu.so", model, prompt, size, target, allowed);
                if (verdict.isEmpty()) {
                    boolean quicker = seconds / (size * size) < cpu;
                    prefs.edit().putString("tonboDevice", quicker ? "gpu" : "cpu").commit();
                }
                return new Picture(target, seconds, true);
            } catch (IOException failed) {
                if (stopped) throw new IOException("中止しました");
                prefs.edit().putString("tonboDevice", "cpu").commit();
            }
        }
        progress.accept("絵を描いています（CPU）…");
        double seconds = run(context, processorBinary(), model, prompt, size, target, DRAW_SECONDS);
        prefs.edit().putFloat("tonboCpu", (float) (seconds / (size * size))).commit();
        return new Picture(target, seconds, false);
    }

    private static boolean canUseGraphics(Context context) {
        // Vulkan 1.2, which the engine needs.
        return new File(context.getApplicationInfo().nativeLibraryDir, "libsdgpu.so").isFile()
                && context.getPackageManager().hasSystemFeature(
                        PackageManager.FEATURE_VULKAN_HARDWARE_VERSION, 0x402000);
    }

    /** The build that uses the newer arithmetic instructions, where the chip has them. */
    private static String processorBinary() {
        if (Build.SUPPORTED_ABIS[0].startsWith("arm64")) {
            try (InputStream in = new FileInputStream("/proc/cpuinfo")) {
                String info = new String(all(in), StandardCharsets.US_ASCII);
                if (!info.contains("asimddp")) return "libsd-v8.so";
            } catch (IOException unknown) {
                return "libsd-v8.so";
            }
        }
        return "libsd.so";
    }

    /** The cores worth working on: all but the slowest kind. */
    private static int threads() {
        List<Long> speeds = new ArrayList<>();
        for (int i = 0; i < Runtime.getRuntime().availableProcessors(); i++) {
            try (InputStream in = new FileInputStream(
                    "/sys/devices/system/cpu/cpu" + i + "/cpufreq/cpuinfo_max_freq")) {
                speeds.add(Long.parseLong(new String(all(in), StandardCharsets.US_ASCII).trim()));
            } catch (IOException | NumberFormatException unknown) {
                speeds.clear();
                break;
            }
        }
        int cores = Runtime.getRuntime().availableProcessors();
        long slowest = speeds.stream().mapToLong(Long::longValue).min().orElse(0);
        int fast = (int) speeds.stream().filter(speed -> speed > slowest).count();
        return Math.max(2, Math.min(8, fast > 0 ? fast : cores / 2));
    }

    private static double run(Context context, String binary, File model, String prompt, int size,
            File target, int allowed) throws IOException {
        String libraries = context.getApplicationInfo().nativeLibraryDir;
        File log = new File(context.getCacheDir(), "tonbo.log");
        File made = new File(context.getCacheDir(), "tonbo.png");
        made.delete();
        ProcessBuilder builder = new ProcessBuilder(List.of(libraries + "/" + binary,
                "-m", model.getPath(), "-p", prompt, "--cfg-scale", "1", "--steps", "1",
                "--sampling-method", "euler", "-W", Integer.toString(size),
                "-H", Integer.toString(size), "-t", Integer.toString(threads()), "--mmap",
                "--seed", Integer.toString(new SecureRandom().nextInt(Integer.MAX_VALUE)),
                // The log then names the device the weights went to.
                "-v", "-o", made.getPath()))
                .redirectErrorStream(true)
                .redirectOutput(log);
        builder.environment().put("LD_LIBRARY_PATH", libraries);
        builder.environment().put("HOME", context.getFilesDir().getPath());
        long start = System.nanoTime();
        Process process = builder.start();
        drawing = process;
        try {
            if (stopped) throw new IOException("中止しました");
            if (!process.waitFor(allowed, TimeUnit.SECONDS)) {
                throw new IOException("時間がかかりすぎたので、中止しました");
            }
            if (stopped) throw new IOException("中止しました");
            if (process.exitValue() != 0 || blank(made)) {
                throw new IOException("絵を作れませんでした。メモリが足りない可能性があります");
            }
            // With no graphics device it quietly uses the processor instead.
            if (binary.equals("libsdgpu.so") && !mentions(log, "on Vulkan")) {
                throw new IOException("GPU を使えませんでした");
            }
        } catch (InterruptedException e) {
            throw new IOException("中止しました");
        } finally {
            process.destroy();
            drawing = null;
        }
        double seconds = (System.nanoTime() - start) / 1e9;
        try (InputStream in = new FileInputStream(made);
                OutputStream out = new java.io.FileOutputStream(target)) {
            out.write(all(in));
        }
        made.delete();
        return seconds;
    }

    private static boolean mentions(File log, String words) throws IOException {
        try (InputStream in = new FileInputStream(log)) {
            return new String(all(in), StandardCharsets.UTF_8).contains(words);
        }
    }

    /** Whether there is no picture: none written, or one flat colour. */
    private static boolean blank(File file) {
        Bitmap picture = BitmapFactory.decodeFile(file.getPath());
        if (picture == null) return true;
        int first = picture.getPixel(0, 0);
        for (int y = 0; y < picture.getHeight(); y += 16) {
            for (int x = 0; x < picture.getWidth(); x += 16) {
                int pixel = picture.getPixel(x, y);
                if (Math.abs((pixel >> 16 & 255) - (first >> 16 & 255)) > 8
                        || Math.abs((pixel >> 8 & 255) - (first >> 8 & 255)) > 8
                        || Math.abs((pixel & 255) - (first & 255)) > 8) {
                    return false;
                }
            }
        }
        return true;
    }

    /** The image model reads English only. */
    private static String english(Context context, String request, Consumer<String> progress)
            throws IOException, JSONException {
        if (request.chars().allMatch(c -> c < 128)) return request;
        progress.accept("日本語を英語にしています…");
        String reply = ask(context, new JSONArray()
                .put(new JSONObject().put("role", "system").put("content",
                        "Translate the request into a short English prompt for an image "
                                + "generator. Add nothing that was not asked for. Insect names: "
                                + "てんとう虫 ladybug, トンボ dragonfly, カブトムシ rhinoceros beetle, "
                                + "クワガタ stag beetle, アゲハ swallowtail butterfly, ホタル firefly, ハチ bee. "
                                + "Reply with the English prompt only, on one line."))
                .put(new JSONObject().put("role", "user").put("content", request)),
                120, progress, null);
        String line = reply.trim().split("\n")[0].replace("\"", "").trim();
        if (line.isEmpty()) throw new IOException("英語にできませんでした");
        return line;
    }

    /**
     * A whole game for {@code request}: a new one, or {@code current} rewritten.
     *
     * @return the page's HTML
     */
    static String game(Context context, String request, String current, List<String> pictures,
            Consumer<String> progress) throws IOException, JSONException {
        int window = LocalModel.window(context);
        // Japanese and code both come to about a token for every two characters.
        if (current != null && current.length() / 2 > window * 2 / 5) {
            throw new IOException("今のゲームが大きすぎます。下の入力欄から、会話で直してください");
        }
        JSONArray messages = gameMessages(GAME_RULES, request, current, pictures);
        progress.accept("ゲームの作り方を考えています…");
        int most = Math.min(window * 3 / 5, 12000);
        String reply = ask(context, messages, most, progress,
                written -> progress.accept("ゲームを書いています…（" + written + "文字）"));
        return page(reply);
    }

    /**
     * Writes a game with a free cloud model, in seconds. Each of the saved keys
     * is tried in turn.
     *
     * @param keys service ("gemini" or "groq") to key, the preferred one first
     */
    static String fastGame(Map<String, String> keys, String request, String current,
            List<String> pictures, Consumer<String> progress) throws IOException, JSONException {
        String rules = GAME_RULES + FAST_RULES;
        // An earlier game may stand on the app's base, whose functions the model
        // is not told: it is rewritten without it.
        if (current != null && current.contains(PageServer.GAME)) {
            rules += "\n- 今の mushi-game.js は使わず、同じ遊びを自分ですべて書き直す。";
        }
        JSONArray messages = gameMessages(rules, request, current, pictures);
        IOException failed = new IOException("高速クラウドのキーがありません");
        for (Map.Entry<String, String> key : keys.entrySet()) {
            boolean gemini = key.getKey().equals("gemini");
            // Groq's free tier counts the question and the longest answer
            // together against 8000 tokens a minute.
            int most = gemini ? 32000 : Math.min(7000, 7800 - messages.toString().length() * 2 / 5);
            if (most < (current == null ? 3000 : current.length() / 3 + 500)) {
                failed = new IOException("今のゲームが大きすぎます。下の入力欄から、会話で直してください");
                continue;
            }
            JSONObject body = new JSONObject()
                    .put("model", gemini ? GEMINI_MODEL : GROQ_MODEL)
                    .put("messages", messages)
                    .put("stream", true)
                    .put("reasoning_effort", gemini ? "low" : "medium");
            if (gemini) {
                body.put("max_tokens", most);
            } else {
                body.put("max_completion_tokens", most).put("temperature", 0.4);
            }
            progress.accept((gemini ? "Gemini" : "Groq") + " でゲームを書いています…");
            try {
                return page(cloud(gemini ? GEMINI_URL : GROQ_URL, key.getValue(), body));
            } catch (IOException e) {
                if (stopped) throw new IOException("中止しました");
                failed = e;
            }
        }
        throw failed;
    }

    private static String cloud(String url, String key, JSONObject body)
            throws IOException, JSONException {
        HttpURLConnection connection = (HttpURLConnection) new URL(url).openConnection();
        try {
            online = connection;
            if (stopped) throw new IOException("中止しました");
            connection.setConnectTimeout(20_000);
            connection.setReadTimeout(CLOUD_SILENCE_MILLIS);
            connection.setInstanceFollowRedirects(false);
            connection.setRequestProperty("Authorization", "Bearer " + key);
            connection.setRequestProperty("Content-Type", "application/json");
            connection.setRequestProperty("User-Agent", "MushiCode");
            connection.setDoOutput(true);
            try (OutputStream out = connection.getOutputStream()) {
                out.write(body.toString().getBytes(StandardCharsets.UTF_8));
            }
            int status = connection.getResponseCode();
            // Gemini answers a wrong key with 400.
            if (status == 400 || status == 401 || status == 403) {
                throw new IOException("高速クラウドのキーが使えません。キーを確認してください");
            }
            if (status == 413 || status == 429) {
                throw new IOException("高速クラウドの無料の上限です。1分ほど待ってからお試しください");
            }
            if (status != 200) throw new IOException("高速クラウドのエラーです（" + status + "）");
            try (InputStream in = new BufferedInputStream(connection.getInputStream())) {
                return events(in, null);
            }
        } catch (SocketTimeoutException slow) {
            throw new IOException("高速クラウドから返事がありません");
        } catch (UnknownHostException offline) {
            throw new IOException("インターネットにつながっていません");
        } finally {
            online = null;
            connection.disconnect();
        }
    }

    private static JSONArray gameMessages(String rules, String request, String current,
            List<String> pictures) throws JSONException {
        StringBuilder user = new StringBuilder();
        if (current == null) {
            user.append("作りたいゲーム：").append(request);
        } else {
            user.append("今の index.html:\n```html\n").append(current)
                    .append("\n```\n次の変更をして、ファイル全体を書き直してください：").append(request);
        }
        if (!pictures.isEmpty()) {
            user.append("\n使える画像ファイル（合うものがあれば使う）:\n").append(String.join("\n", pictures));
        }
        return new JSONArray()
                .put(new JSONObject().put("role", "system").put("content", rules))
                .put(new JSONObject().put("role", "user").put("content", user.toString()));
    }

    private static String page(String reply) throws IOException {
        Matcher page = Pattern.compile("(?is)(<!doctype html.*</html>|<html.*</html>)").matcher(reply);
        if (!page.find()) {
            throw new IOException("最後まで書けませんでした。内容を短く・簡単にして、もう一度お試しください");
        }
        return page.group(1);
    }

    /** The text of a streamed answer; a count of it goes to {@code written} now and then. */
    private static String events(InputStream in, Consumer<Integer> written)
            throws IOException, JSONException {
        StringBuilder text = new StringBuilder();
        int said = 0;
        // Lines that are not events, such as chunk sizes, are passed over.
        for (String line; (line = line(in)) != null; ) {
            if (!line.startsWith("data: ")) continue;
            String data = line.substring(6);
            if (data.equals("[DONE]")) break;
            JSONArray choices = new JSONObject(data).optJSONArray("choices");
            if (choices == null || choices.length() == 0) continue;
            JSONObject delta = choices.getJSONObject(0).optJSONObject("delta");
            if (delta == null || delta.isNull("content")) continue;
            text.append(delta.optString("content"));
            if (written != null && text.length() - said >= 200) {
                said = text.length();
                written.accept(said);
            }
        }
        return text.toString();
    }

    /** One question to the phone's text model, waiting for it to wake first. */
    private static String ask(Context context, JSONArray messages, int most,
            Consumer<String> progress, Consumer<Integer> written)
            throws IOException, JSONException {
        String[] problem = {null};
        // A server already up is used as it is: restarting it for a changed
        // setting would cut off a conversation that is using it.
        for (int i = 0; !LocalModel.answering(); i++) {
            if (stopped) throw new IOException("中止しました");
            if (problem[0] != null) throw new IOException(problem[0]);
            if (i == 0) progress.accept("文章用のモデルを起こしています…");
            // Someone else may be waiting for the start; only ask for one when
            // none is under way, so that their turn is not taken away.
            if (!LocalModel.loading()) {
                if (i > 4) throw new IOException("文章用のモデルを起動できませんでした");
                LocalModel.ensure(context, () -> {}, reason -> problem[0] = reason);
            }
            try {
                Thread.sleep(1000);
            } catch (InterruptedException e) {
                throw new IOException("中止しました");
            }
        }
        byte[] body = new JSONObject()
                .put("messages", messages)
                .put("temperature", 0.4)
                .put("max_tokens", most)
                .put("stream", true)
                .put("chat_template_kwargs", new JSONObject().put("enable_thinking", false))
                .toString().getBytes(StandardCharsets.UTF_8);
        String text;
        try (Socket socket = new Socket("127.0.0.1", LocalModel.port())) {
            writing = socket;
            if (stopped) throw new IOException("中止しました");
            socket.setSoTimeout(WRITE_SILENCE_MILLIS);
            OutputStream out = socket.getOutputStream();
            // Without chunks: the stream ends when the server closes it.
            out.write(("POST /v1/chat/completions HTTP/1.0\r\nHost: 127.0.0.1\r\n"
                    + "Authorization: Bearer " + LocalModel.key()
                    + "\r\nContent-Type: application/json\r\nContent-Length: " + body.length
                    + "\r\nConnection: close\r\n\r\n").getBytes(StandardCharsets.US_ASCII));
            out.write(body);
            InputStream in = new BufferedInputStream(socket.getInputStream());
            String status = line(in);
            if (status == null || !status.contains(" 200")) {
                throw new IOException("文章用のモデルが答えられませんでした");
            }
            text = events(in, written);
        } catch (SocketTimeoutException slow) {
            throw new IOException("返事が止まったので、中止しました");
        } catch (IOException e) {
            if (stopped) throw new IOException("中止しました");
            throw e;
        } finally {
            writing = null;
        }
        if (stopped) throw new IOException("中止しました");
        return text;
    }

    private static String line(InputStream in) throws IOException {
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        for (int b; (b = in.read()) >= 0; ) {
            if (b == '\n') return bytes.toString("UTF-8").replace("\r", "");
            bytes.write(b);
        }
        return bytes.size() == 0 ? null : bytes.toString("UTF-8");
    }

    private static byte[] all(InputStream in) throws IOException {
        ByteArrayOutputStream all = new ByteArrayOutputStream();
        byte[] chunk = new byte[1 << 16];
        for (int n; (n = in.read(chunk)) > 0; ) all.write(chunk, 0, n);
        return all.toByteArray();
    }
}

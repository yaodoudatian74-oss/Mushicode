package io.mushicode.app;

import android.content.Context;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * テントウ, the model that only designs games: a small public model with a LoRA
 * of its own ({@code android/tento}). It turns a request into a design sheet the
 * game engine in {@code assets/tento} plays. It runs just long enough to answer.
 */
final class Tento {
    private static final int LOAD_SECONDS = 300;
    private static final int ANSWER_MILLIS = 300_000;

    private Tento() {}

    /**
     * The design sheet for {@code request}, changing {@code current} when there
     * is one. Blocks for as long as the model takes.
     */
    static synchronized JSONObject design(Context context, String request, JSONObject current)
            throws IOException, JSONException {
        File model = LocalModel.file(context, LocalModel.TENTO);
        if (!model.isFile()) throw new IOException("テントウがまだダウンロードされていません");
        File lora = new File(model.getParentFile(), "tento-lora.gguf");
        try (OutputStream out = new FileOutputStream(lora)) {
            out.write(asset(context, "tento/lora.gguf"));
        }
        int port;
        try (ServerSocket free = new ServerSocket(0, 1, InetAddress.getByName("127.0.0.1"))) {
            port = free.getLocalPort();
        }
        byte[] secret = new byte[24];
        new SecureRandom().nextBytes(secret);
        StringBuilder key = new StringBuilder();
        for (byte b : secret) key.append(String.format("%02x", b));

        String libraries = context.getApplicationInfo().nativeLibraryDir;
        ProcessBuilder builder = new ProcessBuilder(List.of(libraries + "/libllama-server.so",
                "-m", model.getPath(), "--lora", lora.getPath(),
                "--host", "127.0.0.1", "--port", Integer.toString(port),
                "-c", "2048", "-np", "1", "--no-ui", "--jinja", "--reasoning", "off",
                "-t", Integer.toString(Math.max(2,
                        Math.min(4, Runtime.getRuntime().availableProcessors() / 2)))))
                .redirectErrorStream(true)
                .redirectOutput(new File(context.getCacheDir(), "tento.log"));
        builder.environment().put("LLAMA_API_KEY", key.toString());
        builder.environment().put("LD_LIBRARY_PATH", libraries);
        builder.environment().put("HOME", context.getFilesDir().getPath());
        Process server = builder.start();
        try {
            for (int i = 0; !LocalModel.healthy(port); i++) {
                if (!server.isAlive() || i >= LOAD_SECONDS * 2) {
                    throw new IOException("テントウを起動できませんでした");
                }
                pause();
            }
            String system = new String(asset(context, "tento/system.txt"), StandardCharsets.UTF_8);
            JSONObject schema = new JSONObject(
                    new String(asset(context, "tento/schema.json"), StandardCharsets.UTF_8));
            // Worded as in the lessons (make_data.py), which the model learnt from.
            String user = (current == null ? "" : "今の設計図：" + sheet(current, schema) + "\n")
                    + "依頼：" + request;
            JSONObject body = new JSONObject()
                    .put("messages", new JSONArray()
                            .put(new JSONObject().put("role", "system").put("content", system.trim()))
                            .put(new JSONObject().put("role", "user").put("content", user)))
                    .put("temperature", 0)
                    .put("max_tokens", 250)
                    .put("chat_template_kwargs", new JSONObject().put("enable_thinking", false))
                    .put("response_format", new JSONObject().put("type", "json_schema")
                            .put("json_schema", new JSONObject().put("schema", schema)));
            String reply = post(port, key.toString(), body.toString());
            return new JSONObject(new JSONObject(reply).getJSONArray("choices").getJSONObject(0)
                    .getJSONObject("message").getString("content"));
        } finally {
            server.destroy();
        }
    }

    /** A sheet written as the lessons write it: its fields in the schema's order. */
    private static String sheet(JSONObject current, JSONObject schema) throws JSONException {
        JSONArray order = schema.getJSONArray("required");
        StringBuilder out = new StringBuilder("{");
        for (int i = 0; i < order.length(); i++) {
            String name = order.getString(i);
            Object value = current.get(name);
            out.append(i == 0 ? "" : ",").append('"').append(name).append("\":")
                    .append(value instanceof String
                            ? JSONObject.quote((String) value) : value.toString());
        }
        // Android's quote() escapes the slash; the lessons never did.
        return out.append('}').toString().replace("\\/", "/");
    }

    private static void pause() throws IOException {
        try {
            Thread.sleep(500);
        } catch (InterruptedException e) {
            throw new IOException("中断しました");
        }
    }

    private static byte[] asset(Context context, String path) throws IOException {
        try (InputStream in = context.getAssets().open(path)) {
            return all(in);
        }
    }

    private static byte[] all(InputStream in) throws IOException {
        ByteArrayOutputStream all = new ByteArrayOutputStream();
        byte[] chunk = new byte[1 << 16];
        for (int n; (n = in.read(chunk)) > 0; ) all.write(chunk, 0, n);
        return all.toByteArray();
    }

    /** A plain socket: the app's Java side may not use unencrypted HTTP. */
    private static String post(int port, String key, String body) throws IOException {
        byte[] content = body.getBytes(StandardCharsets.UTF_8);
        try (Socket socket = new Socket("127.0.0.1", port)) {
            socket.setSoTimeout(ANSWER_MILLIS);
            OutputStream out = socket.getOutputStream();
            out.write(("POST /v1/chat/completions HTTP/1.1\r\nHost: 127.0.0.1\r\n"
                    + "Authorization: Bearer " + key + "\r\nContent-Type: application/json\r\n"
                    + "Content-Length: " + content.length + "\r\nConnection: close\r\n\r\n")
                    .getBytes(StandardCharsets.US_ASCII));
            out.write(content);
            String reply = new String(all(socket.getInputStream()), StandardCharsets.UTF_8);
            int start = reply.indexOf("\r\n\r\n");
            if (!reply.startsWith("HTTP/1.1 200") || start < 0) {
                throw new IOException("テントウが答えられませんでした");
            }
            return reply.substring(start + 4);
        } catch (SocketTimeoutException slow) {
            throw new IOException("テントウの答えに時間がかかりすぎたので、中止しました");
        }
    }
}

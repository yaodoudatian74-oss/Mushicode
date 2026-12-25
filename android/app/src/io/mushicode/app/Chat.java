package io.mushicode.app;

import java.io.BufferedReader;
import java.io.File;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayDeque;
import java.util.Deque;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** The conversation {@code mushi} records in the project, for the chat screen. */
final class Chat {
    private static final int MAX_SHOWN = 200;

    private Chat() {}

    /**
     * The newest conversation written to at or after {@code since}, as
     * {@code {"mark": …, "items": […]}}; an empty string while it still is
     * the one {@code seen} marks.
     */
    static String read(File project, long since, String seen) {
        File newest = null;
        File[] files = new File(project, ".mushi/sessions").listFiles(
                (dir, name) -> name.endsWith(".jsonl") && !name.endsWith(".events.jsonl"));
        for (File file : files == null ? new File[0] : files) {
            if (file.lastModified() >= since
                    && (newest == null || file.lastModified() > newest.lastModified())) {
                newest = file;
            }
        }
        String mark = newest == null ? "none" : newest.getName() + ":" + newest.length();
        if (mark.equals(seen)) return "";
        Deque<JSONObject> items = new ArrayDeque<>();
        if (newest != null) {
            try (BufferedReader in = Files.newBufferedReader(
                    newest.toPath(), StandardCharsets.UTF_8)) {
                for (String line; (line = in.readLine()) != null; ) add(items, line);
            } catch (IOException gone) {
                // Shown again at the next look.
                return "";
            }
        }
        try {
            return new JSONObject().put("mark", mark).put("items", new JSONArray(items))
                    .toString();
        } catch (JSONException impossible) {
            return "";
        }
    }

    private static void add(Deque<JSONObject> items, String line) {
        try {
            JSONObject record = new JSONObject(line);
            String role = record.optString("role");
            if (!"message".equals(record.optString("type"))
                    || !role.equals("user") && !role.equals("assistant")) return;
            Object content = record.opt("content");
            if (content instanceof String && !((String) content).isEmpty()) {
                items.add(new JSONObject().put("role", role).put("text", content));
            }
            JSONArray calls = record.optJSONArray("tool_calls");
            for (int i = 0; calls != null && i < calls.length(); i++) {
                JSONObject call = calls.getJSONObject(i).getJSONObject("function");
                JSONObject item = new JSONObject().put("role", "tool").put("text",
                        call.optString("name") + " " + subject(call.optString("arguments")));
                if (call.optString("name").equals("write_file")) {
                    keepFile(item, call.optString("arguments"));
                }
                items.add(item);
            }
            while (items.size() > MAX_SHOWN) items.removeFirst();
        } catch (JSONException halfWritten) {
            // The rest of the line arrives later.
        }
    }

    /** What a write asked for, so that the app can save it should the write have failed. */
    private static void keepFile(JSONObject item, String arguments) throws JSONException {
        try {
            JSONObject all = new JSONObject(arguments);
            item.put("path", all.optString("path", all.optString("file_path")))
                    .put("code", all.optString("content"));
        } catch (JSONException cutShort) {
            // Half of a file is not worth keeping.
        }
    }

    /** The file or command a tool call is about, when it names one. */
    private static String subject(String arguments) {
        try {
            JSONObject all = new JSONObject(arguments);
            for (String key : new String[] {"path", "file_path", "command"}) {
                String value = all.optString(key);
                if (!value.isEmpty()) {
                    return value.length() > 80 ? value.substring(0, 80) + "…" : value;
                }
            }
        } catch (JSONException free) {
            // A patch or other free text: the tool's name says enough.
        }
        return "";
    }
}

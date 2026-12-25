package io.mushicode.app;

import java.io.File;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.FileVisitResult;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.SimpleFileVisitor;
import java.nio.file.StandardCopyOption;
import java.nio.file.attribute.BasicFileAttributes;
import java.util.Arrays;
import java.util.Map;
import java.util.TreeMap;
import java.util.TreeSet;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Copies of a project from before each request, to step back to. Hidden files
 * and links are neither copied nor touched.
 */
final class Undo {
    private static final int KEPT = 10;
    private static final long MAX_BYTES = 100L << 20;

    /** This project's copies: numbered folders, and "redo" for the undone state. */
    private final File store;
    private final File project;

    Undo(File filesDir, File project) {
        this.project = project;
        store = new File(filesDir, "undo/" + project.getName());
    }

    /** Keeps the project as it is now; false when it is too large to copy. */
    boolean checkpoint() throws IOException {
        delete(new File(store, "redo").toPath());
        File[] copies = copies();
        Map<String, Path> now = files(project.toPath());
        if (size(now) > MAX_BYTES) return false;
        if (copies.length > 0 && same(now, files(copies[copies.length - 1].toPath()))) return true;
        copy(now, new File(store, Long.toString(System.currentTimeMillis())).toPath());
        copies = copies();
        for (int i = 0; i < copies.length - KEPT; i++) {
            delete(copies[i].toPath());
            label(copies[i]).delete();
        }
        return true;
    }

    /** Puts back the newest copy that differs; false when there is none. */
    boolean undo() throws IOException {
        Map<String, Path> now = files(project.toPath());
        File[] copies = copies();
        for (int i = copies.length - 1; i >= 0; i--) {
            if (same(now, files(copies[i].toPath()))) {
                delete(copies[i].toPath());
                continue;
            }
            File redo = new File(store, "redo");
            delete(redo.toPath());
            copy(now, redo.toPath());
            restore(copies[i].toPath());
            delete(copies[i].toPath());
            return true;
        }
        return false;
    }

    /** Takes back the last {@link #undo}; false when there is nothing to. */
    boolean redo() throws IOException {
        File redo = new File(store, "redo");
        if (!redo.isDirectory()) return false;
        copy(files(project.toPath()),
                new File(store, Long.toString(System.currentTimeMillis())).toPath());
        restore(redo.toPath());
        delete(redo.toPath());
        return true;
    }

    private File label(File copy) {
        return new File(store, copy.getName() + ".txt");
    }

    /** Remembers the request the newest copy was taken for. */
    void name(String request) {
        File[] copies = copies();
        if (copies.length == 0) return;
        String line = request.replace('\n', ' ');
        line = line.substring(0, Math.min(line.length(), 60));
        try {
            Files.write(label(copies[copies.length - 1]).toPath(),
                    line.getBytes(StandardCharsets.UTF_8));
        } catch (IOException ignored) {
            // The list shows the time alone.
        }
    }

    /** The kept copies, newest first: [{id, label}], an id being its time. */
    String history() throws IOException, JSONException {
        File[] copies = copies();
        JSONArray found = new JSONArray();
        for (int i = copies.length - 1; i >= 0; i--) {
            File label = label(copies[i]);
            found.put(new JSONObject().put("id", copies[i].getName()).put("label",
                    label.isFile() ? new String(Files.readAllBytes(label.toPath()),
                            StandardCharsets.UTF_8) : ""));
        }
        return found.toString();
    }

    /** Puts back one copy; {@link #redo} takes it back. */
    boolean restore(String id) throws IOException {
        File copy = new File(store, id);
        if (!id.matches("\\d+") || !copy.isDirectory()) return false;
        File redo = new File(store, "redo");
        delete(redo.toPath());
        copy(files(project.toPath()), redo.toPath());
        restore(copy.toPath());
        return true;
    }

    /** The text files that differ from the newest copy. */
    String changes() throws IOException, JSONException {
        File[] copies = copies();
        JSONArray found = new JSONArray();
        if (copies.length == 0) return found.toString();
        Map<String, Path> before = files(copies[copies.length - 1].toPath());
        Map<String, Path> after = files(project.toPath());
        TreeSet<String> names = new TreeSet<>(before.keySet());
        names.addAll(after.keySet());
        for (String name : names) {
            Path old = before.get(name);
            Path now = after.get(name);
            if (old != null && now != null && Files.size(old) == Files.size(now)
                    && Arrays.equals(Files.readAllBytes(old), Files.readAllBytes(now))) continue;
            found.put(new JSONObject().put("path", name)
                    .put("before", text(old)).put("after", text(now)));
        }
        return found.toString();
    }

    /** A file's text; JSON null when it is missing, large or not text. */
    private static Object text(Path file) throws IOException {
        if (file == null || Files.size(file) > 200_000) return JSONObject.NULL;
        String text = new String(Files.readAllBytes(file), StandardCharsets.UTF_8);
        return text.indexOf('\0') < 0 ? text : JSONObject.NULL;
    }

    private File[] copies() {
        File[] found = store.listFiles(file -> file.getName().matches("\\d+"));
        if (found == null) return new File[0];
        Arrays.sort(found);
        return found;
    }

    private void restore(Path copy) throws IOException {
        Map<String, Path> wanted = files(copy);
        for (Map.Entry<String, Path> file : files(project.toPath()).entrySet()) {
            if (!wanted.containsKey(file.getKey())) Files.delete(file.getValue());
        }
        copy(wanted, project.toPath());
    }

    /** The visible regular files under {@code root}, by their path inside it. */
    static Map<String, Path> files(Path root) throws IOException {
        Map<String, Path> found = new TreeMap<>();
        if (!Files.isDirectory(root)) return found;
        Files.walkFileTree(root, new SimpleFileVisitor<Path>() {
            @Override
            public FileVisitResult preVisitDirectory(Path dir, BasicFileAttributes attributes) {
                return !dir.equals(root) && (hidden(dir)
                        || dir.equals(root.resolve(Export.FOLDER)))
                        ? FileVisitResult.SKIP_SUBTREE : FileVisitResult.CONTINUE;
            }

            @Override
            public FileVisitResult visitFile(Path file, BasicFileAttributes attributes) {
                if (attributes.isRegularFile() && !hidden(file)) {
                    found.put(root.relativize(file).toString(), file);
                }
                return FileVisitResult.CONTINUE;
            }
        });
        return found;
    }

    private static boolean hidden(Path path) {
        return path.getFileName().toString().startsWith(".");
    }

    private static long size(Map<String, Path> files) throws IOException {
        long total = 0;
        for (Path file : files.values()) total += Files.size(file);
        return total;
    }

    private static boolean same(Map<String, Path> a, Map<String, Path> b) throws IOException {
        if (!a.keySet().equals(b.keySet())) return false;
        for (String name : a.keySet()) {
            Path x = a.get(name);
            Path y = b.get(name);
            if (Files.size(x) != Files.size(y)
                    || !Arrays.equals(Files.readAllBytes(x), Files.readAllBytes(y))) return false;
        }
        return true;
    }

    private static void copy(Map<String, Path> files, Path into) throws IOException {
        Files.createDirectories(into);
        for (Map.Entry<String, Path> file : files.entrySet()) {
            Path target = into.resolve(file.getKey());
            Files.createDirectories(target.getParent());
            Files.copy(file.getValue(), target, StandardCopyOption.REPLACE_EXISTING);
        }
    }

    private static void delete(Path root) throws IOException {
        if (!Files.exists(root)) return;
        Files.walkFileTree(root, new SimpleFileVisitor<Path>() {
            @Override
            public FileVisitResult visitFile(Path file, BasicFileAttributes attributes)
                    throws IOException {
                Files.delete(file);
                return FileVisitResult.CONTINUE;
            }

            @Override
            public FileVisitResult postVisitDirectory(Path dir, IOException failed)
                    throws IOException {
                Files.delete(dir);
                return FileVisitResult.CONTINUE;
            }
        });
    }
}

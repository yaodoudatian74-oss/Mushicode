package io.mushicode.app;

import java.io.File;
import java.io.IOException;
import java.nio.file.FileVisitResult;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.SimpleFileVisitor;
import java.nio.file.StandardCopyOption;
import java.nio.file.attribute.BasicFileAttributes;
import java.util.Arrays;
import java.util.Map;
import java.util.TreeMap;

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
        for (int i = 0; i < copies.length - KEPT; i++) delete(copies[i].toPath());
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
    private static Map<String, Path> files(Path root) throws IOException {
        Map<String, Path> found = new TreeMap<>();
        if (!Files.isDirectory(root)) return found;
        Files.walkFileTree(root, new SimpleFileVisitor<Path>() {
            @Override
            public FileVisitResult preVisitDirectory(Path dir, BasicFileAttributes attributes) {
                return !dir.equals(root) && hidden(dir)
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

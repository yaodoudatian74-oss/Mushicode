package io.mushicode.app;

import android.os.ParcelFileDescriptor;
import android.os.Process;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Paths;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;

/** One running {@code mushi}, which outlives the screen that shows it. */
final class Session {
    /** Told, on any thread, that output is waiting or that the program ended. */
    interface Listener {
        void onOutput();

        void onExit(int code);
    }

    /** Output kept for a screen that is created again. */
    private static final int HISTORY_MAX = 1 << 20;

    /** When it began; file times are whole seconds on some devices. */
    final long startedAt = System.currentTimeMillis() / 1000 * 1000;

    private final int fd;
    private final int pid;
    private final ParcelFileDescriptor master;
    /** Keeps keystrokes in order, off the UI thread: a full pipe would block it. */
    private final ExecutorService writer =
            new ThreadPoolExecutor(1, 1, 0, TimeUnit.SECONDS, new LinkedBlockingQueue<>(),
                    // Input after the end is dropped, not an error.
                    new ThreadPoolExecutor.DiscardPolicy());

    private final ByteArrayOutputStream history = new ByteArrayOutputStream();
    private ByteArrayOutputStream pending = new ByteArrayOutputStream();
    private Listener listener;
    private Integer exit;

    Session(String[] argv, String[] env, File cwd, int cols, int rows) throws IOException {
        int[] started = Pty.spawn(argv, env, cwd.getPath(), cols, rows);
        if (started == null) throw new IOException("could not start mushi");
        fd = started[0];
        pid = started[1];
        master = ParcelFileDescriptor.adoptFd(fd);
        new Thread(this::pump, "mushi-output").start();
    }

    private void pump() {
        byte[] chunk = new byte[16384];
        try (FileInputStream in = new FileInputStream(master.getFileDescriptor())) {
            for (int n; (n = in.read(chunk)) > 0; ) {
                Listener told;
                synchronized (this) {
                    history.write(chunk, 0, n);
                    if (history.size() > 2 * HISTORY_MAX) trimHistory();
                    pending.write(chunk, 0, n);
                    told = listener;
                }
                if (told != null) told.onOutput();
            }
        } catch (IOException ended) {
            // Linux reports EIO here once the program closes the terminal.
        }
        int code = Pty.waitFor(pid);
        Listener told;
        writer.shutdown();
        synchronized (this) {
            exit = code;
            told = listener;
            try {
                master.close();
            } catch (IOException ignored) {
                // Nothing left to lose.
            }
        }
        if (told != null) told.onExit(code);
    }

    /** Keeps the newest part, from a line start so no escape sequence is cut. */
    private void trimHistory() {
        byte[] all = history.toByteArray();
        int from = all.length - HISTORY_MAX;
        while (from < all.length && all[from - 1] != '\n') from++;
        history.reset();
        history.write(all, from, all.length - from);
    }

    /** Shows this session on {@code next}, from its kept history on. */
    synchronized void attach(Listener next) {
        listener = next;
        pending = new ByteArrayOutputStream();
        pending.write(history.toByteArray(), 0, history.size());
    }

    synchronized void detach(Listener old) {
        if (listener == old) {
            listener = null;
            pending = new ByteArrayOutputStream();
        }
    }

    synchronized byte[] takeOutput() {
        byte[] out = pending.toByteArray();
        pending.reset();
        return out;
    }

    synchronized Integer exitCode() {
        return exit;
    }

    synchronized boolean running() {
        return exit == null;
    }

    void write(String text) {
        byte[] bytes = text.getBytes(StandardCharsets.UTF_8);
        writer.execute(() -> {
            try {
                // Not closed: the descriptor belongs to `master`.
                new FileOutputStream(master.getFileDescriptor()).write(bytes);
            } catch (IOException gone) {
                // The program ended; `pump` reports it.
            }
        });
    }

    synchronized void resize(int cols, int rows) {
        if (exit == null) Pty.resize(fd, cols, rows);
    }

    synchronized void stop() {
        listener = null;
        if (exit != null) return;
        // The commands it runs lead sessions of their own, so a hang-up of the
        // terminal does not reach them.
        for (int child : descendants()) Process.sendSignal(child, Process.SIGNAL_KILL);
        Pty.hangUp(pid);
    }

    private List<Integer> descendants() {
        Map<Integer, Integer> parents = new HashMap<>();
        String[] entries = new File("/proc").list();
        for (String entry : entries == null ? new String[0] : entries) {
            if (!entry.matches("\\d+")) continue;
            try {
                String stat = new String(Files.readAllBytes(Paths.get("/proc", entry, "stat")),
                        StandardCharsets.UTF_8);
                // "pid (name) state parent ...", where the name may hold anything.
                String[] rest = stat.substring(stat.lastIndexOf(')') + 2).split(" ");
                parents.put(Integer.valueOf(entry), Integer.valueOf(rest[1]));
            } catch (IOException | RuntimeException gone) {
                // It ended meanwhile, or belongs to another app.
            }
        }
        List<Integer> found = new ArrayList<>(List.of(pid));
        for (int i = 0; i < found.size(); i++) {
            int parent = found.get(i);
            parents.forEach((child, of) -> {
                if (of == parent) found.add(child);
            });
        }
        return found.subList(1, found.size());
    }
}

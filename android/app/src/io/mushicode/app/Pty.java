package io.mushicode.app;

/** A program on a pseudo-terminal; see {@code cpp/pty.c}. */
final class Pty {
    static {
        System.loadLibrary("pty");
    }

    private Pty() {}

    static native int[] spawn(String[] argv, String[] env, String cwd, int cols, int rows);

    static native void resize(int fd, int cols, int rows);

    static native int waitFor(int pid);

    static native void hangUp(int pid);
}

// Runs one program on a pseudo-terminal, which Java has no API for.
#include <jni.h>
#include <pty.h>
#include <signal.h>
#include <stdlib.h>
#include <string.h>
#include <sys/ioctl.h>
#include <sys/wait.h>
#include <unistd.h>

static char **copy_strings(JNIEnv *env, jobjectArray array) {
    jsize n = (*env)->GetArrayLength(env, array);
    char **out = calloc((size_t)n + 1, sizeof(char *));
    for (jsize i = 0; out && i < n; i++) {
        jstring s = (*env)->GetObjectArrayElement(env, array, i);
        const char *utf = (*env)->GetStringUTFChars(env, s, NULL);
        out[i] = strdup(utf);
        (*env)->ReleaseStringUTFChars(env, s, utf);
        (*env)->DeleteLocalRef(env, s);
    }
    return out;
}

static void free_strings(char **strings) {
    for (char **s = strings; s && *s; s++) free(*s);
    free(strings);
}

// {master descriptor, pid}, or null when the program could not be started.
JNIEXPORT jintArray JNICALL Java_io_mushicode_app_Pty_spawn(
        JNIEnv *env, jclass cls, jobjectArray jargv, jobjectArray jenvp, jstring jcwd,
        jint cols, jint rows) {
    (void)cls;
    // All allocation happens before the fork: the child of a threaded process
    // may only make async-signal-safe calls.
    char **argv = copy_strings(env, jargv);
    char **envp = copy_strings(env, jenvp);
    const char *cwd = (*env)->GetStringUTFChars(env, jcwd, NULL);
    struct winsize size = {.ws_row = (unsigned short)rows, .ws_col = (unsigned short)cols};
    int master = -1;
    pid_t pid = argv && envp && cwd ? forkpty(&master, NULL, NULL, &size) : -1;
    if (pid == 0) {
        sigset_t none;
        sigemptyset(&none);
        sigprocmask(SIG_SETMASK, &none, NULL);
        signal(SIGPIPE, SIG_DFL);
        for (int fd = 3; fd < 1024; fd++) close(fd);
        if (chdir(cwd) == 0) execve(argv[0], argv, envp);
        _exit(127);
    }
    (*env)->ReleaseStringUTFChars(env, jcwd, cwd);
    free_strings(argv);
    free_strings(envp);
    if (pid < 0) return NULL;
    jint pair[2] = {master, pid};
    jintArray result = (*env)->NewIntArray(env, 2);
    (*env)->SetIntArrayRegion(env, result, 0, 2, pair);
    return result;
}

JNIEXPORT void JNICALL Java_io_mushicode_app_Pty_resize(
        JNIEnv *env, jclass cls, jint fd, jint cols, jint rows) {
    (void)env;
    (void)cls;
    struct winsize size = {.ws_row = (unsigned short)rows, .ws_col = (unsigned short)cols};
    ioctl(fd, TIOCSWINSZ, &size);
}

// The exit code, or 128 + the signal that ended it.
JNIEXPORT jint JNICALL Java_io_mushicode_app_Pty_waitFor(JNIEnv *env, jclass cls, jint pid) {
    (void)env;
    (void)cls;
    int status = 0;
    if (TEMP_FAILURE_RETRY(waitpid(pid, &status, 0)) < 0) return -1;
    return WIFEXITED(status) ? WEXITSTATUS(status) : 128 + WTERMSIG(status);
}

JNIEXPORT void JNICALL Java_io_mushicode_app_Pty_hangUp(JNIEnv *env, jclass cls, jint pid) {
    (void)env;
    (void)cls;
    killpg(pid, SIGHUP);
    killpg(pid, SIGKILL);
}

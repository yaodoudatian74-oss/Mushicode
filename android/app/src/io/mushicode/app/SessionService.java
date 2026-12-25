package io.mushicode.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.os.IBinder;

/** Keeps the app's process, and so the running session, alive behind other apps. */
public final class SessionService extends Service {
    private static final String CHANNEL = "session";

    /** The one session, null when none is running. Touched on the main thread. */
    static Session current;

    /** Whether this service has shown its notification and may be stopped. */
    private static boolean started;

    static void begin(Context context) {
        context.startForegroundService(new Intent(context, SessionService.class));
    }

    /** Call with {@link #current} cleared. */
    static void end(Context context) {
        // Android crashes an app that stops such a service before it has shown
        // itself; one still starting finds no session and stops on its own.
        if (started && !Login.running() && !LocalModel.downloading()) {
            context.stopService(new Intent(context, SessionService.class));
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        getSystemService(NotificationManager.class).createNotificationChannel(
                new NotificationChannel(CHANNEL, "作業中のお知らせ",
                        NotificationManager.IMPORTANCE_LOW));
        PendingIntent open = PendingIntent.getActivity(this, 0,
                new Intent(this, MainActivity.class), PendingIntent.FLAG_IMMUTABLE);
        startForeground(1, new Notification.Builder(this, CHANNEL)
                .setSmallIcon(R.drawable.ic_bug)
                .setContentTitle("Mushi Code が動いています")
                .setContentText("タップすると画面に戻ります")
                .setContentIntent(open)
                .setOngoing(true)
                .build());
        started = true;
        // `begin` may also be for a download or for Ageha loading.
        if (current == null && !Login.running() && !LocalModel.downloading()
                && !LocalModel.loading()) stopSelf();
        return START_NOT_STICKY;
    }

    @Override
    public void onDestroy() {
        started = false;
        // Nothing is running: give the model's memory back.
        if (current == null) LocalModel.stop();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}

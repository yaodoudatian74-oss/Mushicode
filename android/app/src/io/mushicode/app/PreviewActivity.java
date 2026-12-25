package io.mushicode.app;

import android.app.Activity;
import android.app.AlertDialog;
import android.graphics.Bitmap;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.PixelCopy;
import android.view.WindowManager;
import android.webkit.WebView;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.SeekBar;
import android.widget.TextView;
import android.widget.Toast;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Runs a web page or game the agent wrote, served from its project folder. */
public final class PreviewActivity extends Activity {
    static final String PROJECT = "project";
    static final String PATH = "path";
    /** Hidden, so it is not listed, kept for undo, or counted as a change. */
    static final String ERRORS = ".preview-errors.txt";
    /** A game's adjustable values: [{name, label, min, max, value}]. */
    private static final String TUNING = "tuning.json";

    /** A picture taken of the game, waiting for the main screen. */
    static String shot;

    private WebView web;
    private File root;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        root = new File(new Home(this).projects, getIntent().getStringExtra(PROJECT));
        // Each play starts a new record.
        File log = new File(root, ERRORS);
        log.delete();
        web = new WebView(this);
        FrameLayout screen = new FrameLayout(this);
        screen.addView(web);
        LinearLayout tools = new LinearLayout(this);
        tools.setAlpha(0.6f);
        if (Home.inside(root, TUNING) != null) tools.addView(tool("🎚 調整", this::tune));
        tools.addView(tool("📷 AIに送る", this::capture));
        screen.addView(tools, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.WRAP_CONTENT,
                FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.TOP | Gravity.END));
        setContentView(screen);
        PageServer.load(web, root, getIntent().getStringExtra(PATH), "p", new PageServer.Errors() {
            @Override
            public void changed(String all) {
                try (OutputStream out = new FileOutputStream(log)) {
                    out.write(all.getBytes(StandardCharsets.UTF_8));
                } catch (IOException ignored) {
                    // A record that cannot be kept must not stop the game.
                }
            }

            @Override
            public void gone() {
                finish();
            }
        });
    }

    private Button tool(String label, Runnable action) {
        Button button = new Button(this);
        button.setText(label);
        button.setTextSize(12);
        button.setOnClickListener(view -> action.run());
        return button;
    }

    /** Takes what is on screen into the project, for the next request. */
    private void capture() {
        Bitmap picture = Bitmap.createBitmap(web.getWidth(), web.getHeight(), Bitmap.Config.ARGB_8888);
        int[] at = new int[2];
        web.getLocationInWindow(at);
        android.graphics.Rect area = new android.graphics.Rect(at[0], at[1],
                at[0] + web.getWidth(), at[1] + web.getHeight());
        PixelCopy.request(getWindow(), area, picture, result -> {
            // Some phones cannot copy the screen; drawing again misses only 3D.
            if (result != PixelCopy.SUCCESS) web.draw(new android.graphics.Canvas(picture));
            try {
                shot = Attachment.keep(picture, root);
                finish();
            } catch (IOException e) {
                Toast.makeText(this, "保存できませんでした", Toast.LENGTH_SHORT).show();
            }
        }, new Handler(Looper.getMainLooper()));
    }

    /** Sliders for the game's values; applying them starts the game again. */
    private void tune() {
        File file = Home.inside(root, TUNING);
        try {
            JSONArray values = new JSONArray(
                    new String(Files.readAllBytes(file.toPath()), StandardCharsets.UTF_8));
            LinearLayout rows = new LinearLayout(this);
            rows.setOrientation(LinearLayout.VERTICAL);
            rows.setPadding(48, 24, 48, 24);
            for (int i = 0; i < values.length(); i++) {
                JSONObject value = values.getJSONObject(i);
                double min = value.getDouble("min");
                double step = (value.getDouble("max") - min) / 100;
                String label = value.optString("label", value.getString("name"));
                TextView title = new TextView(this);
                title.setText(label + ": " + round(value.getDouble("value")));
                SeekBar bar = new SeekBar(this);
                bar.setMax(100);
                bar.setProgress((int) Math.round((value.getDouble("value") - min) / step));
                bar.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
                    @Override
                    public void onProgressChanged(SeekBar seek, int progress, boolean user) {
                        if (!user) return;
                        double now = Math.round((min + step * progress) * 100) / 100.0;
                        title.setText(label + ": " + round(now));
                        try {
                            value.put("value", now);
                        } catch (JSONException ignored) {
                            // Only a number that is not finite is refused.
                        }
                    }

                    @Override
                    public void onStartTrackingTouch(SeekBar seek) {}

                    @Override
                    public void onStopTrackingTouch(SeekBar seek) {}
                });
                rows.addView(title);
                rows.addView(bar);
            }
            android.widget.ScrollView scroll = new android.widget.ScrollView(this);
            scroll.addView(rows);
            new AlertDialog.Builder(this).setTitle("遊びながら調整").setView(scroll)
                    .setPositiveButton("反映して最初から", (dialog, which) -> {
                        try {
                            Files.write(file.toPath(),
                                    values.toString(2).getBytes(StandardCharsets.UTF_8));
                            web.reload();
                        } catch (IOException | JSONException e) {
                            Toast.makeText(this, "保存できませんでした", Toast.LENGTH_SHORT).show();
                        }
                    })
                    .setNegativeButton("閉じる", null).show();
        } catch (IOException | JSONException e) {
            Toast.makeText(this, "tuning.json を読めませんでした", Toast.LENGTH_SHORT).show();
        }
    }

    private static String round(double value) {
        return value == Math.rint(value) ? Long.toString((long) value) : Double.toString(value);
    }

    @Override
    protected void onPause() {
        super.onPause();
        web.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
    }

    @Override
    protected void onDestroy() {
        web.destroy();
        super.onDestroy();
    }
}

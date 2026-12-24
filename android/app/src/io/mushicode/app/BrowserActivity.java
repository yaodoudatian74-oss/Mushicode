package io.mushicode.app;

import android.app.Activity;
import android.graphics.Bitmap;
import android.net.Uri;
import android.os.Bundle;
import android.text.InputType;
import android.view.View;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputMethodManager;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;

/**
 * A plain web browser on Android's built-in Chrome engine. Its pages get no
 * bridge into the app and no access to its files.
 */
public final class BrowserActivity extends Activity {
    static final String URL = "url";
    private static final String HOME = "https://www.google.com/";

    private WebView web;
    private EditText address;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.getSettings().setAllowFileAccess(false);
        web.getSettings().setAllowContentAccess(false);
        web.getSettings().setBuiltInZoomControls(true);
        web.getSettings().setDisplayZoomControls(false);
        web.getSettings().setUseWideViewPort(true);
        web.getSettings().setLoadWithOverviewMode(true);
        web.setWebChromeClient(new WebChromeClient());
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                String scheme = request.getUrl().getScheme();
                // Links that would leave for another app stay unopened.
                return !"https".equals(scheme) && !"http".equals(scheme);
            }

            @Override
            public void onPageStarted(WebView view, String url, Bitmap icon) {
                if (!address.hasFocus()) address.setText(url);
            }

            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                finish();
                return true;
            }
        });

        address = new EditText(this);
        address.setSingleLine();
        address.setHint("検索または URL");
        address.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        address.setImeOptions(EditorInfo.IME_ACTION_GO);
        address.setSelectAllOnFocus(true);
        address.setOnEditorActionListener((view, action, event) -> {
            go(address.getText().toString());
            return true;
        });

        LinearLayout bar = new LinearLayout(this);
        bar.addView(button("✕", view -> finish()));
        bar.addView(button("←", view -> web.goBack()));
        bar.addView(address, new LinearLayout.LayoutParams(0,
                LinearLayout.LayoutParams.WRAP_CONTENT, 1));
        bar.addView(button("→", view -> web.goForward()));
        bar.addView(button("↻", view -> web.reload()));
        LinearLayout page = new LinearLayout(this);
        page.setOrientation(LinearLayout.VERTICAL);
        page.addView(bar);
        page.addView(web, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, 0, 1));
        setContentView(page);

        String url = getIntent().getStringExtra(URL);
        web.loadUrl(url == null ? HOME : url);
    }

    private Button button(String label, View.OnClickListener action) {
        Button button = new Button(this);
        button.setText(label);
        button.setMinWidth(0);
        button.setMinimumWidth(0);
        int width = (int) (44 * getResources().getDisplayMetrics().density);
        button.setLayoutParams(new LinearLayout.LayoutParams(width,
                LinearLayout.LayoutParams.WRAP_CONTENT));
        button.setOnClickListener(action);
        return button;
    }

    /** Opens what was typed: an address as it is, anything else as a search. */
    private void go(String typed) {
        String text = typed.trim();
        if (text.isEmpty()) return;
        String url;
        if (text.startsWith("https://") || text.startsWith("http://")) url = text;
        else if (text.matches("[^\\s/]+\\.[A-Za-z]{2,}(/\\S*)?")) url = "https://" + text;
        else url = HOME + "search?q=" + Uri.encode(text);
        address.clearFocus();
        getSystemService(InputMethodManager.class)
                .hideSoftInputFromWindow(address.getWindowToken(), 0);
        web.requestFocus();
        web.loadUrl(url);
    }

    @Override
    public void onBackPressed() {
        if (web.canGoBack()) web.goBack();
        else finish();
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

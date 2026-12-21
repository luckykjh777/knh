package org.knhcommunity.app;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.webkit.*;
import android.widget.*;

/** Small HTTPS-only client. Accounts and AI keys remain on the existing service. */
public final class MainActivity extends Activity {
    private static final String HOME = "https://knh-community.luckykjh0428.workers.dev/";
    private static final int PICK_FILE = 101, MICROPHONE = 102;
    private WebView web;
    private ProgressBar progress;
    private LinearLayout error;
    private ValueCallback<Uri[]> fileCallback;
    private PermissionRequest audioRequest;

    private boolean trusted(Uri uri) {
        return uri != null && "https".equals(uri.getScheme())
            && "knh-community.luckykjh0428.workers.dev".equals(uri.getHost())
            && (uri.getPort() == -1 || uri.getPort() == 443);
    }

    @Override public void onCreate(Bundle saved) {
        super.onCreate(saved);
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setFitsSystemWindows(true);
        root.setBackgroundColor(0xff10131c);
        progress = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        root.addView(progress, new LinearLayout.LayoutParams(-1, 6));
        web = new WebView(this);
        web.setBackgroundColor(0xff10131c);
        root.addView(web, new LinearLayout.LayoutParams(-1, 0, 1));
        error = new LinearLayout(this);
        error.setOrientation(LinearLayout.VERTICAL);
        error.setPadding(32, 60, 32, 32);
        TextView message = new TextView(this);
        message.setText("사이트에 연결하지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요.");
        message.setTextSize(18);
        error.addView(message);
        Button retry = new Button(this);
        retry.setText("다시 연결");
        retry.setOnClickListener(v -> web.loadUrl(HOME));
        error.addView(retry);
        Button browser = new Button(this);
        browser.setText("브라우저에서 열기");
        browser.setOnClickListener(v -> openExternal(Uri.parse(HOME)));
        error.addView(browser);
        error.setVisibility(View.GONE);
        root.addView(error, new LinearLayout.LayoutParams(-1, -1));
        setContentView(root);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setSafeBrowsingEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(true);
        settings.setSupportMultipleWindows(true);
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, false);
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                if (trusted(request.getUrl())) return false;
                if (request.isForMainFrame()) openExternal(request.getUrl());
                return true;
            }
            @Override public void onPageStarted(WebView view, String url, android.graphics.Bitmap icon) {
                if (audioRequest != null) { audioRequest.deny(); audioRequest = null; }
                error.setVisibility(View.GONE);
                web.setVisibility(View.VISIBLE);
            }
            @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError e) {
                if (request.isForMainFrame()) showError();
            }
            @Override public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse response) {
                if (request.isForMainFrame() && response.getStatusCode() >= 500) showError();
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public void onProgressChanged(WebView view, int value) {
                progress.setProgress(value);
                progress.setVisibility(value == 100 ? View.GONE : View.VISIBLE);
            }
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (!trusted(Uri.parse(view.getUrl() == null ? "" : view.getUrl()))) return false;
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = callback;
                Intent picker = new Intent(Intent.ACTION_GET_CONTENT);
                picker.addCategory(Intent.CATEGORY_OPENABLE);
                String[] types = params.getAcceptTypes();
                // HTML can contain extension filters that are not Android MIME types.
                java.util.ArrayList<String> mime = new java.util.ArrayList<>();
                for (String type : types) if (type.contains("/") && !type.contains(",")) mime.add(type);
                picker.setType(mime.size() == 1 ? mime.get(0) : "*/*");
                if (mime.size() > 1) picker.putExtra(Intent.EXTRA_MIME_TYPES, mime.toArray(new String[0]));
                picker.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
                try { startActivityForResult(Intent.createChooser(picker, "첨부할 파일 선택"), PICK_FILE); }
                catch (android.content.ActivityNotFoundException e) { callback.onReceiveValue(null); fileCallback = null; }
                return true;
            }
            @Override public void onPermissionRequest(PermissionRequest request) {
                runOnUiThread(() -> {
                    if (!trusted(request.getOrigin()) || !trusted(Uri.parse(web.getUrl() == null ? "" : web.getUrl()))) { request.deny(); return; }
                    boolean audio = java.util.Arrays.asList(request.getResources()).contains(PermissionRequest.RESOURCE_AUDIO_CAPTURE);
                    if (!audio) { request.deny(); return; }
                    if (audioRequest != null) audioRequest.deny();
                    audioRequest = request;
                    if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) grantAudio();
                    else requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, MICROPHONE);
                });
            }
            @Override public void onPermissionRequestCanceled(PermissionRequest request) {
                if (audioRequest == request) audioRequest = null;
            }
            @Override public boolean onCreateWindow(WebView view, boolean dialog, boolean userGesture, android.os.Message message) {
                if (!userGesture) return false;
                WebView popup = new WebView(MainActivity.this);
                popup.setWebViewClient(new WebViewClient() {
                    @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest request) {
                        if (trusted(request.getUrl())) web.loadUrl(request.getUrl().toString());
                        else openExternal(request.getUrl());
                        v.destroy(); return true;
                    }
                });
                ((WebView.WebViewTransport)message.obj).setWebView(popup);
                message.sendToTarget(); return true;
            }
        });
        web.setDownloadListener((url, agent, disposition, type, length) -> openExternal(Uri.parse(url)));
        if (saved == null || web.restoreState(saved) == null) web.loadUrl(HOME);
    }

    private void showError() { web.setVisibility(View.GONE); error.setVisibility(View.VISIBLE); progress.setVisibility(View.GONE); }
    private void openExternal(Uri uri) {
        if (!java.util.Arrays.asList("https", "http", "mailto", "tel").contains(uri.getScheme())) {
            Toast.makeText(this, "이 링크 형식은 브라우저에서 열어 주세요.", Toast.LENGTH_SHORT).show(); return;
        }
        try { startActivity(new Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE)); }
        catch (android.content.ActivityNotFoundException e) { Toast.makeText(this, "링크를 열 앱이 없어요.", Toast.LENGTH_SHORT).show(); }
    }
    private void grantAudio() {
        if (audioRequest == null) return;
        if (trusted(audioRequest.getOrigin()) && trusted(Uri.parse(web.getUrl() == null ? "" : web.getUrl())))
            audioRequest.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});
        else audioRequest.deny();
        audioRequest = null;
    }
    @Override public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(code, permissions, results);
        if (code == MICROPHONE && audioRequest != null) {
            if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED) grantAudio();
            else { audioRequest.deny(); audioRequest = null; }
        }
    }
    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request == PICK_FILE && fileCallback != null) {
            fileCallback.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result, data)); fileCallback = null;
        }
    }
    @Override public void onBackPressed() {
        if (web.canGoBack()) web.goBack();
        else new AlertDialog.Builder(this).setMessage("KNH Community를 닫을까요?").setNegativeButton("취소", null).setPositiveButton("닫기", (d, w) -> finish()).show();
    }
    @Override protected void onSaveInstanceState(Bundle state) { super.onSaveInstanceState(state); web.saveState(state); }
    @Override protected void onPause() { CookieManager.getInstance().flush(); super.onPause(); }
    @Override protected void onDestroy() {
        if (fileCallback != null) fileCallback.onReceiveValue(null);
        if (audioRequest != null) audioRequest.deny();
        web.destroy(); super.onDestroy();
    }
}

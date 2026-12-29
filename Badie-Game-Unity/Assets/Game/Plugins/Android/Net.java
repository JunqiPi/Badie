package rsvp.badie.play;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Outline;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.ViewOutlineProvider;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import org.json.JSONException;
import org.json.JSONObject;

/** 要联网的才用得到：分享链接、登录前的人机验证。国内版不带这个文件（Editor/Android.cs） */
public final class Net {
    private Net() {}

    /** 系统的分享面板 */
    public static void share(Activity app, String text, String url) {
        app.runOnUiThread(() -> app.startActivity(Intent.createChooser(new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text + " " + url), null)));
    }

    // ———— 人机验证：网站上的 /captcha/ 页。平时看不见，要点一下的时候才露出来。和 Plugins/iOS/SignIn.mm 一样

    private static Check check;
    /** 答案，一段 JSON：{"token":"…"} | {"cancel":true} | {"error":"…"}。C# 那边隔一会儿来取 */
    private static volatile String said = "";

    public static String said() {
        return said;
    }

    public static void human(Activity app, String page) {
        said = "";
        app.runOnUiThread(() -> {
            if (check != null) check.done("{\"cancel\":true}");
            check = new Check(app, page);
        });
    }

    /** 不想验了：按了返回键 */
    public static void close(Activity app) {
        app.runOnUiThread(() -> {
            if (check != null) check.done("{\"cancel\":true}");
        });
    }

    @SuppressLint({"SetJavaScriptEnabled", "ViewConstructor"})
    private static final class Check extends FrameLayout {
        private final WebView web;
        private boolean shown;

        Check(Activity app, String page) {
            super(app);
            float dp = getResources().getDisplayMetrics().density;
            setBackgroundColor(0x99000000);
            // 完全透明的网页可能会被停掉，留一点点
            setAlpha(0.011f);
            web = new WebView(app);
            web.getSettings().setJavaScriptEnabled(true);
            web.getSettings().setDomStorageEnabled(true);
            web.getSettings().setCacheMode(WebSettings.LOAD_NO_CACHE);
            web.setBackgroundColor(Color.WHITE);
            web.setClipToOutline(true);
            web.setOutlineProvider(new ViewOutlineProvider() {
                @Override
                public void getOutline(View view, Outline outline) {
                    outline.setRoundRect(0, 0, view.getWidth(), view.getHeight(), 14 * dp);
                }
            });
            web.addJavascriptInterface(new Ear(), "BadieCaptcha");
            web.setWebViewClient(new WebViewClient() {
                @Override
                public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                    if (request.isForMainFrame()) done("{\"error\":\"offline\"}");
                }
            });
            int wide = Math.min((int) (340 * dp), getResources().getDisplayMetrics().widthPixels - (int) (24 * dp));
            addView(web, new LayoutParams(wide, (int) (110 * dp), Gravity.CENTER));
            // 点旁边也是不验了
            setOnClickListener(v -> done("{\"cancel\":true}"));
            app.addContentView(this, new ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
            web.loadUrl(page);
            // 一直没动静就算没成；正等着人点的不算
            postDelayed(() -> {
                if (!shown) done("{\"error\":\"captcha_failed\"}");
            }, 25000);
        }

        /** 还看不见的时候，手指点的是下面的游戏 */
        @Override
        public boolean dispatchTouchEvent(MotionEvent e) {
            return shown && super.dispatchTouchEvent(e);
        }

        void done(String answer) {
            if (check != this) return;
            check = null;
            ((ViewGroup) getParent()).removeView(this);
            web.destroy();
            said = answer;
        }

        private final class Ear {
            /** 网页那条线程上来的，回到界面这条再动 */
            @JavascriptInterface
            public void postMessage(String text) {
                Check.this.post(() -> hear(text));
            }
        }

        private void hear(String text) {
            try {
                JSONObject o = new JSONObject(text);
                if (o.has("token")) done(new JSONObject().put("token", o.getString("token")).toString());
                else if (o.optBoolean("interactive")) {
                    shown = true;
                    setAlpha(1);
                } else if (o.has("error")) done("{\"error\":\"captcha_failed\"}");
            } catch (JSONException e) {
                done("{\"error\":\"captcha_failed\"}");
            }
        }
    }
}

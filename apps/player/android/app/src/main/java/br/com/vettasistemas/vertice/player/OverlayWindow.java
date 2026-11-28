package br.com.vettasistemas.vertice.player;

import android.annotation.SuppressLint;
import android.content.Context;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.util.Log;
import android.view.Gravity;
import android.view.WindowManager;
import android.webkit.WebView;

/**
 * Sobreposição do painel por cima de OUTRO app (a TV, o YouTube…), quando uma tarefa agendada tira o
 * player da frente. Janela transparente que não pega foco nem toque: o controle continua no outro
 * app. O HTML é o mesmo da sobreposição dentro do player (com as regras de horário dentro dele).
 */
final class OverlayWindow {
    private static final String TAG = "VerticeSobreposicao";
    private static final Handler MAIN = new Handler(Looper.getMainLooper());
    private static String html = "";
    private static boolean otherApps = false;
    private static WebView view;

    private OverlayWindow() { }

    static void set(String newHtml, boolean onOtherApps) {
        html = newHtml == null ? "" : newHtml;
        otherApps = onOtherApps;
        if (html.isEmpty() || !otherApps) MAIN.post(OverlayWindow::hide);
        else if (view != null) MAIN.post(() -> { if (view != null) load(view); });
    }

    /** O player saiu da frente: mostra se uma tarefa abriu outro app e há camadas para outros apps. */
    static void showIfHandedOff(Context ctx) {
        if (!TaskScheduler.handedOff || html.isEmpty() || !otherApps) return;
        if (Build.VERSION.SDK_INT >= 23 && !Settings.canDrawOverlays(ctx)) return;
        final Context app = ctx.getApplicationContext();
        MAIN.post(() -> show(app));
    }

    @SuppressLint("SetJavaScriptEnabled")
    private static void show(Context app) {
        if (view != null) return;
        try {
            WindowManager wm = (WindowManager) app.getSystemService(Context.WINDOW_SERVICE);
            int type = Build.VERSION.SDK_INT >= 26 ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY : WindowManager.LayoutParams.TYPE_PHONE;
            WindowManager.LayoutParams lp = new WindowManager.LayoutParams(
                WindowManager.LayoutParams.MATCH_PARENT, WindowManager.LayoutParams.MATCH_PARENT, type,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE
                    | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN | WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED,
                PixelFormat.TRANSLUCENT);
            lp.gravity = Gravity.TOP | Gravity.START;
            WebView w = new WebView(app);
            w.setBackgroundColor(Color.TRANSPARENT);
            w.getSettings().setJavaScriptEnabled(true);
            w.setFocusable(false);
            load(w);
            wm.addView(w, lp);
            view = w;
        } catch (Exception e) {
            Log.w(TAG, "não mostrou a sobreposição", e);
        }
    }

    private static void load(WebView w) {
        w.loadDataWithBaseURL("https://vertice.local/", html, "text/html", "utf-8", null);
    }

    /** O player voltou para a frente. */
    static void hide() {
        if (view == null) return;
        try {
            WindowManager wm = (WindowManager) view.getContext().getSystemService(Context.WINDOW_SERVICE);
            wm.removeView(view);
            view.destroy();
        } catch (Exception e) {
            Log.w(TAG, "não tirou a sobreposição", e);
        }
        view = null;
    }
}

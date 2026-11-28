package br.com.vettasistemas.vertice.player;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.os.Build;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.List;

/**
 * Tarefas agendadas do launcher (Telas › Tarefas agendadas no painel).
 *
 * O player manda os próximos eventos (48 h): voltar ao player, ir para a tela normal da TV, abrir um
 * app, reiniciar, limpar o cache, procurar atualização. Cada um vira um alarme do Android, que dispara
 * mesmo com outro app na frente ou com o player fechado, e é refeito quando o aparelho liga.
 * Para abrir telas a partir de um alarme o Android 10+ exige "Sobrepor a outros apps" (o mesmo que o
 * player já pede para abrir sozinho no boot).
 */
public class TaskScheduler extends BroadcastReceiver {
    private static final String TAG = "VerticeTarefas";
    private static final String PREFS = "vertice_tarefas";
    private static final int MAX = 40;
    private static final int BASE_CODE = 7100;

    /** O player saiu da frente por uma tarefa (a sobreposição aparece por cima do outro app). */
    static volatile boolean handedOff = false;

    static SharedPreferences prefs(Context ctx) {
        return ctx.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    /** Troca todos os alarmes pelos eventos novos ([{at, action, pkg}]). */
    static int schedule(Context ctx, JSONArray events) {
        Context app = ctx.getApplicationContext();
        AlarmManager am = (AlarmManager) app.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return 0;
        int old = prefs(app).getInt("count", MAX);
        for (int i = 0; i < Math.max(old, MAX); i++) {
            PendingIntent pi = pending(app, i, null, null, PendingIntent.FLAG_NO_CREATE);
            if (pi != null) { am.cancel(pi); pi.cancel(); }
        }
        long now = System.currentTimeMillis();
        int n = 0;
        for (int i = 0; i < events.length() && n < MAX; i++) {
            JSONObject e = events.optJSONObject(i);
            if (e == null) continue;
            long at = e.optLong("at", 0);
            String action = e.optString("action", "");
            if (at <= now || action.isEmpty()) continue;
            PendingIntent pi = pending(app, n, action, e.optString("pkg", ""), PendingIntent.FLAG_UPDATE_CURRENT);
            boolean exact = Build.VERSION.SDK_INT < 31 || am.canScheduleExactAlarms();
            if (Build.VERSION.SDK_INT >= 23) {
                if (exact) am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi);
                else am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi);
            } else {
                am.setExact(AlarmManager.RTC_WAKEUP, at, pi);
            }
            n++;
        }
        prefs(app).edit().putInt("count", n).putString("events", events.toString()).apply();
        Log.i(TAG, n + " alarmes agendados");
        return n;
    }

    /** O aparelho ligou: refaz os alarmes que ainda estão no futuro. */
    static void restore(Context ctx) {
        try {
            schedule(ctx, new JSONArray(prefs(ctx).getString("events", "[]")));
        } catch (Exception e) {
            Log.w(TAG, "não refez os alarmes", e);
        }
    }

    private static PendingIntent pending(Context ctx, int i, String action, String pkg, int extra) {
        Intent it = new Intent(ctx, TaskScheduler.class).setAction("br.com.vettasistemas.vertice.TAREFA." + i);
        if (action != null) it.putExtra("action", action).putExtra("pkg", pkg);
        int flags = extra | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
        return PendingIntent.getBroadcast(ctx, BASE_CODE + i, it, flags);
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        String action = intent.getStringExtra("action");
        String pkg = intent.getStringExtra("pkg");
        if (action == null) return;
        Log.i(TAG, "tarefa: " + action + (pkg != null && !pkg.isEmpty() ? " " + pkg : ""));
        run(context, action, pkg);
    }

    /** Executa uma ação (também usada pelo player pelo método launch). */
    static boolean run(Context ctx, String action, String pkg) {
        switch (action) {
            case "tv":
            case "app": {
                Intent target = "app".equals(action) && pkg != null && !pkg.isEmpty() ? appIntent(ctx, pkg) : tvHome(ctx);
                if (target == null) {
                    Log.w(TAG, "nada para abrir (" + action + " " + pkg + ")");
                    return false;
                }
                handedOff = true;
                try {
                    ctx.startActivity(target.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED));
                    return true;
                } catch (Exception e) {
                    handedOff = false;
                    Log.w(TAG, "não abriu " + target, e);
                    return false;
                }
            }
            case "restart":
            case "clearCache":
            case "update":
                // O player faz a manutenção quando abrir (takePendingTask).
                prefs(ctx).edit().putString("pending", action).apply();
                return openPlayer(ctx);
            case "player":
            default:
                return openPlayer(ctx);
        }
    }

    static boolean openPlayer(Context ctx) {
        try {
            Intent i = new Intent(ctx, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            ctx.startActivity(i);
            return true;
        } catch (Exception e) {
            Log.w(TAG, "não abriu o player", e);
            return false;
        }
    }

    static String takePending(Context ctx) {
        String t = prefs(ctx).getString("pending", "");
        if (!t.isEmpty()) prefs(ctx).edit().remove("pending").apply();
        return t;
    }

    /** App pelo nome do pacote: primeiro a versão de TV (Leanback), senão a comum. */
    static Intent appIntent(Context ctx, String pkg) {
        PackageManager pm = ctx.getPackageManager();
        Intent i = null;
        if (Build.VERSION.SDK_INT >= 21) i = pm.getLeanbackLaunchIntentForPackage(pkg);
        if (i == null) i = pm.getLaunchIntentForPackage(pkg);
        return i;
    }

    /**
     * Tela normal da TV: outra tela inicial instalada (o Vértice pode ser a padrão, então abrir "Início"
     * cairia nele mesmo). Prefere a escolhida no painel quando ela é uma tela inicial.
     */
    static Intent tvHome(Context ctx) {
        PackageManager pm = ctx.getPackageManager();
        Intent home = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME);
        List<ResolveInfo> list = pm.queryIntentActivities(home, 0);
        String me = ctx.getPackageName();
        for (ResolveInfo r : list) {
            if (r.activityInfo == null || me.equals(r.activityInfo.packageName)) continue;
            if ("com.android.settings".equals(r.activityInfo.packageName)) continue; // "FallbackHome"
            return new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME)
                .setComponent(new ComponentName(r.activityInfo.packageName, r.activityInfo.name));
        }
        return null;
    }

    /** Apps que abrem no aparelho (para o painel listar nas tarefas). */
    static JSONArray listApps(Context ctx) {
        PackageManager pm = ctx.getPackageManager();
        JSONArray out = new JSONArray();
        java.util.Set<String> seen = new java.util.HashSet<>();
        String me = ctx.getPackageName();
        String[] cats = Build.VERSION.SDK_INT >= 21
            ? new String[] { Intent.CATEGORY_LEANBACK_LAUNCHER, Intent.CATEGORY_LAUNCHER, Intent.CATEGORY_HOME }
            : new String[] { Intent.CATEGORY_LAUNCHER, Intent.CATEGORY_HOME };
        for (String cat : cats) {
            for (ResolveInfo r : pm.queryIntentActivities(new Intent(Intent.ACTION_MAIN).addCategory(cat), 0)) {
                if (r.activityInfo == null) continue;
                String p = r.activityInfo.packageName;
                if (me.equals(p) || "com.android.settings".equals(p) && Intent.CATEGORY_HOME.equals(cat)) continue;
                if (!seen.add(p + "|" + Intent.CATEGORY_HOME.equals(cat))) continue;
                try {
                    JSONObject o = new JSONObject();
                    o.put("pkg", p);
                    o.put("label", String.valueOf(r.loadLabel(pm)));
                    o.put("home", Intent.CATEGORY_HOME.equals(cat));
                    out.put(o);
                } catch (Exception ignored) { }
                if (out.length() >= 150) return out;
            }
        }
        return out;
    }
}

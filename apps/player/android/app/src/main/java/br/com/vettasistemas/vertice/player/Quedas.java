package br.com.vettasistemas.vertice.player;

import android.content.Context;
import android.content.SharedPreferences;

import com.getcapacitor.JSObject;

/** Últimas quedas do player (página que caiu ou falha do app): vão no diagnóstico para o painel. */
final class Quedas {
    private Quedas() {}

    private static SharedPreferences p(Context c) {
        return c.getApplicationContext().getSharedPreferences("vertice_quedas", Context.MODE_PRIVATE);
    }

    static void anotar(Context c, String motivo) {
        try {
            SharedPreferences sp = p(c);
            long agora = System.currentTimeMillis();
            long desde = sp.getLong("desde", 0);
            int n = agora - desde < 3_600_000L ? sp.getInt("n", 0) + 1 : 1;
            sp.edit()
                .putLong("at", agora)
                .putString("motivo", motivo == null ? "" : motivo.substring(0, Math.min(300, motivo.length())))
                .putInt("n", n)
                .putLong("desde", n == 1 ? agora : desde)
                .commit();
        } catch (Exception ignored) { }
    }

    /** Reabre em 3 s; caindo em ciclo (4+ vezes na última hora), espera 2 min para não piscar sem parar. */
    static long espera(Context c) {
        return p(c).getInt("n", 0) >= 4 ? 120_000L : 3000L;
    }

    static JSObject info(Context c) {
        SharedPreferences sp = p(c);
        if (sp.getLong("at", 0) == 0) return null;
        JSObject o = new JSObject();
        o.put("at", sp.getLong("at", 0));
        o.put("reason", sp.getString("motivo", ""));
        o.put("lastHour", sp.getInt("n", 0));
        return o;
    }
}

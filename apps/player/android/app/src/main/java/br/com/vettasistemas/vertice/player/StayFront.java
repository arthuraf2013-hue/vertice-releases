package br.com.vettasistemas.vertice.player;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.os.SystemClock;
import android.util.Log;

/**
 * "Manter o player na frente" (ligado por tela no painel): quando o player sai da frente porque
 * alguém apertou início, abriu outro app ou a tela inicial, um alarme o traz de volta em N segundos.
 *
 * Não volta quando:
 *  - uma tarefa agendada tirou a TV do player de propósito (TaskScheduler.handedOff);
 *  - alguém saiu pelo menu do operador (configurações, outra tela inicial, fechar) ou o Android está
 *    instalando uma atualização: pausa de 15 minutos;
 *  - o player está fechando de verdade.
 * O alarme é cancelado assim que o player volta para a frente por qualquer caminho.
 */
final class StayFront {
    private static final String PREFS = "vertice_stay_front";
    private static final int CODIGO = 4243;
    static final long PAUSA_MS = 15 * 60 * 1000L;

    private StayFront() {}

    private static SharedPreferences prefs(Context c) {
        return c.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static void set(Context c, boolean on, int sec) {
        int s = Math.max(5, Math.min(600, sec));
        prefs(c).edit().putBoolean("on", on).putInt("sec", s).apply();
        if (!on) cancel(c);
    }

    static boolean on(Context c) { return prefs(c).getBoolean("on", false); }

    /** Saída de propósito pelo menu do operador ou instalação de atualização. */
    static void pause(Context c) {
        prefs(c).edit().putLong("pauseUntil", System.currentTimeMillis() + PAUSA_MS).apply();
        cancel(c);
    }

    /** Chamado quando o player sai da frente. */
    static void arm(Context c) {
        SharedPreferences p = prefs(c);
        if (!p.getBoolean("on", false) || TaskScheduler.handedOff) return;
        if (System.currentTimeMillis() < p.getLong("pauseUntil", 0)) return;
        long delay = p.getInt("sec", 30) * 1000L;
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        am.set(AlarmManager.ELAPSED_REALTIME_WAKEUP, SystemClock.elapsedRealtime() + delay, intent(c));
        Log.i("Vertice", "Fora da frente: volto em " + (delay / 1000) + " s");
    }

    /** O player voltou para a frente: não precisa mais do alarme. */
    static void cancel(Context c) {
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        if (am != null) am.cancel(intent(c));
    }

    private static PendingIntent intent(Context c) {
        Intent i = new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
        return PendingIntent.getActivity(c.getApplicationContext(), CODIGO, i, flags);
    }
}

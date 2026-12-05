package br.com.vettasistemas.vertice.player;

import android.app.ActivityOptions;
import android.app.AlarmManager;
import android.app.PendingIntent;
import android.app.admin.DevicePolicyManager;
import android.content.BroadcastReceiver;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.provider.Settings;
import android.util.Log;

/**
 * Trazer o player para a frente da TV (ao ligar, depois de atualizar e no "manter na frente").
 *
 * Desde o Android 10 um app fora da tela só consegue abrir a própria tela se:
 *  - for "dono do dispositivo" (ADB, uma vez), ou
 *  - tiver "Sobrepor a outros apps" liberado.
 * E desde o Android 15 (o player mira o 16) o alarme também precisa dizer que pode abrir a tela
 * (setPendingIntentCreatorBackgroundActivityStartMode). Sem isso o Android descartava em silêncio:
 * era por isso que o "voltar para a frente" e o abrir ao ligar não funcionavam.
 *
 * Como tela inicial (launcher) padrão nada disso é preciso para ligar: o Android abre o player sozinho.
 */
public final class Frente extends BroadcastReceiver {
    private static final String TAG = "VerticeFrente";
    static final String ACAO = "br.com.vettasistemas.vertice.FRENTE";
    private static final int CODIGO = 4244;
    private static final Handler MAIN = new Handler(Looper.getMainLooper());

    /** O player está na tela (entre onStart e onStop). */
    static volatile boolean visivel = false;

    /* ---------------- Permissões ---------------- */

    static boolean dono(Context c) {
        try {
            DevicePolicyManager dpm = (DevicePolicyManager) c.getSystemService(Context.DEVICE_POLICY_SERVICE);
            return dpm != null && dpm.isDeviceOwnerApp(c.getPackageName());
        } catch (Exception e) {
            return false;
        }
    }

    static boolean sobrepor(Context c) {
        return Build.VERSION.SDK_INT < 23 || Settings.canDrawOverlays(c);
    }

    /** O Android deixa o player abrir a própria tela sem ninguém tocar? */
    static boolean podeAbrirSozinho(Context c) {
        return Build.VERSION.SDK_INT < 29 || sobrepor(c) || dono(c);
    }

    /* ---------------- Abrir ---------------- */

    /** Licença para abrir a tela vinda de alarme/segundo plano (Android 14+). */
    @SuppressWarnings("deprecation")
    static Bundle opcoes() {
        if (Build.VERSION.SDK_INT < 34) return null;
        try {
            ActivityOptions o = ActivityOptions.makeBasic();
            int modo = Build.VERSION.SDK_INT >= 36
                ? ActivityOptions.MODE_BACKGROUND_ACTIVITY_START_ALLOW_ALWAYS
                : ActivityOptions.MODE_BACKGROUND_ACTIVITY_START_ALLOWED;
            o.setPendingIntentBackgroundActivityStartMode(modo);
            if (Build.VERSION.SDK_INT >= 35) o.setPendingIntentCreatorBackgroundActivityStartMode(modo);
            return o.toBundle();
        } catch (Throwable t) {
            return null;
        }
    }

    static Intent intentPlayer(Context c) {
        return new Intent(c, MainActivity.class)
            .setAction(Intent.ACTION_MAIN)
            .addCategory(Intent.CATEGORY_LAUNCHER)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT | Intent.FLAG_ACTIVITY_SINGLE_TOP);
    }

    /** PendingIntent de abrir uma tela, já com a licença de abrir em segundo plano. */
    static PendingIntent pendente(Context c, int codigo, Intent i, int flags) {
        int f = flags | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
        Bundle o = opcoes();
        return o != null
            ? PendingIntent.getActivity(c.getApplicationContext(), codigo, i, f, o)
            : PendingIntent.getActivity(c.getApplicationContext(), codigo, i, f);
    }

    /** Traz o player para a frente agora. Tenta direto e, se o Android recusar, pelo PendingIntent licenciado. */
    static boolean trazer(Context c, String motivo) {
        if (visivel) return true;
        Log.i(TAG, "trazendo o player para a frente (" + motivo + ")");
        try {
            Bundle o = opcoes();
            if (o != null) c.startActivity(intentPlayer(c), o);
            else c.startActivity(intentPlayer(c));
        } catch (Exception e) {
            Log.w(TAG, "abrir direto falhou", e);
        }
        try {
            PendingIntent pi = pendente(c, CODIGO + 1, intentPlayer(c), PendingIntent.FLAG_UPDATE_CURRENT);
            Bundle o = opcoes();
            if (Build.VERSION.SDK_INT >= 34 && o != null) pi.send(c, 0, null, null, null, null, o);
            else pi.send();
            return true;
        } catch (Exception e) {
            Log.w(TAG, "abrir pelo PendingIntent falhou", e);
            return false;
        }
    }

    /* ---------------- Conferir de novo daqui a pouco ---------------- */

    /**
     * Confere em {delayMs} se o player está na frente e, se não, traz. Funciona com o app em segundo
     * plano (Handler) e também se o processo tiver sido fechado (alarme).
     * motivo: "ligar" (algumas tentativas depois de ligar/atualizar) ou "ficar" (manter na frente).
     */
    static void agendar(Context c, long delayMs, String motivo, int tentativa) {
        Context app = c.getApplicationContext();
        MAIN.removeCallbacksAndMessages(null);
        MAIN.postDelayed(() -> conferir(app, motivo, tentativa), delayMs);
        AlarmManager am = (AlarmManager) app.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        PendingIntent pi = alarme(app, motivo, tentativa);
        long at = SystemClock.elapsedRealtime() + delayMs + 1500;
        try {
            boolean exato = Build.VERSION.SDK_INT < 31 || am.canScheduleExactAlarms();
            if (Build.VERSION.SDK_INT >= 23) {
                if (exato) am.setExactAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, at, pi);
                else am.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, at, pi);
            } else {
                am.setExact(AlarmManager.ELAPSED_REALTIME_WAKEUP, at, pi);
            }
        } catch (Exception e) {
            am.set(AlarmManager.ELAPSED_REALTIME_WAKEUP, at, pi);
        }
    }

    static void cancelar(Context c) {
        MAIN.removeCallbacksAndMessages(null);
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        if (am != null) am.cancel(alarme(c.getApplicationContext(), null, 0));
    }

    private static PendingIntent alarme(Context c, String motivo, int tentativa) {
        Intent i = new Intent(c, Frente.class).setAction(ACAO);
        if (motivo != null) i.putExtra("motivo", motivo).putExtra("tentativa", tentativa);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
        return PendingIntent.getBroadcast(c, CODIGO, i, flags);
    }

    private static void conferir(Context c, String motivo, int tentativa) {
        if (visivel) return;
        if ("ficar".equals(motivo)) {
            if (!StayFront.deveVoltar(c)) return;
            trazer(c, "manter na frente");
            // Confere de novo: se o Android recusou ou alguém saiu outra vez, tenta no próximo intervalo.
            agendar(c, StayFront.intervaloMs(c), "ficar", tentativa + 1);
        } else if ("voltar".equals(motivo)) {
            // Saiu para liberar uma permissão (configurações, escolha de tela inicial) e não voltou.
            trazer(c, "voltar das permissões");
            if (tentativa < 1) agendar(c, 60000, "voltar", tentativa + 1);
        } else {
            trazer(c, "ligou (tentativa " + (tentativa + 1) + ")");
            // Algumas TV Box mostram a tela inicial delas por cima logo depois de ligar: tenta de novo.
            if (tentativa < 4) agendar(c, tentativa < 2 ? 10000 : 30000, "ligar", tentativa + 1);
        }
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null || !ACAO.equals(intent.getAction())) return;
        conferir(context.getApplicationContext(), intent.getStringExtra("motivo"), intent.getIntExtra("tentativa", 0));
    }

    /* ---------------- Dono do dispositivo: tela inicial fixa ---------------- */

    /** Dono do dispositivo: o player vira a tela inicial sem perguntar (e ninguém troca sem o ADB). */
    static boolean fixarInicial(Context c) {
        if (!dono(c)) return false;
        try {
            DevicePolicyManager dpm = (DevicePolicyManager) c.getSystemService(Context.DEVICE_POLICY_SERVICE);
            ComponentName admin = new ComponentName(c, AdminReceiver.class);
            IntentFilter f = new IntentFilter(Intent.ACTION_MAIN);
            f.addCategory(Intent.CATEGORY_HOME);
            f.addCategory(Intent.CATEGORY_DEFAULT);
            dpm.addPersistentPreferredActivity(admin, f, new ComponentName(c.getPackageName(), c.getPackageName() + ".HomeLauncher"));
            Log.i(TAG, "dono do dispositivo: player fixado como tela inicial");
            return true;
        } catch (Exception e) {
            Log.w(TAG, "não fixou a tela inicial", e);
            return false;
        }
    }
}

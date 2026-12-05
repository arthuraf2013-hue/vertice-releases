package br.com.vettasistemas.vertice.player;

import android.content.Context;
import android.content.SharedPreferences;
import android.util.Log;

/**
 * "Manter o player na frente" (ligado por tela no painel): quando o player sai da frente porque
 * alguém apertou início, abriu outro app ou a tela inicial, ele volta sozinho em N segundos
 * (e continua tentando a cada N segundos enquanto não estiver na tela).
 *
 * Não volta quando:
 *  - uma tarefa agendada tirou a TV do player de propósito (TaskScheduler.handedOff);
 *  - alguém saiu pelo menu do operador (configurações, outra tela inicial, fechar) ou o Android está
 *    instalando uma atualização: pausa de 15 minutos;
 *  - o player está fechando de verdade.
 * Quem traz de volta é a classe Frente (com a licença do Android 15+ para abrir em segundo plano).
 */
final class StayFront {
    private static final String PREFS = "vertice_stay_front";
    static final long PAUSA_MS = 15 * 60 * 1000L;

    private StayFront() {}

    private static SharedPreferences prefs(Context c) {
        return c.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static void set(Context c, boolean on, int sec) {
        int s = Math.max(5, Math.min(600, sec));
        prefs(c).edit().putBoolean("on", on).putInt("sec", s).apply();
        if (!on) cancel(c);
        else if (!Frente.visivel) arm(c);
    }

    static boolean on(Context c) { return prefs(c).getBoolean("on", false); }

    static long intervaloMs(Context c) { return prefs(c).getInt("sec", 30) * 1000L; }

    /** Saída de propósito pelo menu do operador ou instalação de atualização. */
    static void pause(Context c) {
        pause(c, PAUSA_MS);
    }

    static void pause(Context c, long ms) {
        prefs(c).edit().putLong("pauseUntil", System.currentTimeMillis() + ms).apply();
        cancel(c);
    }

    /** Deve trazer de volta agora? */
    static boolean deveVoltar(Context c) {
        SharedPreferences p = prefs(c);
        if (!p.getBoolean("on", false) || TaskScheduler.handedOff) return false;
        long pausa = p.getLong("pauseUntil", 0);
        if (System.currentTimeMillis() < pausa) {
            // Pausado: confere de novo quando a pausa acabar.
            Frente.agendar(c, pausa - System.currentTimeMillis() + 1000, "ficar", 0);
            return false;
        }
        return true;
    }

    /** Chamado quando o player sai da frente. */
    static void arm(Context c) {
        SharedPreferences p = prefs(c);
        if (!p.getBoolean("on", false) || TaskScheduler.handedOff) return;
        long pausa = p.getLong("pauseUntil", 0) - System.currentTimeMillis();
        long delay = Math.max(intervaloMs(c), pausa > 0 ? pausa + 1000 : 0);
        Frente.agendar(c, delay, "ficar", 0);
        Log.i("Vertice", "Fora da frente: volto em " + (delay / 1000) + " s");
    }

    /** O player voltou para a frente (ou o recurso foi desligado): não precisa mais conferir. */
    static void cancel(Context c) {
        Frente.cancelar(c);
    }
}

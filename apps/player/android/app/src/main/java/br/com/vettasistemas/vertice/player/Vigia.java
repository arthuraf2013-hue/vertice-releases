package br.com.vettasistemas.vertice.player;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.os.Build;
import android.util.Log;

/**
 * Vigia do player (Google TV / Android TV): a TV quase nunca "liga" de verdade, ela sai do modo de
 * espera, e aí a Google TV mostra a tela inicial dela. Enquanto o processo do player existe, este
 * receptor percebe a tela acendendo (ou o protetor de tela terminando) e traz o player de volta.
 * Sem serviço em primeiro plano (na 0.3.46 o serviço podia derrubar o app em algumas TVs).
 */
final class Vigia {
    private static boolean registrado = false;

    private Vigia() {}

    static synchronized void iniciar(Context c) {
        if (registrado) return;
        Context app = c.getApplicationContext();
        BroadcastReceiver acordou = new BroadcastReceiver() {
            @Override
            public void onReceive(Context ctx, Intent i) {
                if (TaskScheduler.handedOff || Frente.visivel) return;
                Log.i("VerticeVigia", "TV acordou (" + i.getAction() + "): trazendo o player");
                Frente.agendar(ctx, 1500, "ligar", 1);
            }
        };
        IntentFilter f = new IntentFilter();
        f.addAction(Intent.ACTION_SCREEN_ON);
        f.addAction(Intent.ACTION_USER_PRESENT);
        f.addAction(Intent.ACTION_DREAMING_STOPPED);
        try {
            if (Build.VERSION.SDK_INT >= 33) app.registerReceiver(acordou, f, Context.RECEIVER_NOT_EXPORTED);
            else app.registerReceiver(acordou, f);
            registrado = true;
        } catch (Exception e) {
            Log.w("VerticeVigia", "não registrou o vigia", e);
        }
    }
}

package br.com.vettasistemas.vertice.player;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.util.Log;

/**
 * Vigia do player (Google TV / Android TV): a TV quase nunca "liga" de verdade, ela sai do modo de
 * espera, e aí a Google TV mostra a tela inicial dela (que nenhum app pode substituir sem ADB).
 * Este serviço fica rodando, percebe quando a tela acende (ou o protetor de tela termina) e traz o
 * player de volta para a frente. Também mantém o processo vivo para o "manter na frente".
 * Não precisa de comando nenhum: só da permissão "Sobrepor a outros apps".
 */
public class Vigia extends Service {
    private static final String TAG = "VerticeVigia";
    private static final String CANAL = "vigia";
    private BroadcastReceiver acordou;

    static void iniciar(Context c) {
        try {
            Intent i = new Intent(c, Vigia.class);
            if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(i);
            else c.startService(i);
        } catch (Exception e) {
            Log.w(TAG, "não iniciou o vigia", e);
        }
    }

    @Override
    public void onCreate() {
        super.onCreate();
        Notification.Builder b;
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationManager nm = getSystemService(NotificationManager.class);
            if (nm != null) nm.createNotificationChannel(new NotificationChannel(CANAL, "Player ativo", NotificationManager.IMPORTANCE_MIN));
            b = new Notification.Builder(this, CANAL);
        } else {
            b = new Notification.Builder(this);
        }
        Notification n = b.setSmallIcon(android.R.drawable.ic_media_play)
            .setContentTitle("Vértice Player")
            .setContentText("Volta para a tela quando a TV liga")
            .setOngoing(true)
            .build();
        try {
            if (Build.VERSION.SDK_INT >= 34) startForeground(1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
            else startForeground(1, n);
        } catch (Exception e) {
            Log.w(TAG, "sem serviço em primeiro plano", e);
        }

        acordou = new BroadcastReceiver() {
            @Override
            public void onReceive(Context c, Intent i) {
                if (TaskScheduler.handedOff) return; // uma tarefa agendada tirou a TV do player de propósito
                Log.i(TAG, "TV acordou (" + i.getAction() + "): trazendo o player");
                Frente.agendar(c, 1500, "ligar", 1);
            }
        };
        IntentFilter f = new IntentFilter();
        f.addAction(Intent.ACTION_SCREEN_ON);
        f.addAction(Intent.ACTION_USER_PRESENT);
        f.addAction(Intent.ACTION_DREAMING_STOPPED);
        if (Build.VERSION.SDK_INT >= 33) registerReceiver(acordou, f, Context.RECEIVER_NOT_EXPORTED);
        else registerReceiver(acordou, f);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        try { if (acordou != null) unregisterReceiver(acordou); } catch (Exception ignored) { }
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) { return null; }
}

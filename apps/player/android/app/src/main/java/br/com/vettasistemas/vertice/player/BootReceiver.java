package br.com.vettasistemas.vertice.player;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Abre o player quando o aparelho liga ou quando o app é atualizado. */
public class BootReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        String action = intent != null ? intent.getAction() : null;
        if (action == null) return;
        if (!Intent.ACTION_BOOT_COMPLETED.equals(action)
            && !"android.intent.action.QUICKBOOT_POWERON".equals(action)
            && !Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)) return;
        // Tarefas agendadas: o Android apaga os alarmes ao desligar.
        TaskScheduler.restore(context);
        // Abre agora e confere de novo algumas vezes: certas TV Box mostram a tela inicial delas por cima
        // logo depois de ligar. Como tela inicial padrão o Android já abre o player sozinho.
        Frente.trazer(context, action.endsWith("REPLACED") ? "atualizou" : "ligou");
        Frente.agendar(context, 8000, "ligar", 0);
        // Vigia: traz o player de volta também quando a TV sai do modo de espera (não é "ligar" de verdade).
        Vigia.iniciar(context);
    }
}

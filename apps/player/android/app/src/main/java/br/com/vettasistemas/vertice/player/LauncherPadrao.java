package br.com.vettasistemas.vertice.player;

import android.app.Activity;
import android.app.role.RoleManager;
import android.content.ActivityNotFoundException;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.os.Build;
import android.provider.Settings;
import android.util.Log;

import com.getcapacitor.JSObject;

/**
 * O Vértice como tela inicial (launcher) padrão: o botão "início" do controle e o ligar da TV Box
 * caem direto no player. Do jeito mais firme para o mais simples:
 *  1. dono do dispositivo (ADB, uma vez): fixa sem perguntar;
 *  2. Android 10+: o pedido oficial de "app de início" (RoleManager). Se a TV Box recusar ou não
 *     mostrar nada, cai no passo 3 (antes ficava parado aqui);
 *  3. a escolha de tela inicial do próprio Android com "Sempre". Se já havia uma tela inicial padrão,
 *     o Android não pergunta de novo; para forçar a pergunta, o player liga/desliga uma segunda entrada
 *     de tela inicial (HomeEscolha), o que faz o Android esquecer o padrão antigo.
 *     (O "Abrir com" de antes nunca mostrava "Sempre": por isso a escolha não ficava salva.)
 * Algumas Google TV não deixam trocar a tela inicial por nenhum desses: aí só pelo ADB
 * (dono do dispositivo, ou "cmd package set-home-activity").
 */
final class LauncherPadrao {
    static final int PEDIDO = 7311;
    private LauncherPadrao() {}

    private static Intent homeIntent() {
        return new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME);
    }

    private static String atual(Context c) {
        try {
            PackageManager pm = c.getPackageManager();
            ResolveInfo ri = pm.resolveActivity(homeIntent(), PackageManager.MATCH_DEFAULT_ONLY);
            // Sem padrão escolhido, o Android responde com a própria tela de escolha ("android"/"ResolverActivity").
            if (ri != null && ri.activityInfo != null && !"android".equals(ri.activityInfo.packageName)) return ri.activityInfo.packageName;
        } catch (Exception e) {
            Log.w("Vertice", "Não consegui ler a tela inicial", e);
        }
        return null;
    }

    static boolean ehPadrao(Context c) {
        return c.getPackageName().equals(atual(c));
    }

    static JSObject state(Context c) {
        JSObject r = new JSObject();
        String meu = c.getPackageName();
        String atual = null;
        String nome = null;
        try {
            PackageManager pm = c.getPackageManager();
            ResolveInfo ri = pm.resolveActivity(homeIntent(), PackageManager.MATCH_DEFAULT_ONLY);
            if (ri != null && ri.activityInfo != null && !"android".equals(ri.activityInfo.packageName)) {
                atual = ri.activityInfo.packageName;
                nome = String.valueOf(ri.loadLabel(pm));
            }
        } catch (Exception e) {
            Log.w("Vertice", "Não consegui ler a tela inicial", e);
        }
        r.put("isDefault", meu.equals(atual));
        r.put("current", atual);
        r.put("currentName", nome);
        r.put("canOverlay", Frente.sobrepor(c));
        r.put("deviceOwner", Frente.dono(c));
        // Abre sozinho ao ligar e volta para a frente? (tela inicial padrão também abre ao ligar)
        r.put("canAutoOpen", Frente.podeAbrirSozinho(c));
        r.put("sdk", Build.VERSION.SDK_INT);
        // Demais permissões que o player exige na primeira vez (tela Permissões).
        boolean instalar = true;
        try { if (Build.VERSION.SDK_INT >= 26) instalar = c.getPackageManager().canRequestPackageInstalls(); } catch (Exception ignored) { }
        r.put("canInstall", instalar);
        boolean alarmes = true;
        try {
            if (Build.VERSION.SDK_INT >= 31) {
                android.app.AlarmManager am = (android.app.AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
                alarmes = am == null || am.canScheduleExactAlarms();
            }
        } catch (Exception ignored) { }
        r.put("exactAlarms", alarmes);
        boolean bateria = true;
        try {
            if (Build.VERSION.SDK_INT >= 23) {
                android.os.PowerManager pm = (android.os.PowerManager) c.getSystemService(Context.POWER_SERVICE);
                bateria = pm == null || pm.isIgnoringBatteryOptimizations(c.getPackageName());
            }
        } catch (Exception ignored) { }
        r.put("noBatteryLimit", bateria);
        return r;
    }

    /** Pede para usar o Vértice como tela inicial. Devolve como pediu: "dono", "papel", "escolha", "config" ou null. */
    static String request(Context c) {
        if (Frente.fixarInicial(c) && ehPadrao(c)) return "dono";
        if (ehPadrao(c)) return "ja";
        if (Build.VERSION.SDK_INT >= 29 && c instanceof Activity) {
            try {
                RoleManager rm = c.getSystemService(RoleManager.class);
                if (rm != null && rm.isRoleAvailable(RoleManager.ROLE_HOME) && !rm.isRoleHeld(RoleManager.ROLE_HOME)) {
                    // A resposta chega em MainActivity.onActivityResult: recusado, cai na escolha().
                    ((Activity) c).startActivityForResult(rm.createRequestRoleIntent(RoleManager.ROLE_HOME), PEDIDO);
                    return "papel";
                }
            } catch (Exception e) {
                Log.w("Vertice", "Pedido de app de início recusado", e);
            }
        }
        return escolher(c);
    }

    /** Abre a escolha de tela inicial do Android, com "Sempre". */
    static String escolher(Context c) {
        try {
            // Liga/desliga a segunda entrada: o conjunto de telas iniciais muda e o Android esquece o padrão antigo.
            PackageManager pm = c.getPackageManager();
            ComponentName extra = new ComponentName(c.getPackageName(), c.getPackageName() + ".HomeEscolha");
            int estado = pm.getComponentEnabledSetting(extra);
            int novo = estado == PackageManager.COMPONENT_ENABLED_STATE_ENABLED
                ? PackageManager.COMPONENT_ENABLED_STATE_DISABLED
                : PackageManager.COMPONENT_ENABLED_STATE_ENABLED;
            pm.setComponentEnabledSetting(extra, novo, PackageManager.DONT_KILL_APP);
        } catch (Exception e) {
            Log.w("Vertice", "Não troquei a entrada de tela inicial", e);
        }
        if (abrir(c, homeIntent())) return "escolha";
        if (abrir(c, new Intent(Settings.ACTION_HOME_SETTINGS))) return "config";
        return null;
    }

    private static boolean abrir(Context c, Intent i) {
        try {
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            c.startActivity(i);
            return true;
        } catch (ActivityNotFoundException | SecurityException e) {
            return false;
        }
    }
}

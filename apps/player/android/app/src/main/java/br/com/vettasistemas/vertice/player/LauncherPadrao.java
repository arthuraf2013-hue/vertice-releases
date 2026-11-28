package br.com.vettasistemas.vertice.player;

import android.app.Activity;
import android.app.role.RoleManager;
import android.content.ActivityNotFoundException;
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
 * caem direto no player. Cada versão do Android pede de um jeito:
 *  - Android 10 ou mais novo: o pedido oficial de "app de início" (RoleManager);
 *  - mais antigo, ou TV Box sem esse pedido: a tela "Tela inicial" das configurações;
 *  - sem essa tela: um "Abrir com" de tela inicial; escolha Vértice Player › Sempre.
 */
final class LauncherPadrao {
    private LauncherPadrao() {}

    private static Intent homeIntent() {
        return new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME);
    }

    static JSObject state(Context c) {
        JSObject r = new JSObject();
        String meu = c.getPackageName();
        String atual = null;
        String nome = null;
        try {
            PackageManager pm = c.getPackageManager();
            ResolveInfo ri = pm.resolveActivity(homeIntent(), PackageManager.MATCH_DEFAULT_ONLY);
            // Sem padrão escolhido, o Android responde com a própria tela de escolha ("android"/"ResolverActivity").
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
        r.put("canOverlay", Build.VERSION.SDK_INT < 23 || Settings.canDrawOverlays(c));
        r.put("sdk", Build.VERSION.SDK_INT);
        return r;
    }

    static boolean request(Context c) {
        if (Build.VERSION.SDK_INT >= 29 && c instanceof Activity) {
            try {
                RoleManager rm = c.getSystemService(RoleManager.class);
                if (rm != null && rm.isRoleAvailable(RoleManager.ROLE_HOME) && !rm.isRoleHeld(RoleManager.ROLE_HOME)) {
                    ((Activity) c).startActivityForResult(rm.createRequestRoleIntent(RoleManager.ROLE_HOME), 7311);
                    return true;
                }
            } catch (Exception e) {
                Log.w("Vertice", "Pedido de app de início recusado", e);
            }
        }
        if (abrir(c, new Intent(Settings.ACTION_HOME_SETTINGS))) return true;
        return abrir(c, Intent.createChooser(homeIntent(), "Tela inicial: escolha Vértice Player e \"Sempre\""));
    }

    private static boolean abrir(Context c, Intent i) {
        try {
            if (!(c instanceof Activity)) i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            c.startActivity(i);
            return true;
        } catch (ActivityNotFoundException | SecurityException e) {
            return false;
        }
    }
}

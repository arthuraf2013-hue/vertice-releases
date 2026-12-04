package br.com.vettasistemas.vertice.player;

import android.app.admin.DeviceAdminReceiver;

/**
 * Administrador do aparelho. Quando o player é "dono do dispositivo" (feito uma vez, pelo cabo/ADB:
 *   adb shell dpm set-device-owner br.com.vettasistemas.vertice.player/.AdminReceiver
 * ), o Android instala as atualizações do APK sem pedir confirmação na tela, em qualquer versão.
 */
public class AdminReceiver extends DeviceAdminReceiver {
}

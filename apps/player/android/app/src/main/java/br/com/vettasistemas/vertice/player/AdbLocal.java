package br.com.vettasistemas.vertice.player;

import android.content.Context;
import android.provider.Settings;
import android.util.Base64;
import android.util.Log;

import java.io.ByteArrayOutputStream;
import java.io.DataInputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.math.BigInteger;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.security.KeyFactory;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.PrivateKey;
import java.security.interfaces.RSAPublicKey;
import java.security.spec.PKCS8EncodedKeySpec;
import java.security.spec.X509EncodedKeySpec;
import java.util.ArrayList;
import java.util.List;

import javax.crypto.Cipher;

/**
 * Um "ADB" dentro do próprio player: conecta no depurador da própria TV (127.0.0.1:5555) e roda, como
 * o usuário shell, os comandos que um app comum não pode (fixar a tela inicial, liberar sobrepor,
 * alarmes, instalar e bateria). Na primeira vez a TV pergunta "Permitir depuração?": com "Sempre
 * permitir", não pergunta de novo. Precisa da depuração (USB/rede) ligada nas Opções do desenvolvedor.
 *
 * É o protocolo do ADB clássico (o mesmo do "adb connect"), sem bibliotecas: CNXN, AUTH com a chave
 * RSA do player (guardada nos arquivos do app), OPEN "shell:", WRTE/OKAY/CLSE.
 */
final class AdbLocal {
    private static final String TAG = "VerticeAdb";
    private static final int CNXN = 0x4e584e43, AUTH = 0x48545541, OPEN = 0x4e45504f, OKAY = 0x59414b4f, CLSE = 0x45534c43, WRTE = 0x45545257;
    private static final int VERSION = 0x01000000, MAXDATA = 4096;
    private static final int TOKEN = 1, SIGNATURE = 2, RSAPUBLICKEY = 3;
    private static final byte[] SHA1_PREFIX = {
        0x30, 0x21, 0x30, 0x09, 0x06, 0x05, 0x2b, 0x0e, 0x03, 0x02, 0x1a, 0x05, 0x00, 0x04, 0x14,
    };

    static final class Falha extends Exception {
        final String code;
        Falha(String code, String msg) { super(msg); this.code = code; }
    }

    private final Context ctx;
    private Socket sock;
    private DataInputStream in;
    private OutputStream out;
    private int nextId = 1;

    AdbLocal(Context c) { ctx = c.getApplicationContext(); }

    /** A depuração está ligada nas Opções do desenvolvedor? */
    static boolean depuracaoLigada(Context c) {
        try {
            return Settings.Global.getInt(c.getContentResolver(), Settings.Global.ADB_ENABLED, 0) == 1;
        } catch (Exception e) {
            return false;
        }
    }

    /** Conecta e espera a pessoa aceitar "Permitir depuração?" na TV (até {esperaMs}). */
    void conectar(long esperaMs) throws Falha {
        int[] portas = { 5555 };
        IOException ultimo = null;
        for (int porta : portas) {
            try {
                sock = new Socket();
                sock.connect(new InetSocketAddress("127.0.0.1", porta), 2500);
                break;
            } catch (IOException e) {
                ultimo = e;
                sock = null;
            }
        }
        if (sock == null) {
            throw new Falha("sem-rede", "A depuração pela rede da TV está desligada (" + (ultimo != null ? ultimo.getMessage() : "") + ")");
        }
        try {
            in = new DataInputStream(sock.getInputStream());
            out = sock.getOutputStream();
            sock.setSoTimeout((int) Math.max(5000, esperaMs));
            enviar(CNXN, VERSION, MAXDATA, "host::vertice\0".getBytes(StandardCharsets.UTF_8));
            KeyPair chave = chave();
            boolean mandouAssinatura = false;
            boolean mandouChave = false;
            while (true) {
                Msg m = ler();
                if (m.cmd == CNXN) return;
                if (m.cmd != AUTH || m.arg0 != TOKEN) throw new Falha("protocolo", "Resposta inesperada do depurador");
                if (!mandouAssinatura) {
                    enviar(AUTH, SIGNATURE, 0, assinar(chave.getPrivate(), m.data));
                    mandouAssinatura = true;
                } else if (!mandouChave) {
                    // A TV não conhece a chave: manda a pública e ela mostra "Permitir depuração?".
                    enviar(AUTH, RSAPUBLICKEY, 0, chavePublicaAdb((RSAPublicKey) chave.getPublic()));
                    mandouChave = true;
                } else {
                    throw new Falha("recusado", "A TV recusou a depuração");
                }
            }
        } catch (SocketTimeoutException e) {
            fechar();
            throw new Falha("sem-resposta", "Ninguém aceitou o \"Permitir depuração\" na TV a tempo");
        } catch (Falha f) {
            fechar();
            throw f;
        } catch (Exception e) {
            fechar();
            throw new Falha("erro", "Depurador: " + e.getMessage());
        }
    }

    /** Roda um comando no shell da TV e devolve a saída. */
    String shell(String comando) throws Falha {
        int local = nextId++;
        try {
            sock.setSoTimeout(20000);
            enviar(OPEN, local, 0, ("shell:" + comando + "\0").getBytes(StandardCharsets.UTF_8));
            ByteArrayOutputStream saida = new ByteArrayOutputStream();
            int remoto = 0;
            while (true) {
                Msg m = ler();
                if (m.arg1 != local) continue;
                if (m.cmd == OKAY) continue;
                if (m.cmd == WRTE) {
                    saida.write(m.data);
                    enviar(OKAY, local, m.arg0, new byte[0]);
                    continue;
                }
                if (m.cmd == CLSE) {
                    enviar(CLSE, local, m.arg0, new byte[0]);
                    break;
                }
            }
            return saida.toString("UTF-8").trim();
        } catch (Exception e) {
            throw new Falha("erro", "Comando falhou: " + e.getMessage());
        }
    }

    void fechar() {
        try { if (sock != null) sock.close(); } catch (IOException ignored) { }
        sock = null;
    }

    /* ---------------- Protocolo ---------------- */

    private static final class Msg {
        int cmd, arg0, arg1;
        byte[] data;
    }

    private void enviar(int cmd, int a0, int a1, byte[] data) throws IOException {
        int soma = 0;
        for (byte b : data) soma += b & 0xff;
        ByteBuffer h = ByteBuffer.allocate(24).order(ByteOrder.LITTLE_ENDIAN);
        h.putInt(cmd).putInt(a0).putInt(a1).putInt(data.length).putInt(soma).putInt(~cmd);
        out.write(h.array());
        out.write(data);
        out.flush();
    }

    private Msg ler() throws IOException {
        byte[] head = new byte[24];
        in.readFully(head);
        ByteBuffer h = ByteBuffer.wrap(head).order(ByteOrder.LITTLE_ENDIAN);
        Msg m = new Msg();
        m.cmd = h.getInt();
        m.arg0 = h.getInt();
        m.arg1 = h.getInt();
        int len = h.getInt();
        if (len < 0 || len > 1024 * 1024) throw new IOException("mensagem grande demais");
        m.data = new byte[len];
        in.readFully(m.data);
        return m;
    }

    /* ---------------- Chave RSA do player ---------------- */

    private KeyPair chave() throws Exception {
        File dir = new File(ctx.getFilesDir(), "adb");
        File priv = new File(dir, "chave.pk8");
        File pub = new File(dir, "chave.pub");
        KeyFactory kf = KeyFactory.getInstance("RSA");
        if (priv.exists() && pub.exists()) {
            try {
                return new KeyPair(
                    kf.generatePublic(new X509EncodedKeySpec(lerArquivo(pub))),
                    kf.generatePrivate(new PKCS8EncodedKeySpec(lerArquivo(priv))));
            } catch (Exception e) {
                Log.w(TAG, "chave guardada inválida: gerando outra", e);
            }
        }
        KeyPairGenerator g = KeyPairGenerator.getInstance("RSA");
        g.initialize(2048);
        KeyPair kp = g.generateKeyPair();
        dir.mkdirs();
        gravar(priv, kp.getPrivate().getEncoded());
        gravar(pub, kp.getPublic().getEncoded());
        return kp;
    }

    private static byte[] lerArquivo(File f) throws IOException {
        try (InputStream is = new java.io.FileInputStream(f)) {
            ByteArrayOutputStream o = new ByteArrayOutputStream();
            byte[] buf = new byte[4096];
            int n;
            while ((n = is.read(buf)) > 0) o.write(buf, 0, n);
            return o.toByteArray();
        }
    }

    private static void gravar(File f, byte[] b) throws IOException {
        try (OutputStream os = new java.io.FileOutputStream(f)) { os.write(b); }
    }

    /** O token do adbd já é tratado como um SHA-1: assinatura PKCS#1 v1.5 com o prefixo do SHA-1. */
    private static byte[] assinar(PrivateKey k, byte[] token) throws Exception {
        Cipher c = Cipher.getInstance("RSA/ECB/PKCS1Padding");
        c.init(Cipher.ENCRYPT_MODE, k);
        byte[] d = new byte[SHA1_PREFIX.length + token.length];
        System.arraycopy(SHA1_PREFIX, 0, d, 0, SHA1_PREFIX.length);
        System.arraycopy(token, 0, d, SHA1_PREFIX.length, token.length);
        return c.doFinal(d);
    }

    /** Chave pública no formato do ADB (struct do mincrypt em base64 + " nome\0"). */
    private static byte[] chavePublicaAdb(RSAPublicKey k) {
        int palavras = 2048 / 32;
        BigInteger n = k.getModulus();
        BigInteger r32 = BigInteger.ONE.shiftLeft(32);
        BigInteger n0inv = n.mod(r32).modInverse(r32).negate().mod(r32);
        BigInteger rr = BigInteger.ONE.shiftLeft(4096).mod(n);
        ByteBuffer b = ByteBuffer.allocate(4 + 4 + 256 + 256 + 4).order(ByteOrder.LITTLE_ENDIAN);
        b.putInt(palavras);
        b.putInt(n0inv.intValue());
        b.put(littleEndian(n, 256));
        b.put(littleEndian(rr, 256));
        b.putInt(k.getPublicExponent().intValue());
        String s = Base64.encodeToString(b.array(), Base64.NO_WRAP) + " vertice@player\0";
        return s.getBytes(StandardCharsets.UTF_8);
    }

    private static byte[] littleEndian(BigInteger v, int tam) {
        byte[] be = v.toByteArray();
        byte[] le = new byte[tam];
        for (int i = 0; i < tam && i < be.length; i++) le[i] = be[be.length - 1 - i];
        return le;
    }

    /* ---------------- O que o botão faz ---------------- */

    /** Comandos que deixam o player como tela inicial e com todas as permissões. */
    static List<String> comandos(Context c) {
        String p = c.getPackageName();
        List<String> l = new ArrayList<>();
        l.add("cmd role add-role-holder --user 0 android.app.role.HOME " + p);
        l.add("cmd package set-home-activity --user 0 " + p + "/.HomeLauncher || cmd package set-home-activity " + p + "/.HomeLauncher");
        l.add("appops set " + p + " SYSTEM_ALERT_WINDOW allow");
        l.add("appops set " + p + " REQUEST_INSTALL_PACKAGES allow");
        l.add("appops set " + p + " SCHEDULE_EXACT_ALARM allow");
        l.add("dumpsys deviceidle whitelist +" + p);
        return l;
    }
}

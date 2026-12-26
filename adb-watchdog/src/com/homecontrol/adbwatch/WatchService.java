// WatchService: keeps adbd listening on TCP 5555 on the tablet side.
//
// Background: the wall tablet (LineageOS Android 6) drops wireless adb now and
// then -- after a reboot the service.adb.tcp.port prop is gone, or adbd itself
// dies. Once that happens the PC side cannot recover it remotely (nothing is
// listening), so it has to be fixed on the tablet itself. This service runs as
// root and checks every 60s: prop value / adbd service state / :5555 LISTEN --
// if any is missing it setprops and stop/start adbd, bringing adb back on its
// own. Standalone program: it does not touch the HomeControl panel app.
package com.homecontrol.adbwatch;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.Service;
import android.content.Intent;
import android.os.Build;
import android.os.IBinder;
import android.util.Log;

public class WatchService extends Service {
    private static final String TAG = "HcAdbWatch";
    private static final int NOTIF_ID = 4102;
    private static final String CHANNEL = "adbwatch";
    private static final long INTERVAL_MS = 60000L;

    /** Status MainActivity displays */
    public static volatile String lastResult = "not started";
    public static volatile long lastCheckAt = 0;
    public static volatile boolean running = false;

    private Thread loop;
    private volatile boolean stopped = false;

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        Notification n;
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel ch = new NotificationChannel(CHANNEL, "ADB watchdog",
                    NotificationManager.IMPORTANCE_MIN);
            ch.setShowBadge(false);
            nm.createNotificationChannel(ch);
            n = new Notification.Builder(this, CHANNEL)
                    .setContentTitle("ADB watchdog running")
                    .setContentText("restarts adbd on TCP 5555 when it drops")
                    .setSmallIcon(android.R.drawable.ic_menu_info_details)
                    .build();
        } else {
            n = new Notification.Builder(this)
                    .setContentTitle("ADB watchdog running")
                    .setContentText("restarts adbd on TCP 5555 when it drops")
                    .setSmallIcon(android.R.drawable.ic_menu_info_details)
                    .build();
        }
        n.flags |= Notification.FLAG_NO_CLEAR;
        try {
            startForeground(NOTIF_ID, n);
            Log.i(TAG, "watchdog foreground started");
        } catch (Throwable t) {
            Log.w(TAG, "foreground failed: " + t);
        }
        if (loop == null) {
            stopped = false;
            running = true;
            loop = new Thread(new Runnable() {
                @Override
                public void run() {
                    // first check 5s after start: catches adbd already dead after boot
                    sleep(5000);
                    while (!stopped) {
                        checkOnce();
                        sleep(INTERVAL_MS);
                    }
                    running = false;
                }
            }, "adbd-watchdog");
            loop.setDaemon(true);
            loop.start();
        }
        return START_STICKY;
    }

    private void sleep(long ms) {
        try {
            Thread.sleep(ms);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }

    /** One-liner check+repair via root: prop / adbd state / :5555 LISTEN all must hold */
    static final String CMD =
            "P=$(getprop service.adb.tcp.port); S=$(getprop init.svc.adbd); "
            + "if command -v netstat >/dev/null 2>&1; then "
            + "L=$(netstat -an 2>/dev/null | grep ':5555' | grep -c LISTEN); else L=1; fi; "
            + "if [ \"$P\" != 5555 ] || [ \"$S\" != running ] || [ \"$L\" = 0 ]; then "
            + "setprop service.adb.tcp.port 5555; stop adbd; start adbd; "
            + "log -p w -t hc-adbd \"watchdog restart prop=$P svc=$S listen=$L\"; echo RESTARTED; "
            + "else echo OK; fi";

    private void checkOnce() {
        /* 半死 adbd 自检：TCP 能连上但不回握手包 = 挂死；LISTEN 检查看不出来，
           这里自己连 127.0.0.1:5555 发一个 CNXN 头，1.5s 内一个字节都读不到就判死 */
        if (!adbdHandshakeOk()) {
            Log.w(TAG, "adbd handshake dead -> restart");
            lastResult = "restarted adbd (handshake dead)";
            try {
                Process p = Runtime.getRuntime().exec(new String[] { suBin(), "-c",
                        "setprop service.adb.tcp.port 5555; stop adbd; start adbd; log -p w -t hc-adbd \"watchdog handshake restart\"" });
                p.waitFor();
            } catch (Throwable t) { lastResult = "su failed: " + t; }
            return;
        }
        String su = suBin();
        try {
            Process p = Runtime.getRuntime().exec(new String[] { su, "-c", CMD });
            java.io.BufferedReader br = new java.io.BufferedReader(
                    new java.io.InputStreamReader(p.getInputStream()));
            String line = br.readLine();
            int exit = p.waitFor();
            lastCheckAt = System.currentTimeMillis();
            if (line != null && line.contains("RESTARTED")) {
                lastResult = "restarted adbd (was down)";
                Log.w(TAG, "adbd was down -> restarted");
            } else if (line != null && line.contains("OK")) {
                lastResult = "ok";
            } else {
                lastResult = "no output (exit=" + exit + ", out=" + line + ")";
                Log.w(TAG, "check failed exit=" + exit + " out=" + line);
            }
        } catch (Throwable t) {
            lastResult = "su failed: " + t.getMessage();
            Log.w(TAG, "su exec failed: " + t);
        }
    }

    /** su absolute-path fallback: the app process PATH may not include the su dir */
    private String suBin() {
        String c[] = { "/system/xbin/su", "/system/bin/su", "/sbin/su", "/system/sbin/su" };
        for (String p : c) {
            if (new java.io.File(p).canExecute()) return p;
        }
        return "su";
    }

    /** adbd 握手探活：连本地 5555 发 CNXN 头，1.5s 内读到任何字节/EOF 都算活 */
    private boolean adbdHandshakeOk() {
        java.net.Socket s = null;
        try {
            s = new java.net.Socket();
            s.connect(new java.net.InetSocketAddress("127.0.0.1", 5555), 1500);
            s.setSoTimeout(1500);
            byte[] cnxn = new byte[] { 'C', 'N', 'X', 'N', 0, 0, 0, 1, 0, 0x10, 0, 0,
                    0, 0, 0, 0, (byte) 0xfe, (byte) 0xca, (byte) 0x0d, (byte) 0xf0 };
            s.getOutputStream().write(cnxn);
            s.getOutputStream().flush();
            s.getInputStream().read();
            return true;
        } catch (Throwable t) {
            return false;
        } finally {
            if (s != null) try { s.close(); } catch (Throwable t) { }
        }
    }

    @Override
    public void onDestroy() {
        stopped = true;
        running = false;
        lastResult = "stopped";
        Log.i(TAG, "watchdog stopped");
        super.onDestroy();
    }
}
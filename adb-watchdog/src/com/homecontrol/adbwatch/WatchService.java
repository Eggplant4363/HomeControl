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
            + "else echo OK; fi; E=$(netstat -an 2>/dev/null | grep ':5555' | grep -c ESTABLISHED); echo EST=$E";

    private void checkOnce() {
        /* 先跑 prop/svc/LISTEN/EST 检查：EST>=2 说明投屏隧道活跃、adbd 忙，
           此时握手探活会超时误判成死，必须跳过；探活放在解析完 EST 之后 */
        String su = suBin();
        try {
            Process p = Runtime.getRuntime().exec(new String[] { su, "-c", CMD });
            java.io.BufferedReader br = new java.io.BufferedReader(
                    new java.io.InputStreamReader(p.getInputStream()));
            String line = br.readLine();
            int exit = p.waitFor();
            lastCheckAt = System.currentTimeMillis();
            String all = line;
            String l2;
            while ((l2 = br.readLine()) != null) {
                if (l2.startsWith("EST=")) {
                    try { lastEst = Integer.parseInt(l2.substring(4).trim()); } catch (Throwable t) { }
                }
                all += "\n" + l2;
            }
            line = all;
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
            return;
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

    /** 5555 上已建立的连接数：投屏隧道活跃时 adbd 忙、探活会超时误判，跳过 */
    private volatile int lastEst = 0;
    private int estCount() { return lastEst; }

    /** adbd 握手探活：连本地 5555 发 CNXN 头，2.5s 内读到任何字节/EOF/对端关闭都算活 */
    private boolean adbdHandshakeOk() {
        java.net.Socket s = null;
        try {
            s = new java.net.Socket();
            s.connect(new java.net.InetSocketAddress("127.0.0.1", 5555), 1500);
            s.setSoTimeout(2500);
            byte[] cnxn = new byte[] { 'C', 'N', 'X', 'N', 0, 0, 0, 1, 0, 0x10, 0, 0,
                    0, 0, 0, 0, (byte) 0xfe, (byte) 0xca, (byte) 0x0d, (byte) 0xf0 };
            s.getOutputStream().write(cnxn);
            try { s.getOutputStream().flush(); } catch (Throwable t) { return true; }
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
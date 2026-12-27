package com.homecontrol.panel;

import android.app.Activity;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.graphics.Rect;
import android.media.AudioManager;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.ConsoleMessage;
import android.webkit.JavascriptInterface;
import android.webkit.SslErrorHandler;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.TextView;

import java.io.BufferedReader;
import java.io.File;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.SecureRandom;
import java.security.cert.X509Certificate;
import java.util.Collections;
import javax.net.ssl.HostnameVerifier;
import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLSession;
import javax.net.ssl.TrustManager;
import javax.net.ssl.X509TrustManager;
import java.io.FileReader;

/**
 * Kiosk shell: a single fullscreen WebView that keeps the screen awake,
 * reloads itself when the page fails, and loads the panel either from the
 * bundled assets or from a dev server URL written to /sdcard/HomeControl/url.txt.
 */
public class MainActivity extends Activity {

    private static final String TAG = "HomePanel";
    private static final String PREFS = "panel";
    private static final String KEY_URL = "url";
    private static final String DEV_URL_FILE = "/sdcard/HomeControl/url.txt";
    private static final String ASSET_PAGE = "file:///android_asset/panel/index.html";
    /** 面板自己的配置目录：文件读写只允许落在这里（桥暴露给网页，不能当任意文件读写口） */
    private static final String CONFIG_DIR = "/sdcard/HomeControl/";
    /** 开发/联调开关：没有这个文件就是正式包——不开 CDP 调试口、不读 url.txt、不起假 HA */
    private static final String DEBUG_FLAG = "/sdcard/HomeControl/debug.flag";
    /** 界面自动同步：/sdcard 面板目录是热推/发布快照，设备自升级 APK 后界面还是旧文件（平板2 用户报告：装了 0.7.21 看不到电池保养）。
     *  标记文件 panelver 放在面板目录外面（热推整目录替换也不会把它删掉），记录「这份 /sdcard 界面来自哪个 versionCode 的包」。 */
    private static final String PANEL_VER_MARKER = "/sdcard/HomeControl/panelver";
    private int apkCode = 0;
    /** 看门狗：收到过心跳后 45s 无心跳算卡死；从未收到过心跳时用更宽的门槛（首帧实测可 35s） */
    private static final long BEAT_STALL_MS = 45000L;
    private static final long FIRST_BEAT_MS = 180000L;
    /** 加载失败自动重试的次数上限，超过就停在错误页等人处理，别整夜重试耗屏耗电 */
    private static final int MAX_RETRY = 10;
    /** 离家熄屏的兜底等待（面板没传值时用这个）：没人碰屏幕这么久就自己熄灭 */
    private static final int AWAY_OFF_MS = 4000;

    private WebView web;
    private FrameLayout root;
    private TextView banner;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private volatile long lastBeat = 0L;
    private volatile long loadedAt = 0L;
    private volatile boolean everBeat = false;
    private int retryCount = 0;
    /** 假 HA 服务器只在 debug 源码目录里（app/src_debug/），正式包里这个类根本不存在，所以用反射 */
    private Object mockHa;
    private TlsPolicy tls;
    /** 离家熄屏/在家亮屏：当前策略（true=该亮着），以及熄屏前原来的屏幕超时 */
    private volatile boolean screenHome = true;
    private android.os.PowerManager.WakeLock wakeLock;
    /** 网络保活锁：应用存活期间常持。没有它，「电池 + 熄屏」会让系统睡过去把 WiFi
        一起睡掉（MI PAD 2 实测：电池护栏窗口熄屏后 WiFi 断了一个多小时，亮屏才恢复）。
        拿着它 CPU 不睡、WiFi 链路保持在线，MQTT / person 探测在熄屏时也是活的。
        屏幕照旧正常熄灭（这是 PARTIAL 锁，不霸着屏幕）。 */
    private android.os.PowerManager.WakeLock netLock;
    /** WiFi radio 保活锁：PARTIAL_WAKE_LOCK 只保 CPU 不睡，管不到 WiFi radio 的 power save。
        屏幕熄灭后 radio 进省电模式，TCP 长连接（MQTT/HA/ADB）会断（2026-12-23 实测：离家熄屏
        后平板 ping 通但 MQTT/ADB 全断）。这把锁让 radio 保持全速，链路不断。
        和 netLock 同生命周期：onCreate 拿、onDestroy 放。 */
    private android.net.wifi.WifiManager.WifiLock wifiLock;
    private volatile boolean blackout = false;
    /** 最近一次面板设定的背光百分比（1..100）；-1 = 没设过，按系统亮度换算 */
    private volatile int lastBriPct = -1;
    /** 面板自己想要的亮度（JS setBrightness 设的），回家亮屏时按它恢复，而不是 -1 */
    private volatile int wantBriPct = -1;
    /** 光线传感器：缓存最近一次照度（lux，-1 = 无传感器/还没读数），面板「光线传感器自动亮度」用 */
    private android.hardware.SensorManager lightSensorMgr;
    private android.hardware.SensorEventListener lightListener;
    private volatile float lastLux = -1f;
    /** MQTT 节点（HA 控制本机音乐）：配置在 /sdcard/HomeControl/mqtt.json，页面就绪后自动起 */
    private volatile MqttClient mqtt = null;

    /**
     * 全黑兜底：有的 MIUI 不认我们写的屏幕超时（它有自己的省电策略），这时把页面压成纯黑
     * 并把背光压到最低 —— 视觉上等同于熄屏。回家时还原。
     */
    private void setBlackout(final boolean on) {
        blackout = on;
        try {
            if (web != null) {
                web.evaluateJavascript(
                        "void (window.__hcBlackout && window.__hcBlackout(" + on + "))", null);
            }
        } catch (Throwable t) {
            Log.w(TAG, "blackout js failed: " + t);
        }
        /* 回家亮屏要回到「面板自己想要的亮度」，不能一律恢复 -1（系统亮度）：
           以前写 -1，HA 拖过亮度或面板设过唤醒亮度后，下一次离家/回家策略跑完就被系统亮度顶掉。 */
        setScreenBrightness(on ? 0.02f : (wantBriPct > 0 ? wantBriPct / 100f : -1f));
        Log.i(TAG, "blackout: " + (on ? "on" : "off"));
    }

    /** 只作用本窗口的屏幕亮度（不影响系统）；-1 = 恢复自动 */
    private void setScreenBrightness(float v) {
        try {
            WindowManager.LayoutParams lp = getWindow().getAttributes();
            lp.screenBrightness = v < 0 ? -1f : (v < 0.02f ? 0.02f : (v > 1f ? 1f : v));
            getWindow().setAttributes(lp);
            lastBriPct = lp.screenBrightness < 0 ? -1 : Math.round(lp.screenBrightness * 100);
        } catch (Throwable t) {
            Log.w(TAG, "setScreenBrightness failed: " + t);
        }
    }

    /**
     * 当前屏幕亮度（百分比 1..100）。
     * 面板自己调过就是那个值（熄屏兜底时会到 2%）；没调过（screenBrightness = -1）就按系统亮度换算，
     * 这样 HA 里的「中控屏亮度」传感器在没人动过亮度时也有真实读数，而不是 unknown。
     */
    private int currentBrightnessPct() {
        try {
            WindowManager.LayoutParams lp = getWindow().getAttributes();
            if (lp.screenBrightness >= 0) return Math.max(1, Math.min(100, Math.round(lp.screenBrightness * 100)));
        } catch (Throwable t) {
            Log.w(TAG, "read brightness failed: " + t.getMessage());
        }
        if (lastBriPct > 0) return lastBriPct;
        try {
            int sys = android.provider.Settings.System.getInt(getContentResolver(),
                    android.provider.Settings.System.SCREEN_BRIGHTNESS, 128);
            return Math.max(1, Math.min(100, Math.round(sys * 100f / 255f)));
        } catch (Throwable t) {
            return 100;
        }
    }

    /** 读 /sdcard 配置文件原文（不存在返回 null）；mqtt.json 等小文件用 */
    private String readConfigText(String path) {
        try {
            java.io.File f = new java.io.File(path);
            if (!f.exists()) return null;
            java.io.FileInputStream in = new java.io.FileInputStream(f);
            try {
                byte[] buf = new byte[(int) f.length()];
                int got = 0;
                while (got < buf.length) {
                    int r = in.read(buf, got, buf.length - got);
                    if (r < 0) break;
                    got += r;
                }
                return new String(buf, 0, got, "UTF-8");
            } finally {
                in.close();
            }
        } catch (Throwable t) {
            return null;
        }
    }

    /** 页面就绪后按 mqtt.json 自动起 MQTT；弹层「保存并连接」走 restartMqtt */
    private void startMqttIfNeeded() {
        String raw = readConfigText(CONFIG_DIR + "mqtt.json");
        if (raw == null || raw.length() == 0) return;
        restartMqtt(raw);
    }

    private void restartMqtt(String cfgJson) {
        try {
            if (mqtt != null) {
                mqtt.stop();
                mqtt = null;
            }
            org.json.JSONObject o = new org.json.JSONObject(cfgJson);
            if (!o.optBoolean("enabled", false)) return;
            String host = o.optString("host", "");
            if (host.length() == 0) return;
            String slug = o.optString("name", "");
            if (slug.length() == 0) slug = "panel";
            MqttClient c = new MqttClient(host, o.optInt("port", 1883), o.optBoolean("tls", false),
                    o.optString("user", ""), o.optString("pass", ""), slug,
                    new MqttClient.Listener() {
                        @Override public void onCommand(String topic, String payload) {
                            final String js = "void (window.__hcMqttCmd && window.__hcMqttCmd("
                                    + org.json.JSONObject.quote(topic) + ", " + org.json.JSONObject.quote(payload) + "))";
                            ui.post(new Runnable() {
                                @Override public void run() {
                                    try {
                                        if (web != null) web.evaluateJavascript(js, null);
                                    } catch (Throwable t) {
                                        Log.w(TAG, "mqtt cmd js failed: " + t);
                                    }
                                }
                            });
                        }
                        @Override public void onStatus(String statusJson) {
                            final String js = "void (window.__hcMqttStatus && window.__hcMqttStatus("
                                    + org.json.JSONObject.quote(statusJson) + "))";
                            ui.post(new Runnable() {
                                @Override public void run() {
                                    try {
                                        if (web != null) web.evaluateJavascript(js, null);
                                    } catch (Throwable t) {
                                        Log.w(TAG, "mqtt status js failed: " + t);
                                    }
                                }
                            });
                        }
                    });
            mqtt = c;
            c.start();
            Log.i(TAG, "mqtt starting -> " + host + ":" + o.optInt("port", 1883));
        } catch (Throwable t) {
            Log.w(TAG, "mqtt restart failed: " + t);
        }
    }

    private int savedScreenOffMs = -1;
    /** 设备原来的「充电时保持唤醒」值（墙机常插着电，不清掉它永远不会熄屏） */
    private int savedStayOn = -1;
    private static final String KEY_STAY_ON = "stay_on_while_plugged_in";
    /** 原生请求共用的两条线程：以前每个请求都 new Thread（自注册 5 个 POST + 兜底轮询 + 封面，
     * 全是新线程 + 一次完整 TCP/TLS 握手，老机器上 0.3~1.5s）。长请求最多占一条，剩下的排队。 */
    private final java.util.concurrent.ExecutorService netPool =
            java.util.concurrent.Executors.newFixedThreadPool(2);

    /** 版本号：Bridge 里那两个是内部类方法，onCreate 用不了，这里各留一个 Activity 级的小工具 */
    private String pkgVersion() {
        try {
            return getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
        } catch (Throwable t) { return "?"; }
    }

    private long pkgVersionCode() {
        try {
            return getPackageManager().getPackageInfo(getPackageName(), 0).versionCode;
        } catch (Throwable t) { return 0L; }
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        PanelLog.init(this);
        PanelLog.write("boot", "start model=" + Build.MODEL + " device=" + Build.DEVICE
                + " sdk=" + Build.VERSION.SDK_INT + " ver=" + pkgVersion() + "/" + pkgVersionCode()
                + " heap=" + (Runtime.getRuntime().maxMemory() / 1024L) + "K");
        /* 光线传感器：面板「光线传感器自动亮度」读照度用；注册一次全应用生命周期，传感器本身低功耗 */
        try {
            lightSensorMgr = (android.hardware.SensorManager) getSystemService(SENSOR_SERVICE);
            if (lightSensorMgr != null) {
                android.hardware.Sensor ls = lightSensorMgr.getDefaultSensor(android.hardware.Sensor.TYPE_LIGHT);
                if (ls != null) {
                    lightListener = new android.hardware.SensorEventListener() {
                        @Override public void onSensorChanged(android.hardware.SensorEvent e) { lastLux = e.values[0]; }
                        @Override public void onAccuracyChanged(android.hardware.Sensor s, int accuracy) { }
                    };
                    lightSensorMgr.registerListener(lightListener, ls, android.hardware.SensorManager.SENSOR_DELAY_NORMAL);
                    Log.i(TAG, "light sensor registered");
                }
            }
        } catch (Throwable t) {
            Log.w(TAG, "light sensor failed: " + t);
        }
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        // wall panel: come up over the keyguard and wake the screen ourselves
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED
                | WindowManager.LayoutParams.FLAG_DISMISS_KEYGUARD
                | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON);
        /* 网络保活：见 netLock 字段注释。应用活着就一直拿着——屏幕照灭，链路不断 */
        try {
            android.os.PowerManager npm = (android.os.PowerManager) getSystemService(POWER_SERVICE);
            netLock = npm.newWakeLock(android.os.PowerManager.PARTIAL_WAKE_LOCK, "HomeControl::netKeepAwake");
            netLock.acquire();
            Log.i(TAG, "net keep-awake lock acquired");
        } catch (Throwable t) {
            Log.w(TAG, "net wake lock failed: " + t);
        }
        /* WiFi radio 保活：见 wifiLock 字段注释。PARTIAL 锁保不住 radio 的 power save，
           这把锁补上——屏幕灭了 MQTT/HA/ADB 的 TCP 长连接才不断 */
        try {
            android.net.wifi.WifiManager wm = (android.net.wifi.WifiManager)
                    getApplicationContext().getSystemService(WIFI_SERVICE);
            if (wm != null) {
                /* WIFI_MODE_FULL_HIGH_PERF = 3（API 21+）：全速 + 高优先级。
                   老 ROM 不认这个值会抛异常，回退到 FULL = 1 */
                int mode;
                try {
                    mode = (Integer) android.net.wifi.WifiManager.class
                            .getField("WIFI_MODE_FULL_HIGH_PERF").get(null);
                } catch (Throwable t) {
                    mode = 1; /* WIFI_MODE_FULL */
                }
                wifiLock = wm.createWifiLock(mode, "HomeControl::netKeepAwake");
                wifiLock.setReferenceCounted(false);
                wifiLock.acquire();
                Log.i(TAG, "wifi radio lock acquired (mode=" + mode + ")");
            }
        } catch (Throwable t) {
            Log.w(TAG, "wifi radio lock failed: " + t);
        }

        root = new FrameLayout(this);
        root.setBackgroundColor(Color.rgb(9, 12, 18));

        web = new WebView(this);
        root.addView(web, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        banner = new TextView(this);
        banner.setTextColor(Color.WHITE);
        banner.setTextSize(18f);
        banner.setGravity(Gravity.CENTER);
        banner.setBackgroundColor(Color.parseColor("#D9000000"));
        banner.setPadding(24, 18, 24, 18);
        banner.setVisibility(View.GONE);
        FrameLayout.LayoutParams blp = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        blp.gravity = Gravity.BOTTOM;
        root.addView(banner, blp);

        setContentView(root);
        initWebView();
        applyGestureExclusion();
        maybeStartMockHa();
        loadPanel();
        startWatchdog();
        startKeepAlive();
    }

    /** 保活：前台服务通知让进程不被后台回收（平板2 被系统杀的问题）。失败只记日志，不影响面板。 */
    private void startKeepAlive() {
        try {
            Intent i = new Intent(this, KeepAliveService.class);
            if (android.os.Build.VERSION.SDK_INT >= 26) startForegroundService(i);
            else startService(i);
        } catch (Throwable t) {
            Log.w(TAG, "keep-alive start failed: " + t.getMessage());
        }
    }

    /** 开发/联调开关：debug.flag 存在才放开调试能力（CDP、url.txt、假 HA） */
    private static long debugCheckedAt = 0L;
    private static boolean debugCached = false;

    /** debug.flag 的 stat 缓存：boot 路径上这个判断要跑三次，每次都是一次 /sdcard stat。
        60 秒 TTL —— push.ps1 改开关最迟 60 秒生效，重装/重启立刻生效。 */
    private static boolean debugEnabled() {
        long now = System.currentTimeMillis();
        if (now - debugCheckedAt > 60000L) {
            debugCached = new File(DEBUG_FLAG).exists();
            debugCheckedAt = now;
        }
        return debugCached;
    }

    /**
     * 联调用：debug 包（debug.flag + mockha.enabled 都在）才在 127.0.0.1:8123
     * 起一个假的 HA，让面板跑一遍真实 WebSocket 路径（局域网不通，只能这样验）。
     * MockHaServer 只存在于 app/src_debug/，正式包里反射拿不到这个类，假服务不进 dex。
     */
    private void maybeStartMockHa() {
        if (!debugEnabled()) return;
        try {
            Class<?> c = Class.forName("com.homecontrol.panel.MockHaServer");
            Boolean enabled = (Boolean) c.getMethod("enabled").invoke(null);
            if (enabled == null || !enabled.booleanValue()) return;
            Object srv = c.getConstructor(int.class).newInstance(8123);
            c.getMethod("start").invoke(srv);
            mockHa = srv;
            Log.i(TAG, "mock HA started for local testing");
        } catch (Throwable t) {
            Log.w(TAG, "mock HA failed: " + t);
        }
    }

    private void initWebView() {
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(true);
        s.setUseWideViewPort(true);
        s.setLoadWithOverviewMode(true);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setCacheMode(WebSettings.LOAD_NO_CACHE);
        if (Build.VERSION.SDK_INT >= 21) {
            s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        }
        // Android 9+ 的 WebView 在系统夜间模式下会「强制变暗」（force dark），把我们的明亮皮肤
        // 直接画成深色（模拟器 Android 11 实测）。皮肤由面板自己管，所以关掉它。
        if (Build.VERSION.SDK_INT >= 28) {
            try { s.setForceDark(WebSettings.FORCE_DARK_OFF); } catch (Throwable t) { }
        }
        // CDP 调试口只给开发包：正式包开着它，同网段任何进程连 :9222 就能往页面里注入 JS，
        // 连带桥（文件读写、REST 代理）变成攻击面。tools/push.ps1 开发部署时会写 debug.flag。
        if (Build.VERSION.SDK_INT >= 19 && debugEnabled()) {
            try { WebView.setWebContentsDebuggingEnabled(true); } catch (Throwable t) { }
        }
        // TlsPolicy 不在这里建：系统信任库初始化 + 解析两个 PEM 锚要 100~300ms，开机那一页
        // 可能根本不需要 https。第一次真用到（applyTls）才建。
        tls = null;

        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onConsoleMessage(ConsoleMessage cm) {
                Log.d(TAG, "JS " + cm.message() + " @" + cm.sourceId() + ":" + cm.lineNumber());
                if (cm.messageLevel() == ConsoleMessage.MessageLevel.ERROR) {
                    PanelLog.write("js.err", cm.message() + " @" + cm.sourceId() + ":" + cm.lineNumber());
                }
                return true;
            }
        });

        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                if (url == null) return false;
                if (url.startsWith("http://") || url.startsWith("https://") || url.startsWith("file://")) {
                    return false;
                }
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
                } catch (Exception e) {
                    Log.w(TAG, "cannot open url " + url);
                }
                return true;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                Log.i(TAG, "page finished: " + url);
                hideBanner();
                startMqttIfNeeded();
            }

            @SuppressWarnings("deprecation")
            @Override
            public void onReceivedError(WebView view, int errorCode, String description, String failingUrl) {
                Log.w(TAG, "page error " + errorCode + " " + description + " " + failingUrl);
                PanelLog.write("page", "error " + errorCode + " " + description + " " + failingUrl);
                scheduleRetry(description);
            }

            @Override
            public void onReceivedSslError(WebView view, SslErrorHandler handler, SslError error) {
                // 这台平板的 WebView（Chromium 57 / Android 5.1）信任库里没有 Let's Encrypt 的 ISRG 根证书，
                // 负一屏的音频流与 WebSocket 走 WebView 自己的网络栈（Java 桥管不到它），不在这里放行就播不了歌、
                // 也没有实时推送（REST 兜底还能活，但慢 11s 起首帧）。
                // 放行只限「面板自己配置的服务器 + 局域网」这个范围——错误码不看：同一张证书在 https 页面里报 2
                // （不受信任），在 WebSocket 握手里报 3，Chromium 57 的分类不可靠，护栏是主机白名单本身。
                // URL 指向没配过的第三方站点一律 cancel —— 那才是中间人/劫持的形状（实测 badssl 被 cancel）。
                String url = error.getUrl();
                if (sslHostAllowed(url)) {
                    Log.w(TAG, "ssl error proceed " + error.getPrimaryError() + " " + url);
                    handler.proceed();
                    return;
                }
                Log.w(TAG, "ssl error cancel " + error.getPrimaryError() + " " + url);
                handler.cancel();
            }
        });

        web.addJavascriptInterface(new Bridge(), "AndroidBridge");
    }

    /**
     * 负一屏（音乐页）是「从左边缘往右滑」拉出来的，但 Android 10+ 的手势导航把左边缘
     * 那一条留给了系统返回，平板 5（Android 13）上从边上滑就成了返回。这里把左侧一条
     * 56dp 宽的竖带排除在系统手势之外，滑动就会落到 WebView 里交给面板自己判断。
     * 返回手势在右边缘仍然可用；老系统（MI PAD 2 的 5.1）没有这个 API，跳过。
     */
    private void applyGestureExclusion() {
        if (Build.VERSION.SDK_INT < 29 || web == null) return;
        web.addOnLayoutChangeListener(new View.OnLayoutChangeListener() {
            @Override
            public void onLayoutChange(View v, int left, int top, int right, int bottom,
                                       int oldLeft, int oldTop, int oldRight, int oldBottom) {
                int band = (int) (56 * getResources().getDisplayMetrics().density);
                // 系统对每个边缘允许排除的区域有上限（200dp），超出会被忽略。
                int cap = (int) (200 * getResources().getDisplayMetrics().density);
                if (band > cap) band = cap;
                if (band <= 0 || bottom <= 0) return;
                try {
                    web.setSystemGestureExclusionRects(
                            Collections.singletonList(new Rect(0, 0, band, bottom)));
                } catch (Throwable t) {
                    Log.w(TAG, "gesture exclusion failed: " + t.getMessage());
                }
            }
        });
    }

    /** bundled panel by default; an http URL in url.txt overrides it, but only in dev mode
        (debug.flag) — a world-readable file must not be able to aim the kiosk at any site. */
    private String resolveUrl() {
        try {
            File f = new File(DEV_URL_FILE);
            if (debugEnabled() && f.exists()) {
                BufferedReader r = new BufferedReader(new FileReader(f));
                String line = r.readLine();
                r.close();
                if (line != null) {
                    line = line.trim();
                    if (line.startsWith("http://") || line.startsWith("https://") || line.startsWith("file://")) {
                        Log.i(TAG, "url from " + DEV_URL_FILE + ": " + line);
                        return line;
                    }
                }
            }
        } catch (Throwable t) {
            Log.w(TAG, "cannot read dev url file: " + t.getMessage());
        }
        SharedPreferences sp = getSharedPreferences(PREFS, MODE_PRIVATE);
        String u = sp.getString(KEY_URL, "");
        if (u != null && u.length() > 0) {
            Log.i(TAG, "url from prefs: " + u);
            return u;
        }
        return ASSET_PAGE;
    }

    /* 配置文件里的地址主机名：结果按「两个配置文件的长度之和」缓存 —— 配置没变就零 IO。
       onReceivedSslError 跑在 UI 线程上，平板 2 每个新连接（WS 握手 / 每条音频流 / 封面）都要走
       一遍这条路，以前每次都要读两个文件 + 现编正则（10~40ms）。取主机改成手工扫字符串，不写正则。 */
    private java.util.Set<String> hostCache = null;
    private long hostStamp = -1L;

    /** 面板自己配置的服务器主机（ha.json 的 url、music.json 的 baseUrl/base），WebView 放行 SSL 只用它 */
    private java.util.Set<String> configuredHosts() {
        long stamp = fileLen(CONFIG_DIR + "ha.json") + 7L * fileLen(CONFIG_DIR + "music.json");
        java.util.Set<String> cached = hostCache;
        if (cached != null && hostStamp == stamp) return cached;
        java.util.Set<String> set = new java.util.HashSet<String>();
        addHost(set, readConfig(CONFIG_DIR + "ha.json"), "url");
        String music = readConfig(CONFIG_DIR + "music.json");
        /* 音乐页存的字段叫 baseUrl；早先这里读的是 "base"，道理鱼的主机因此一直没进白名单，
           音频流在 WebView 里被 cancel 掉（平板 2 上表现为「播放失败（音频地址不可达）」）。
           老键 "base" 也一起读，兼容早先写错字段的平板。 */
        addHost(set, music, "baseUrl");
        addHost(set, music, "base");
        String pageHost = schemeHost(getSharedPreferences(PREFS, MODE_PRIVATE).getString(KEY_URL, ""));
        if (pageHost != null && pageHost.length() > 0) set.add(pageHost.toLowerCase());
        hostCache = set;
        hostStamp = stamp;
        return set;
    }

    private static long fileLen(String p) {
        try { return new File(p).length(); } catch (Throwable t) { return 0L; }
    }

    /** 从一段 JSON 文本里取某个字段的地址主机名：手工找 "key": 后的引号值，交给 schemeHost */
    private static void addHost(java.util.Set<String> set, String text, String key) {
        if (text == null || text.length() == 0) return;
        String q = String.valueOf('"');
        String form = q + key + q + ":";
        int i = text.indexOf(form);
        if (i < 0) {
            form = q + key + q + " :";
            i = text.indexOf(form);
        }
        if (i < 0) return;
        int v = text.indexOf(q, i + form.length());
        if (v < 0) return;
        int from = v + 1;
        int to = from;
        while (to < text.length() && to - from < 80) {
            char c = text.charAt(to);
            if (c == '"' || c == '\n' || c == '\r') break;
            to++;
        }
        String host = schemeHost(text.substring(from, to));
        if (host != null && host.length() > 0) set.add(host.toLowerCase());
    }

    /**
     * 运行时放行过的域名主机：原生桥（httpReq/httpBinary/httpProbe）已经用 TlsPolicy
     * **真验过**证书 + 主机名的那些主机，WebView 的音频流/封面也必然是同一个主机。
     * 音乐服务器只在 localStorage 里配过（没落盘 music.json）时，配置白名单读不到它，
     * 靠这里补上——护栏仍然是「我们自己的证书校验通过过」，不是信任所有证书。
     */
    private final java.util.Set<String> verifiedHosts = new java.util.HashSet<String>();

    private void rememberVerifiedHost(String url) {
        if (url == null || !url.startsWith("https://")) return;   // 只有 https 需要这条通道
        String host = schemeHost(url);
        if (host == null || host.length() == 0) return;
        if (TlsPolicy.isPrivateHost(host)) return;      // 局域网本来就一直放行
        synchronized (verifiedHosts) {
            String lower = host.toLowerCase();
            if (verifiedHosts.size() >= 8 && !verifiedHosts.contains(lower)) return;
            if (verifiedHosts.contains(lower)) return;
            verifiedHosts.add(lower);
            Log.i(TAG, "ssl allow (verified by bridge): " + host);
        }
    }

    /** WebView 的 SSL 放行范围：局域网、面板自己配置的服务器主机，或原生桥真验过的主机 */
    private boolean sslHostAllowed(String url) {
        String host = schemeHost(url);
        if (host == null || host.length() == 0) return false;
        if (TlsPolicy.isPrivateHost(host)) return true;
        if (configuredHosts().contains(host.toLowerCase())) return true;
        synchronized (verifiedHosts) {
            return verifiedHosts.contains(host.toLowerCase());
        }
    }

    /**
     * 取 URL 的主机名。java.net.URL 不认 ws:/wss:（WebSocket 的地址它解析不了，直接抛异常），
     * 所以手工切：scheme 白名单 → 去掉 userinfo → 截到第一个 /?# → 去掉端口（IPv6 的括号保留外层形式再剥）。
     */
    private static String schemeHost(String url) {
        if (url == null) return null;
        int i = url.indexOf("://");
        if (i <= 0) return null;
        String scheme = url.substring(0, i).toLowerCase();
        if (!scheme.equals("http") && !scheme.equals("https") && !scheme.equals("ws") && !scheme.equals("wss")) return null;
        String rest = url.substring(i + 3);
        int end = rest.length();
        for (int j = 0; j < rest.length(); j++) {
            char c = rest.charAt(j);
            if (c == '/' || c == '?' || c == '#') { end = j; break; }
        }
        String hostPort = rest.substring(0, end);
        int at = hostPort.lastIndexOf('@');
        if (at >= 0) hostPort = hostPort.substring(at + 1);
        if (hostPort.startsWith("[")) {
            int close = hostPort.indexOf(']');
            if (close > 0) return hostPort.substring(1, close);   // IPv6：[::1]:8123
        }
        int colon = hostPort.indexOf(':');
        if (colon > 0) hostPort = hostPort.substring(0, colon);
        return hostPort;
    }

    /** 读自己的配置文件（白名单内），失败返回 "" */
    private String readConfig(String path) {
        String canon = safeConfigPath(path);
        if (canon == null) return "";
        File f = new File(canon);
        if (!f.exists() || f.length() > 65536L) return "";
        BufferedReader r = null;
        try {
            StringBuilder sb = new StringBuilder();
            r = new BufferedReader(new FileReader(f));
            char[] buf = new char[4096];
            int n;
            while ((n = r.read(buf)) > 0) sb.append(buf, 0, n);
            return sb.toString();
        } catch (Throwable t) {
            return "";
        } finally {
            if (r != null) try { r.close(); } catch (Throwable t) { }
        }
    }

    /** 配置目录的规范路径（/sdcard 在 Android 上是 symlink，会解析成 /storage/emulated/0） */
    private static String configRoot() {
        if (configCanon == null) {
            try {
                String c = new File(CONFIG_DIR).getCanonicalPath();
                if (!c.endsWith("/")) c = c + "/";
                configCanon = c;
            } catch (Throwable t) {
                configCanon = CONFIG_DIR;
            }
        }
        return configCanon;
    }
    private static volatile String configCanon = null;

    /** 只允许面板配置目录里的路径：规范化后再判前缀，挡住 ../ 和 symlink 逃逸 */
    private static String safeConfigPath(String path) {
        if (path == null) return null;
        try {
            String canon = new File(path).getCanonicalPath();
            return canon.startsWith(configRoot()) ? canon : null;
        } catch (Throwable t) {
            return null;
        }
    }

    /** 加载时界面自动同步：APK 的 versionCode 比标记新 → 把 assets/panel 快照解压覆盖 /sdcard 面板目录并写标记。
     *  平板2 用户自升级 APK 后界面自动变新（免 USB）；热推不写标记：同一 versionCode 永不解压，开发热推结果不会被发布快照回滚。 */
    private void syncPanelFromAssets() {
        try {
            if (apkCode == 0) {
                apkCode = getPackageManager().getPackageInfo(getPackageName(), 0).versionCode;
            }
            if (apkCode <= 0) return;
            File marker = new File(PANEL_VER_MARKER);
            int marked = -1;
            if (marker.exists()) {
                BufferedReader r = new BufferedReader(new FileReader(marker));
                String line = r.readLine();
                r.close();
                try { marked = Integer.parseInt(line.trim()); } catch (Throwable t) { marked = -1; }
            }
            if (marked >= apkCode) return;
            int copied = copyAssetTree(getAssets(), "panel", new File(CONFIG_DIR + "panel"));
            if (copied > 0) {
                OutputStream out = new java.io.FileOutputStream(marker);
                try { out.write(String.valueOf(apkCode).getBytes("UTF-8")); } finally { try { out.close(); } catch (Throwable t) { } }
            }
            Log.i(TAG, "panel synced from apk assets: marker " + marked + " -> " + apkCode + " files=" + copied);
        } catch (Throwable t) {
            Log.w(TAG, "syncPanelFromAssets failed: " + t);
        }
    }

    /** 递归拷贝 assets/<path> 到目标目录（覆盖已有文件），返回拷贝文件数。AssetManager 对文件 list() 返回空或 [""]，据此判目录 */
    private int copyAssetTree(android.content.res.AssetManager am, String path, File dir) throws java.io.IOException {
        int n = 0;
        String[] names = am.list(path);
        if (names == null || names.length == 0) return 0;
        if (!dir.isDirectory() && !dir.mkdirs()) throw new java.io.IOException("cannot create " + dir.getAbsolutePath());
        for (String name : names) {
            String child = path + "/" + name;
            String[] sub = am.list(child);
            boolean isDir = sub != null && sub.length > 0 && !(sub.length == 1 && sub[0].length() == 0);
            if (isDir) {
                n += copyAssetTree(am, child, new File(dir, name));
            } else {
                File out = new File(dir, name);
                File parent = out.getParentFile();
                if (parent != null && !parent.exists()) parent.mkdirs();
                InputStream in = am.open(child);
                OutputStream os = new java.io.FileOutputStream(out);
                try {
                    byte[] buf = new byte[8192];
                    int c;
                    while ((c = in.read(buf)) > 0) os.write(buf, 0, c);
                    os.flush();
                } finally {
                    try { in.close(); } catch (Throwable t) { }
                    try { os.close(); } catch (Throwable t) { }
                }
                n++;
            }
        }
        return n;
    }

    private void loadPanel() {
        syncPanelFromAssets();
        String url = resolveUrl();
        Log.i(TAG, "loadPanel " + url);
        PanelLog.write("nav", "load " + url);
        long now = System.currentTimeMillis();
        lastBeat = now;
        loadedAt = now;
        everBeat = false;
        web.loadUrl(url);
    }

    private void scheduleRetry(String description) {
        retryCount++;
        final int n = retryCount;
        if (n > MAX_RETRY) {
            showBanner("面板加载失败" + (description == null ? "" : "（" + description + "）")
                    + " · 已停止自动重试（连按两次返回键进系统设置检查网络与 url.txt）");
            Log.w(TAG, "load failed " + n + " times, giving up");
            return;
        }
        String msg = "面板加载失败" + (description == null ? "" : "（" + description + "）") + " · 第 " + n + " 次重试";
        showBanner(msg);
        ui.postDelayed(new Runnable() {
            @Override
            public void run() {
                loadPanel();
            }
        }, n <= 3 ? 3000L : 10000L);
    }

    private void showBanner(final String text) {
        ui.post(new Runnable() {
            @Override
            public void run() {
                banner.setText(text);
                banner.setVisibility(View.VISIBLE);
            }
        });
    }

    private void hideBanner() {
        ui.post(new Runnable() {
            @Override
            public void run() {
                banner.setVisibility(View.GONE);
            }
        });
    }

    /**
     * Kiosk watchdog: the page pings heartbeat() every few seconds. If the
     * WebView hangs, crashes its renderer, or the network middleware wedges,
     * nothing pings anymore and we reload the page.
     * 屏幕熄灭（含 Doze）时 WebView 的 JS 定时器被系统冻结，心跳一定停 —— 那不是卡死，
     * 之前每 45s 重载一次，整夜白耗电（Pad 5 实测：静置时 watchdog 每 45s reload 一次）。
     */
    private void startWatchdog() {
        ui.postDelayed(new Runnable() {
            @Override
            public void run() {
                try {
                    if (isFinishing()) return;      /* 别给一个正在销毁的 Activity 续期 */
                    long now = System.currentTimeMillis();
                    if (!screenInteractive()) {
                        lastBeat = now;   // 熄屏期间不算卡死，醒来后 onResume 会重新计时
                        ui.postDelayed(this, 30000L);   /* 熄屏时 30 秒醒一次就够，但别再彻底停下 */
                        return;
                    }
                    if (!everBeat) {
                        // 这一页还没给过心跳：首帧可能很慢（实测 first states 可 35s），门槛放宽
                        if (loadedAt > 0 && now - loadedAt > FIRST_BEAT_MS) {
                            Log.w(TAG, "watchdog: no heartbeat since load, reloading");
                            PanelLog.write("watchdog", "首帧超时 " + (now - loadedAt) / 1000 + "s，重载页面");
                            retryCount = 0;
                            loadedAt = now;
                            web.reload();
                        }
                        return;
                    }
                    if (now - lastBeat > BEAT_STALL_MS) {
                        Log.w(TAG, "watchdog: no heartbeat for " + BEAT_STALL_MS / 1000 + "s, reloading");
                        PanelLog.write("watchdog", "心跳停了 " + BEAT_STALL_MS / 1000 + "s，重载页面");
                        retryCount = 0;
                        lastBeat = now;
                        web.reload();
                    }
                } catch (Throwable t) {
                    Log.w(TAG, "watchdog error " + t.getMessage());
                }
                ui.postDelayed(this, 15000L);
            }
        }, 15000L);
    }

    /** 屏幕是否亮着（API 20+ 用 isInteractive，老系统退回 isScreenOn） */
    private boolean screenInteractive() {
        try {
            android.os.PowerManager pm = (android.os.PowerManager) getSystemService(POWER_SERVICE);
            if (pm == null) return true;
            if (Build.VERSION.SDK_INT >= 20) return pm.isInteractive();
            return pm.isScreenOn();
        } catch (Throwable t) {
            return true;
        }
    }

    private android.os.PowerManager power() {
        return (android.os.PowerManager) getSystemService(POWER_SERVICE);
    }

    /** 能不能改屏幕超时：Android 6+ 是特殊权限（要用户在本机授权），5.x 装包时就有 */
    private boolean settingsWritable() {
        try {
            if (Build.VERSION.SDK_INT >= 23) return android.provider.Settings.System.canWrite(this);
            return true;
        } catch (Throwable t) {
            return false;
        }
    }

    /** 人回家了：重新常亮 + 主动把屏幕叫醒（屏幕熄着时光加 KEEP_SCREEN_ON 不会亮，必须唤醒一次） */
    private void wakeScreen() {
        try {
            android.os.PowerManager pm = power();
            if (pm == null) return;
            if (wakeLock == null) {
                /* ON_AFTER_SLEEP / isAcquired 不在公开 API 里（android.jar 里没有），只用 FULL_WAKE_LOCK + 唤醒标志 */
                wakeLock = pm.newWakeLock(android.os.PowerManager.FULL_WAKE_LOCK
                        | android.os.PowerManager.ACQUIRE_CAUSES_WAKEUP, "hc:home");
            }
            if (!wakeLock.isHeld()) {
                /* acquire(ms) 要 API 21+；5.1 上退到一参 acquire，必须自己定时释放，不然常亮锁一直留着 */
                if (Build.VERSION.SDK_INT >= 21) {
                    wakeLock.acquire(3000L);
                } else {
                    final android.os.PowerManager.WakeLock wl = wakeLock;
                    wakeLock.acquire();
                    ui.postDelayed(new Runnable() {
                        @Override
                        public void run() {
                            try {
                                if (wl.isHeld()) wl.release();
                            } catch (Throwable t) { }
                        }
                    }, 2500L);
                }
            }
        } catch (Throwable t) {
            Log.w(TAG, "wake failed: " + t);
        }
    }

    private void setScreenTimeout(int ms) {
        if (!settingsWritable()) {
            Log.w(TAG, "screen timeout not writable（需要在本机设置里允许修改系统设置）");
            return;
        }
        try {
            if (savedScreenOffMs < 0) {
                int cur = android.provider.Settings.System
                        .getInt(getContentResolver(), android.provider.Settings.System.SCREEN_OFF_TIMEOUT, 60000);
                /* 低于 10 秒的值只可能是离家策略自己压的（系统设置 UI 最短 15 秒），不可信：
                   多半是离家期间进程被杀重启，把被压短的 5 秒当成「原值」存了进来。
                   用常见默认兜底，免得「回家亮屏」每次都恢复成 5 秒。 */
                savedScreenOffMs = cur >= 10000 ? cur : 60000;
            }
            android.provider.Settings.System.putInt(
                    getContentResolver(), android.provider.Settings.System.SCREEN_OFF_TIMEOUT, ms);
            Log.i(TAG, "screen timeout -> " + ms + "ms");
        } catch (Throwable t) {
            Log.w(TAG, "set screen timeout failed: " + t);
        }
    }

    /** goToSleep 是 @hide + 签名级权限，普通应用调不到；能调就立刻熄，调不到靠短超时自己灭 */
    private void tryGoToSleep() {
        try {
            android.os.PowerManager pm = power();
            java.lang.reflect.Method m = pm.getClass().getMethod("goToSleep", long.class);
            m.invoke(pm, System.currentTimeMillis());
            Log.i(TAG, "screen off via goToSleep");
        } catch (Throwable t) {
            Log.i(TAG, "goToSleep unavailable, relying on screen timeout");
        }
    }

    /**
     * 离家熄屏 / 在家亮屏（面板按 HA 的 person.* 调桥 setScreenPolicy）。
     * 亮屏：窗口保持常亮 + 唤醒屏幕 + 还原原来的屏幕超时；
     * 熄屏：取消常亮，把屏幕超时压到 offMs（没人碰就自己熄灭），能拿到权限就直接熄。
     */
    private void applyScreenPolicy(final boolean home, final int offMs) {
        screenHome = home;
        ui.post(new Runnable() {
            @Override
            public void run() {
                try {
                    if (home) {
                        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                        setBlackout(false);
                        wakeScreen();
                        if (settingsWritable()) {
                            if (savedScreenOffMs >= 0) {
                                android.provider.Settings.System.putInt(getContentResolver(),
                                        android.provider.Settings.System.SCREEN_OFF_TIMEOUT, savedScreenOffMs);
                                Log.i(TAG, "screen timeout restored " + savedScreenOffMs + "ms");
                                savedScreenOffMs = -1;
                            }
                            if (savedStayOn >= 0) {
                                android.provider.Settings.System.putInt(getContentResolver(), KEY_STAY_ON, savedStayOn);
                                Log.i(TAG, "stay-on restored " + savedStayOn);
                                savedStayOn = -1;
                            }
                        }
                    } else {
                        getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                        /* 墙机常年插着电：「充电时保持唤醒」不清掉的话，超时设多短都不会灭屏 */
                        if (settingsWritable()) {
                            try {
                                if (savedStayOn < 0) {
                                    savedStayOn = android.provider.Settings.System
                                            .getInt(getContentResolver(), KEY_STAY_ON, 0);
                                }
                                android.provider.Settings.System.putInt(getContentResolver(), KEY_STAY_ON, 0);
                            } catch (Throwable t) {
                                Log.w(TAG, "stay-on not writable: " + t);
                            }
                        }
                        setScreenTimeout(offMs > 0 ? offMs : AWAY_OFF_MS);
                        tryGoToSleep();
                        /* 有些 MIUI 不认我们写的超时（它有自己的省电策略），过一会儿检查一次：
                           屏幕还亮着就把面板压成全黑 + 背光最低，效果等同于熄屏 */
                        final int waitMs = (offMs > 0 ? offMs : AWAY_OFF_MS) + 1500;
                        ui.postDelayed(new Runnable() {
                            @Override
                            public void run() {
                                if (isFinishing() || screenHome) return;
                                if (screenInteractive()) {
                                    Log.i(TAG, "screen timeout not honored -> blackout 全黑兜底");
                                    setBlackout(true);
                                }
                            }
                        }, waitMs);
                    }
                    Log.i(TAG, "screen policy: " + (home ? "home 亮屏" : "away 熄屏"));
                } catch (Throwable t) {
                    Log.w(TAG, "screen policy failed: " + t);
                }
            }
        });
    }

    private void goImmersive() {
        int flags = View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_FULLSCREEN
                | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY;
        getWindow().getDecorView().setSystemUiVisibility(flags);
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) goImmersive();
    }

    @Override
    protected void onResume() {
        super.onResume();
        PanelLog.write("life", "onResume");
        goImmersive();
        lastBeat = System.currentTimeMillis();
        if (web != null) web.onResume();
        /* 屏幕刚亮（电源键/解锁）：告诉面板进入自动调暗宽限期，
           别几秒内就被夜间/离家规则把亮度拍回百分之几 */
        if (web != null) {
            try { web.evaluateJavascript("void (window.__hcWakeGrace && window.__hcWakeGrace())", null); } catch (Throwable t) { }
        }
    }

    @Override
    protected void onPause() {
        PanelLog.write("life", "onPause");
        PanelLog.dumpMemory("pause");
        if (web != null) web.onPause();
        super.onPause();
    }

    @Override
    public void onLowMemory() {
        PanelLog.write("mem", "onLowMemory");
        PanelLog.dumpMemory("low");
        super.onLowMemory();
    }

    @Override
    public void onTrimMemory(int level) {
        if (level >= TRIM_MEMORY_RUNNING_LOW) {
            PanelLog.write("mem", "onTrimMemory level=" + level);
            PanelLog.dumpMemory("trim");
        }
        super.onTrimMemory(level);
    }

    private long lastBack = 0L;

    @Override
    public boolean onKeyDown(int keyCode, KeyEvent event) {
        // wall panel: swallow back/volume-ish keys so nobody drops out of the kiosk.
        // escape hatch: press BACK twice within 1.5s to jump to system settings.
        if (keyCode == KeyEvent.KEYCODE_BACK) {
            long now = System.currentTimeMillis();
            if (now - lastBack < 1500L) {
                lastBack = 0L;
                try {
                    startActivity(new Intent(android.provider.Settings.ACTION_SETTINGS));
                } catch (Throwable t) {
                    Log.w(TAG, "cannot open settings: " + t.getMessage());
                }
            } else {
                lastBack = now;
                showBanner("再按一次返回键进入系统设置");
                ui.postDelayed(new Runnable() {
                    @Override
                    public void run() { hideBanner(); }
                }, 1800L);
            }
            return true;
        }
        return super.onKeyDown(keyCode, event);
    }

    @Override
    protected void onDestroy() {
        PanelLog.write("exit", "onDestroy (clean)");
        ui.removeCallbacksAndMessages(null);        /* 看门狗/重试/横幅的 pending 回调全部作废 */
        try { netPool.shutdownNow(); } catch (Throwable t) { }
        try { if (lightSensorMgr != null && lightListener != null) lightSensorMgr.unregisterListener(lightListener); } catch (Throwable t) { }
        try {
            if (mqtt != null) mqtt.stop();
        } catch (Throwable t) { }
        try {
            if (mockHa != null) mockHa.getClass().getMethod("stop").invoke(mockHa);
        } catch (Throwable t) { }
        try {
            if (web != null) {
                web.removeJavascriptInterface("AndroidBridge");
                web.stopLoading();
                web.destroy();
            }
        } catch (Throwable t) { }
        try {
            if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
        } catch (Throwable t) { }
        try {
            if (netLock != null && netLock.isHeld()) netLock.release();
        } catch (Throwable t) { }
        try {
            if (wifiLock != null && wifiLock.isHeld()) wifiLock.release();
        } catch (Throwable t) { }
        /* 面板退掉了就别把设备留在「短熄屏 + 不保持唤醒」上：还原原来的两项设置 */
        try {
            if (settingsWritable()) {
                if (savedScreenOffMs >= 0) {
                    android.provider.Settings.System.putInt(getContentResolver(),
                            android.provider.Settings.System.SCREEN_OFF_TIMEOUT, savedScreenOffMs);
                    savedScreenOffMs = -1;
                }
                if (savedStayOn >= 0) {
                    android.provider.Settings.System.putInt(getContentResolver(), KEY_STAY_ON, savedStayOn);
                    savedStayOn = -1;
                }
            }
        } catch (Throwable t) { }
        super.onDestroy();
    }

    /** exposed to the panel as window.AndroidBridge */
    private class Bridge {
        @JavascriptInterface
        public void log(String msg) {
            Log.d(TAG, "JSB " + msg);
            PanelLog.write("jsb", msg);
        }

        /** 面板自己的日志（JS 报错 / 关键动作 / 心跳摘要） */
        @JavascriptInterface
        public void logJs(String msg) {
            PanelLog.write("js", msg);
        }

        /** 日志摘要：目录、大小、有没有还没上传的崩溃 */
        @JavascriptInterface
        public String logInfo() {
            return PanelLog.snapshotJson();
        }

        /** 日志正文（尾部 maxBytes 字节），上传到 HA 用 */
        @JavascriptInterface
        public String logTail(int maxBytes) {
            int n = maxBytes <= 0 ? 65536 : (maxBytes > 262144 ? 262144 : maxBytes);
            return PanelLog.tail(n);
        }

        @JavascriptInterface
        public void logClear() {
            PanelLog.clear();
        }

        /** 上次是不是异常退出（还没上传过） */
        @JavascriptInterface
        public boolean logPending() {
            return PanelLog.crashPending();
        }

        @JavascriptInterface
        public void logMarkSent() {
            PanelLog.markCrashSent();
        }

        @JavascriptInterface
        public void heartbeat() {
            lastBeat = System.currentTimeMillis();
            everBeat = true;
            if (retryCount > 0) retryCount = 0;
        }

        /** 系统媒体音量的比例 0..1（拿不到返回 -1，前端自己退回） */
        @JavascriptInterface
        public float getVolume() {
            AudioManager am = (AudioManager) getSystemService(AUDIO_SERVICE);
            if (am == null) return -1f;
            int max = am.getStreamMaxVolume(AudioManager.STREAM_MUSIC);
            if (max <= 0) return -1f;
            return am.getStreamVolume(AudioManager.STREAM_MUSIC) / (float) max;
        }

        /** 直接拧系统媒体音量；flag 0 = 不弹系统的音量条 */
        @JavascriptInterface
        public void setVolume(float v) {
            AudioManager am = (AudioManager) getSystemService(AUDIO_SERVICE);
            if (am == null) return;
            int max = am.getStreamMaxVolume(AudioManager.STREAM_MUSIC);
            if (max <= 0) return;
            int level = Math.round(v * max);
            if (level < 0) level = 0;
            if (level > max) level = max;
            try {
                am.setStreamVolume(AudioManager.STREAM_MUSIC, level, 0);
                Log.d(TAG, "JSB system volume " + level + "/" + max);
            } catch (Exception e) {
                Log.w(TAG, "setVolume failed " + e);
            }
        }

        /** MQTT 发布（JS 的状态上报走这里）；retain 传 "1"/"true"；返回是否发出去了 */
        @JavascriptInterface
        public boolean mqttPublish(String topic, String payload, String retain) {
            MqttClient m = mqtt;
            return m != null && m.publish(topic, payload, "1".equals(retain) || "true".equals(retain));
        }

        /** 弹层保存 mqtt.json 后重启客户端；返回当前状态 JSON */
        @JavascriptInterface
        public String mqttRestart(String cfgJson) {
            restartMqtt(cfgJson);
            MqttClient m = mqtt;
            return m == null ? "{\"state\":\"off\"}" : m.status();
        }

        @JavascriptInterface
        public String mqttState() {
            MqttClient m = mqtt;
            return m == null ? "{\"state\":\"off\"}" : m.status();
        }

        @JavascriptInterface
        public void reload() {
            ui.post(new Runnable() {
                @Override
                public void run() {
                    retryCount = 0;
                    loadPanel();
                }
            });
        }

        String appVersion() {
            try {
                return getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
            } catch (Throwable t) { return "?"; }
        }

        /** versionCode：面板拿它判断「下载到的包是不是真的比我现在新」 */
        long appVersionCode() {
            try {
                return getPackageManager().getPackageInfo(getPackageName(), 0).versionCode;
            } catch (Throwable t) { return 0L; }
        }

        @JavascriptInterface
        public String info() {
            String ua = "";
            try {
                ua = WebSettings.getDefaultUserAgent(MainActivity.this);
            } catch (Throwable t) { }
            ua = ua.replace("\\", "/").replace("\"", "'");
            /* beatAge = 距离上一次面板心跳过了多久（-1 = 从来没跳过）。诊断页与回归脚本靠它
               判断 JS 定时器还活着（页面卡住时它会一直涨到看门狗阈值）。 */
            /* aid = 安卓设备 id：配置备份按设备分开存时用它区分两台同型号的屏 */
            String aid = "";
            try {
                aid = android.provider.Settings.Secure.getString(
                        getContentResolver(), android.provider.Settings.Secure.ANDROID_ID);
            } catch (Throwable t) { }
            return "{\"sdk\":" + Build.VERSION.SDK_INT
                    + ",\"model\":\"" + Build.MODEL + "\""
                    + ",\"device\":\"" + Build.DEVICE + "\""
                    + ",\"aid\":\"" + (aid == null ? "" : aid) + "\""
                    + ",\"ver\":\"" + appVersion() + "\""
        + ",\"verCode\":" + appVersionCode()
                    + ",\"beatAge\":" + (lastBeat == 0L ? -1 : (System.currentTimeMillis() - lastBeat))
                    + ",\"ua\":\"" + ua + "\"}";
        }

        /** 当前系统「自动锁屏」值（毫秒），回归脚本用它核对策略真的生效 */
        @JavascriptInterface
        public String screenTimeout() {
            try {
                return String.valueOf(android.provider.Settings.System.getInt(
                        getContentResolver(), android.provider.Settings.System.SCREEN_OFF_TIMEOUT, -1));
            } catch (Throwable t) {
                return "-1";
            }
        }

        /** 现在是不是走在全黑兜底上（回归脚本用来区分「真灭屏」与「全黑」） */
        @JavascriptInterface
        public boolean blackoutState() {
            return blackout;
        }

        /** 全黑状态下被碰一下：醒过来。遮罩吞掉点击，不会穿透到下面的卡片误触开关。 */
        @JavascriptInterface
        public void wakeBlackout() {
            ui.post(new Runnable() {
                public void run() { setBlackout(false); }
            });
        }

        /** 设备自身的网络身份：上墙后排查「它到底连在哪个网」用得上 */
        @JavascriptInterface
        public String netInfo() {
            long now = System.currentTimeMillis();
            if (netInfoCache != null && now - netInfoAt < 60000L) return netInfoCache;
            String ip = "";
            String ssid = "";
            try {
                java.util.Enumeration<java.net.NetworkInterface> ifs =
                        java.net.NetworkInterface.getNetworkInterfaces();
                while (ifs != null && ifs.hasMoreElements()) {
                    java.net.NetworkInterface ni = ifs.nextElement();
                    if (ni == null || ni.isLoopback() || !ni.isUp()) continue;
                    if (!"wlan0".equals(ni.getName()) && !"eth0".equals(ni.getName())) continue;
                    java.util.Enumeration<java.net.InetAddress> addrs = ni.getInetAddresses();
                    while (addrs != null && addrs.hasMoreElements()) {
                        java.net.InetAddress a = addrs.nextElement();
                        if (a instanceof java.net.Inet4Address) ip = a.getHostAddress();
                    }
                }
            } catch (Throwable t) { }
            try {
                android.net.wifi.WifiManager wm = (android.net.wifi.WifiManager)
                        getApplicationContext().getSystemService(WIFI_SERVICE);
                if (wm != null && wm.getConnectionInfo() != null) {
                    String s = wm.getConnectionInfo().getSSID();
                    if (s != null) ssid = s.replace("\"", "").replace("\\", "/");
                }
            } catch (Throwable t) { }
            netInfoCache = "{\"ip\":\"" + ip + "\",\"ssid\":\"" + ssid + "\"}";
            netInfoAt = now;
            return netInfoCache;
        }
        private String netInfoCache = null;
        private long netInfoAt = 0L;

        /** 电池状态：注册成 HA 实体时上报电量。sticky intent，不用注册 receiver */
        @JavascriptInterface
        public String battery() {
            int level = -1, scale = 100, status = 0, plugged = 0;
            try {
                android.content.Intent bi = getApplicationContext().registerReceiver(
                        null, new android.content.IntentFilter(android.content.Intent.ACTION_BATTERY_CHANGED));
                if (bi != null) {
                    level = bi.getIntExtra("level", -1);
                    scale = bi.getIntExtra("scale", 100);
                    status = bi.getIntExtra("status", 0);
                    plugged = bi.getIntExtra("plugged", 0);
                }
            } catch (Throwable t) { }
            int pct = (level < 0 || scale <= 0) ? -1 : Math.round(level * 100f / scale);
            boolean charging = status == android.os.BatteryManager.BATTERY_STATUS_CHARGING
                    || status == android.os.BatteryManager.BATTERY_STATUS_FULL;
            /* powered：外部是否真的供电。100% 时 status=FULL 恒真，没插充电器也算「充电中」，
               软件停充的拉锯检测必须带这个位，否则拔着充电器也会误判「芯片回充」 */
            boolean powered = plugged != 0;   /* plugged 无对应常量：0 = 未供电 */
            return "{\"level\":" + pct + ",\"charging\":" + (charging ? "true" : "false")
                    + ",\"powered\":" + (powered ? "true" : "false") + "}";
        }


        @JavascriptInterface
        public String devUrl() {
            SharedPreferences sp = getSharedPreferences(PREFS, MODE_PRIVATE);
            return sp.getString(KEY_URL, "");
        }

        /** last-modified stamp of a config file, used by the panel for hot reload during development */
        @JavascriptInterface
        public long mtime(String path) {
            String canon = safeConfigPath(path);
            if (canon == null) { Log.w(TAG, "mtime denied: " + path); return 0L; }
            try {
                File f = new File(canon);
                return f.exists() ? f.lastModified() : 0L;
            } catch (Throwable t) {
                return 0L;
            }
        }

        /** write a small text config file under /sdcard/HomeControl (panels configures itself without adb) */
        @JavascriptInterface
        public boolean writeText(String path, String content) {
            if (path == null || content == null) return false;
            String canon = safeConfigPath(path);
            if (canon == null) {
                Log.w(TAG, "writeText denied: " + path);
                return false;
            }
            if (content.length() > 262144) {
                Log.w(TAG, "writeText too large: " + content.length());
                return false;
            }
            java.io.FileOutputStream out = null;
            try {
                File f = new File(canon);
                File parent = f.getParentFile();
                if (parent != null && !parent.exists()) parent.mkdirs();
                out = new java.io.FileOutputStream(f, false);
                out.write(content.getBytes("UTF-8"));
                out.flush();
                Log.i(TAG, "writeText ok: " + canon + " (" + content.length() + " chars)");
                return true;
            } catch (Throwable t) {
                Log.w(TAG, "writeText failed: " + t.getMessage());
                return false;
            } finally {
                if (out != null) try { out.close(); } catch (Throwable t) { }
            }
        }

        /** delete a config file under /sdcard/HomeControl (switch the panel back to mock data) */
        @JavascriptInterface
        public boolean removeFile(String path) {
            String canon = safeConfigPath(path);
            if (canon == null) {
                Log.w(TAG, "removeFile denied: " + path);
                return false;
            }
            try {
                File f = new File(canon);
                if (!f.exists()) return true;
                boolean ok = f.delete();
                Log.i(TAG, "removeFile " + canon + " -> " + ok);
                return ok;
            } catch (Throwable t) {
                Log.w(TAG, "removeFile failed: " + t.getMessage());
                return false;
            }
        }

        /** read a small text config file from /sdcard/HomeControl (ha.json, music.json) */
        @JavascriptInterface
        public String readText(String path) {
            String canon = safeConfigPath(path);
            if (canon == null) {
                Log.w(TAG, "readText denied: " + path);
                return "";
            }
            return readConfig(canon);
        }

        /** 调屏幕背光：优先 root 直写 sysfs，无 root 则退回窗口亮度（MIUI 最低只到 2%）。
            负数 = 恢复系统亮度。上墙后夜里整屏压暗但背光还 100% 时太刺眼，也省电。
            root 模式可突破窗口亮度 0.02 的下限，夜间可压到 0（纯黑）。 */
        @JavascriptInterface
        public void setBrightness(float v) {
            final float val = v;
            lastBriPct = val < 0 ? -1 : Math.max(0, Math.min(100, Math.round(val * 100)));
            wantBriPct = lastBriPct;
            ui.post(new Runnable() {
                @Override
                public void run() {
                    try {
                        /* root 可用时尝试 sysfs 直写，突破 2% 下限 */
                        if (hasRoot() && val >= 0 && val < 0.05f) {
                            int pct = Math.round(val * 100);
                            File blDir = findBacklightDir();
                            if (blDir != null) {
                                File maxF = new File(blDir, "max_brightness");
                                File curF = new File(blDir, "brightness");
                                if (maxF.exists() && curF.exists()) {
                                    java.io.FileReader fr = new java.io.FileReader(maxF);
                                    java.io.BufferedReader br = new java.io.BufferedReader(fr);
                                    String maxLine = br.readLine();
                                    br.close();
                                    int max = maxLine != null ? Integer.parseInt(maxLine.trim()) : 255;
                                    int target = Math.max(0, Math.min(max, Math.round(pct * max / 100f)));
                                    java.io.FileWriter fw = new java.io.FileWriter(curF);
                                    fw.write(String.valueOf(target));
                                    fw.flush();
                                    fw.close();
                                    Log.i(TAG, "setBrightness sysfs " + target + "/" + max);
                                    return;
                                }
                            }
                        }
                        WindowManager.LayoutParams lp = getWindow().getAttributes();
                        lp.screenBrightness = val < 0 ? -1f : (val < 0.02f ? 0.02f : (val > 1f ? 1f : val));
                        getWindow().setAttributes(lp);
                        Log.i(TAG, "setBrightness " + lp.screenBrightness);
                    } catch (Throwable t) {
                        Log.w(TAG, "setBrightness failed: " + t);
                    }
                }
            });
        }

        /** 找 sysfs 背光设备目录（不同设备路径不同） */
        private File findBacklightDir() {
            File base = new File("/sys/class/backlight");
            if (!base.exists() || !base.isDirectory()) return null;
            File[] dirs = base.listFiles();
            if (dirs == null) return null;
            for (File d : dirs) {
                if (new File(d, "brightness").exists() && new File(d, "max_brightness").exists()) {
                    return d;
                }
            }
            return null;
        }

        /** 当前亮度百分比（HA 的「中控屏亮度」传感器与设置页滑块都读它） */
        @JavascriptInterface
        public int brightnessPct() {
            return currentBrightnessPct();
        }
        /** 环境光传感器照度（lux）；无传感器或还没读数时返回 -1 */
        @JavascriptInterface
        public int lightLux() {
            float v = lastLux;
            return v < 0 ? -1 : Math.round(v);
        }
        /** 离家熄屏 / 在家亮屏：面板按 HA 的 person.* 决定，offMs 是没人碰屏幕多久后熄灭 */
        @JavascriptInterface
        public void setScreenPolicy(boolean home, int offMs) {
            applyScreenPolicy(home, offMs);
        }

        /** 能不能改屏幕超时（Android 6+ 要用户授权）；面板设置里据此提示 */
        @JavascriptInterface
        public boolean screenWritable() {
            return MainActivity.this.settingsWritable();
        }

        /** 跳到系统设置里的「修改系统设置」授权页（Android 6+ 改屏幕超时必须先授权） */
        @JavascriptInterface
        public void openWriteSettings() {
            ui.post(new Runnable() {
                @Override
                public void run() {
                    try {
                        Intent i = new Intent(android.provider.Settings.ACTION_MANAGE_WRITE_SETTINGS);
                        i.setData(Uri.fromParts("package", getPackageName(), null));
                        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        startActivity(i);
                        Log.i(TAG, "opened WRITE_SETTINGS grant page");
                    } catch (Throwable t) {
                        Log.w(TAG, "openWriteSettings failed: " + t);
                    }
                }
            });
        }
        /** 懒建：第一次域名请求时才付信任库初始化的钱（以前 onCreate 里同步建，boot 白等 100~300ms） */
        private TlsPolicy tlsPolicy() {
            TlsPolicy t = tls;
            if (t == null) {
                synchronized (MainActivity.this) {
                    if (tls == null) tls = new TlsPolicy(MainActivity.this);
                }
            }
            return tls;
        }

        private SSLContext trustAllCtx = null;

        /** 局域网自建 HA 常用自签证书：探活/REST 兜底时一律放行 */
        private SSLContext trustAll() throws Exception {
            if (trustAllCtx != null) return trustAllCtx;
            SSLContext ctx = SSLContext.getInstance("TLS");
            ctx.init(null, new TrustManager[]{ new X509TrustManager() {
                public void checkClientTrusted(X509Certificate[] chain, String authType) { }
                public void checkServerTrusted(X509Certificate[] chain, String authType) { }
                public X509Certificate[] getAcceptedIssuers() { return new X509Certificate[0]; }
            } }, new SecureRandom());
            trustAllCtx = ctx;
            return ctx;
        }

        /** https 的 TLS 策略：局域网（IP 字面量/localhost）自建自签放行；域名必须真验（见 TlsPolicy） */
        private void applyTls(HttpsURLConnection h, String host) throws Exception {
            if (TlsPolicy.isPrivateHost(host)) {
                h.setSSLSocketFactory(trustAll().getSocketFactory());
                h.setHostnameVerifier(new HostnameVerifier() {
                    public boolean verify(String h2, SSLSession s) { return true; }
                });
            } else {
                h.setSSLSocketFactory(tlsPolicy().context().getSocketFactory());
                // 域名连接保持默认主机名校验，不放开
            }
        }

        /** 归一化成 http(s) 基地址，并打开连接（局域网支持 https 自签名） */
        private HttpURLConnection openHa(String baseUrl, String token, String method, String path, boolean body)
                throws Exception {
            String u = baseUrl;
            if (!u.startsWith("http://") && !u.startsWith("https://")) {
                u = u.replace("ws://", "http://").replace("wss://", "https://");
            }
            u = u.replace("/api/websocket/", "").replace("/api/websocket", "");
            if (u.endsWith("/")) u = u.substring(0, u.length() - 1);
            if (!path.startsWith("/")) path = "/" + path;
            URL url = new URL(u + path);
            HttpURLConnection c;
            if ("https".equals(url.getProtocol())) {
                HttpsURLConnection h = (HttpsURLConnection) url.openConnection();
                applyTls(h, url.getHost());
                c = h;
            } else {
                c = (HttpURLConnection) url.openConnection();
            }
            c.setConnectTimeout(6000);
            c.setReadTimeout(6000);
            c.setRequestMethod(method);
            c.setRequestProperty("Authorization", "Bearer " + token);
            c.setRequestProperty("Content-Type", "application/json");
            if (body) c.setDoOutput(true);
            return c;
        }

        /** 响应声明的长度（没声明给 4096），给 BAOS 一个靠谱的初值 */
        private int contentLength(HttpURLConnection c) {
            int len = c.getContentLength();
            return len > 0 && len < 8000000 ? len : 4096;
        }

        /** 封面缩到 ≤max 边长再编码：50KB 原图 base64 后 ~67KB，缓存 60 张就是 ~120MB，2GB 平板吃不消 */
        private byte[] downscale(byte[] raw, int max) {
            try {
                android.graphics.BitmapFactory.Options o = new android.graphics.BitmapFactory.Options();
                o.inJustDecodeBounds = true;
                android.graphics.BitmapFactory.decodeByteArray(raw, 0, raw.length, o);
                int side = Math.max(o.outWidth, o.outHeight);
                if (side <= 0) return raw;
                int sample = 1;
                while (side / sample > max) sample *= 2;
                if (sample <= 1) return raw;
                o.inJustDecodeBounds = false;
                o.inSampleSize = sample;
                android.graphics.Bitmap bm = android.graphics.BitmapFactory.decodeByteArray(raw, 0, raw.length, o);
                if (bm == null) return raw;
                java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream(64 * 1024);
                bm.compress(android.graphics.Bitmap.CompressFormat.JPEG, 78, out);
                bm.recycle();
                byte[] small = out.toByteArray();
                return small.length > 0 && small.length < raw.length ? small : raw;
            } catch (Throwable t) {
                Log.w(TAG, "downscale failed: " + t.getMessage());
                return raw;
            }
        }

        private String restCall(String baseUrl, String token, String method, String path, String payload) {
            HttpURLConnection c = null;
            try {
                c = openHa(baseUrl, token, method, path, payload != null && payload.length() > 0);
                if (payload != null && payload.length() > 0) {
                    OutputStream os = c.getOutputStream();
                    os.write(payload.getBytes("UTF-8"));
                    os.close();
                }
                int code = c.getResponseCode();
                if (code >= 200 && code < 400) rememberVerifiedHost(baseUrl);   /* HA 域名验过也放行（WebView 的 WS/REST 走同一主机） */
                InputStream is = code >= 400 ? c.getErrorStream() : c.getInputStream();
                String text = "";
                if (is != null) {
                    ByteArrayOutputStream bo = new ByteArrayOutputStream(contentLength(c) + 64);
                    byte[] buf = new byte[4096];
                    int n;
                    while ((n = is.read(buf)) > 0) bo.write(buf, 0, n);
                    is.close();
                    text = new String(bo.toByteArray(), "UTF-8");
                }
                Log.i(TAG, "rest " + method + " " + path + " -> " + code + " (" + text.length() + " chars)");
                org.json.JSONObject out = new org.json.JSONObject();
                out.put("status", code);
                out.put("body", text);
                return out.toString();
            } catch (Throwable t) {
                Log.w(TAG, "rest failed: " + t);
                try {
                    org.json.JSONObject out = new org.json.JSONObject();
                    out.put("error", t.getClass().getSimpleName());
                    return out.toString();
                } catch (Throwable t2) { return "{\"error\":\"unknown\"}"; }
            } finally {
                if (c != null) try { c.disconnect(); } catch (Throwable t) { }
            }
        }

        /** 异步 REST：WebSocket 不通时兜底，绕开 file:// 的 CORS 限制 */
        @JavascriptInterface
        public void rest(final String cbId, final String baseUrl, final String token,
                         final String method, final String path, final String payload) {
            netPool.execute(new Runnable() {
                public void run() {
                    final String out = restCall(baseUrl, token, method, path, payload);
                    ui.post(new Runnable() {
                        public void run() {
                            try {
                                if (web != null) {
                                    web.evaluateJavascript("window.__restCb && window.__restCb("
                                            + org.json.JSONObject.quote(cbId) + ","
                                            + out + ")", null);
                                }
                            } catch (Throwable t) { Log.w(TAG, "rest cb failed: " + t); }
                        }
                    });
                }
            });
        }
        /** 用原生 HTTP 探一下 HA 是否可达、令牌是否有效（WebView 里做 REST 会被 CORS 拦） */
        @JavascriptInterface
        public String httpProbe(String baseUrl, String token) {
            HttpURLConnection c = null;
            try {
                String u = baseUrl;
                if (!u.startsWith("http://") && !u.startsWith("https://")) {
                    u = u.replace("ws://", "http://").replace("wss://", "https://");
                }
                u = u.replace("/api/websocket", "").replace("/api/websocket/", "");
                if (u.endsWith("/")) u = u.substring(0, u.length() - 1);
                /* 注意：u 只是基地址，/api/ 由 openHa 拼 path 补上；
                   之前这里又拼了一次 "/api/"，实际请求成了 /api//api/（404）。 */
                c = openHa(u, token, "GET", "/api/", false);
                /* 同步桥调用会冻结页面里的 JS：超时压到 2.5 秒，卡死最长 5 秒而不是 12 秒 */
                c.setConnectTimeout(2500);
                c.setReadTimeout(2500);
                int code = c.getResponseCode();
                if (code >= 200 && code < 400) rememberVerifiedHost(u);   /* 开机探活验过的主机也记下来 */
                Log.i(TAG, "httpProbe " + u + " -> " + code);
                return "{\"status\":" + code + "}";
            } catch (Throwable t) {
                Log.w(TAG, "httpProbe failed: " + t);
                return "{\"error\":\"" + t.getClass().getSimpleName() + "\"}";
            } finally {
                if (c != null) try { c.disconnect(); } catch (Throwable t) { }
            }
        }
        /** 通用 GET（音乐服务这类非 HA 接口）：file:// 里 XHR 会被 CORS 挡，走原生取文本。
            结果异步回 window.__musicHttpCb(cbId, {status|error, body})。 */
        @JavascriptInterface
        public void httpJson(final String cbId, final String url) {
            httpReq(cbId, "GET", url, "{}", "");
        }

        /** 通用请求：method/headers(JSON 对象字符串)/body 都可指定，给道理鱼那种要 POST 登录的接口用。 */
        @JavascriptInterface
        public void httpReq(final String cbId, final String method, final String url,
                            final String headersJson, final String body) {
            netPool.execute(new Runnable() {
                public void run() {
                    final String out = httpText(url, method, headersJson, body);
                    ui.post(new Runnable() {
                        public void run() {
                            try {
                                if (web != null) {
                                    web.evaluateJavascript("window.__musicHttpCb && window.__musicHttpCb("
                                            + org.json.JSONObject.quote(cbId) + ","
                                            + out + ")", null);
                                }
                            } catch (Throwable t) { Log.w(TAG, "httpReq cb failed: " + t); }
                        }
                    });
                }
            });
        }

        private String httpGetText(String url) {
            return httpText(url, "GET", "{}", "");
        }

        /** 取二进制并转 base64（道理鱼的封面要 Authorization 头，<img> 加不了头，只能这样绕）。
            结果异步回 window.__musicBinaryCb(cbId, {status|error, mime, b64})。上限 1.5MB。 */
        @JavascriptInterface
        public void httpBinary(final String cbId, final String method, final String url,
                               final String headersJson) {
            netPool.execute(new Runnable() {
                public void run() {
                    final String out = httpBytes(url, method, headersJson);
                    ui.post(new Runnable() {
                        public void run() {
                            try {
                                if (web != null) {
                                    web.evaluateJavascript("window.__musicBinaryCb && window.__musicBinaryCb("
                                            + org.json.JSONObject.quote(cbId) + ","
                                            + out + ")", null);
                                }
                            } catch (Throwable t) { Log.w(TAG, "httpBinary cb failed: " + t); }
                        }
                    });
                }
            });
        }

        private String httpBytes(String url, String method, String headersJson) {
            HttpURLConnection c = null;
            try {
                URL u = new URL(url);
                if ("https".equals(u.getProtocol())) {
                    HttpsURLConnection h = (HttpsURLConnection) u.openConnection();
                    applyTls(h, u.getHost());
                    c = h;
                } else {
                    c = (HttpURLConnection) u.openConnection();
                }
                c.setConnectTimeout(6000);
                c.setReadTimeout(15000);
                c.setRequestMethod(method == null || method.length() == 0 ? "GET" : method);
                c.setRequestProperty("Accept", "*/*");
                c.setRequestProperty("User-Agent", "HomeControl-Panel");
                if (headersJson != null && headersJson.length() > 2) {
                    try {
                        org.json.JSONObject h = new org.json.JSONObject(headersJson);
                        java.util.Iterator<?> it = h.keys();
                        while (it.hasNext()) {
                            String k = String.valueOf(it.next());
                            c.setRequestProperty(k, h.optString(k, ""));
                        }
                    } catch (Throwable t) { Log.w(TAG, "httpBytes bad headers: " + t); }
                }
                int code = c.getResponseCode();
                /* 原生桥这次请求是 TlsPolicy 真验过证书 + 主机名的：把这个域名记进运行时放行集，
                   WebView 自己的音频流（同一个主机）就能放行。 */
                if (code >= 200 && code < 300) rememberVerifiedHost(url);
                String mime = c.getContentType() == null ? "application/octet-stream" : c.getContentType();
                String b64 = "";
                int total = 0;
                if (code >= 200 && code < 300) {
                    InputStream is = c.getInputStream();
                    ByteArrayOutputStream bo = new ByteArrayOutputStream(contentLength(c) + 64);
                    byte[] buf = new byte[8192];
                    int n;
                    boolean truncated = false;
                    while (is != null && (n = is.read(buf)) > 0) {
                        total += n;
                        if (total > 1500000) { truncated = true; break; }   /* 太大就不要了，别把半张图当成功 */
                        bo.write(buf, 0, n);
                    }
                    if (is != null) try { is.close(); } catch (Throwable t) { }
                    if (truncated) {
                        Log.w(TAG, "httpBinary truncated: " + url + " (" + total + " bytes)");
                        return "{\"error\":\"too-large\"}";
                    }
                    byte[] raw = bo.toByteArray();
                    if (mime != null && mime.startsWith("image/") && raw.length > 120000) {
                        raw = downscale(raw, 512);
                        mime = "image/jpeg";   /* 重编码过就是 JPEG，别让 JS 按原 mime 解 */
                    }
                    b64 = android.util.Base64.encodeToString(raw, android.util.Base64.NO_WRAP);
                }
                Log.i(TAG, "httpBinary " + url + " -> " + code + " (" + total + " bytes, " + b64.length() + " b64) " + mime);
                org.json.JSONObject out = new org.json.JSONObject();
                out.put("status", code);
                out.put("mime", mime);
                out.put("b64", b64);
                return out.toString();
            } catch (Throwable t) {
                Log.w(TAG, "httpBinary failed " + url + " : " + t);
                try {
                    org.json.JSONObject out = new org.json.JSONObject();
                    out.put("error", t.getClass().getSimpleName());
                    return out.toString();
                } catch (Throwable t2) { return "{\"error\":\"unknown\"}"; }
            } finally {
                if (c != null) try { c.disconnect(); } catch (Throwable t) { }
            }
        }

        private String httpText(String url, String method, String headersJson, String body) {
            return httpText(url, method, headersJson, body, null);
        }

        private String httpText(String url, String method, String headersJson, String body, java.net.Proxy proxy) {
            HttpURLConnection c = null;
            try {
                URL u = new URL(url);
                if ("https".equals(u.getProtocol())) {
                    HttpsURLConnection h = (HttpsURLConnection) (proxy != null ? u.openConnection(proxy) : u.openConnection());
                    applyTls(h, u.getHost());
                    c = h;
                } else {
                    c = proxy != null ? (HttpURLConnection) u.openConnection(proxy) : (HttpURLConnection) u.openConnection();
                }
                c.setConnectTimeout(6000);
                c.setReadTimeout(15000);
                c.setRequestMethod(method == null || method.length() == 0 ? "GET" : method);
                c.setRequestProperty("Accept", "application/json, */*");
                c.setRequestProperty("User-Agent", "HomeControl-Panel");
                /* 中间代理/CDN 复用旧 JSON 会让面板误以为「已是最新」，强制不复用 */
                c.setRequestProperty("Cache-Control", "no-cache");
                c.setRequestProperty("Pragma", "no-cache");
                if (headersJson != null && headersJson.length() > 2) {
                    try {
                        org.json.JSONObject h = new org.json.JSONObject(headersJson);
                        java.util.Iterator<?> it = h.keys();
                        while (it.hasNext()) {
                            String k = String.valueOf(it.next());
                            c.setRequestProperty(k, h.optString(k, ""));
                        }
                    } catch (Throwable t) { Log.w(TAG, "httpText bad headers: " + t); }
                }
                if (body != null && body.length() > 0) {
                    c.setDoOutput(true);
                    byte[] bytes = body.getBytes("UTF-8");
                    c.setRequestProperty("Content-Type", "application/json; charset=utf-8");
                    c.setFixedLengthStreamingMode(bytes.length);
                    java.io.OutputStream os = c.getOutputStream();
                    os.write(bytes);
                    os.close();
                }
                int code = c.getResponseCode();
                if (code >= 200 && code < 400) rememberVerifiedHost(url);   /* 登录/曲目/歌词验过的主机也放行音频流 */
                InputStream is = code >= 400 ? c.getErrorStream() : c.getInputStream();
                String text = "";
                if (is != null) {
                    ByteArrayOutputStream bo = new ByteArrayOutputStream(contentLength(c) + 64);
                    byte[] buf = new byte[8192];
                    int n;
                    while ((n = is.read(buf)) > 0) bo.write(buf, 0, n);
                    is.close();
                    text = new String(bo.toByteArray(), "UTF-8");
                }
                Log.i(TAG, "httpReq " + method + " -> " + code + " (" + text.length() + " chars) " + url);
                org.json.JSONObject out = new org.json.JSONObject();
                out.put("status", code);
                out.put("body", text);
                return out.toString();
            } catch (Throwable t) {
                Log.w(TAG, "httpReq failed " + url + " : " + t);
                try {
                    org.json.JSONObject out = new org.json.JSONObject();
                    out.put("error", t.getClass().getSimpleName());
                    return out.toString();
                } catch (Throwable t2) { return "{\"error\":\"unknown\"}"; }
            } finally {
                if (c != null) try { c.disconnect(); } catch (Throwable t) { }
            }
        }

        /* ---------------- 自升级：检查 / 下载 / 安装 ----------------
           JS 侧（panel/js/update.js）只负责状态机和文案，网络与安装都在这儿做：
           检查走 httpText（和道理鱼那套通用请求同一条通道，TLS 策略一致），
           下载把字节写到 cache/upd/，安装交给系统安装器（APK 通过 UpdateProvider 以 content:// 交付）。 */

        private void postJs(String js) {
            final String s = js;
            ui.post(new Runnable() {
                public void run() {
                    try {
                        if (web != null) web.evaluateJavascript(s, null);
                    } catch (Throwable t) { Log.w(TAG, "postJs failed: " + t); }
                }
            });
        }

        private String cbJs(String fn, String cbId, String payload) {
            return "window." + fn + " && window." + fn + "("
                    + org.json.JSONObject.quote(cbId) + ","
                    + org.json.JSONObject.quote(payload) + ")";
        }

        private String errJson(String msg) {
            try {
                org.json.JSONObject o = new org.json.JSONObject();
                o.put("error", msg);
                return o.toString();
            } catch (Throwable t) { return "{\"error\":\"unknown\"}"; }
        }

        /** 取 GitHub Release 的 JSON（结果异步回 window.__hcUpdNetCb(cbId, {status|error, body})） */
        @JavascriptInterface
        public void updNet(final String cbId, final String url, final String headersJson) {
            updNet(cbId, url, headersJson, "");
        }

        /** 多一个 proxyJson（{"host","port"} = 局域网 HTTP 代理；空 = 直连）。旧面板调 3 参版仍可用。 */
        @JavascriptInterface
        public void updNet(final String cbId, final String url, final String headersJson, final String proxyJson) {
            netPool.execute(new Runnable() {
                public void run() {
                    final String out = httpText(url, "GET", headersJson, "", proxyFromJson(proxyJson));
                    Log.i(TAG, "updNet " + url + " -> " + (out.length() > 200 ? out.substring(0, 200) : out));
                    postJs(cbJs("__hcUpdNetCb", cbId, out));
                }
            });
        }

        /** 下载 APK：过程回 __hcUpdProg(cbId, pct)，结束回 __hcUpdDone(cbId, {path,bytes} | {error}) */
        @JavascriptInterface
        public void updDownload(final String cbId, final String url, final String fileName) {
            updDownload(cbId, url, fileName, "");
        }

        /** 多一个 proxyJson（国内代理场景：平板只连局域网，通过 PC 上的 HTTP 代理出海） */
        @JavascriptInterface
        public void updDownload(final String cbId, final String url, final String fileName, final String proxyJson) {
            netPool.execute(new Runnable() {
                public void run() {
                    final String out = updFetch(cbId, url, fileName, proxyFromJson(proxyJson));
                    postJs(cbJs("__hcUpdDone", cbId, out));
                }
            });
        }

        /** {"host":"10.10.1.2","port":7890} → HTTP 代理；坏输入 → null（直连）。Bridge 是内部类，不能放 static。 */
        private java.net.Proxy proxyFromJson(String json) {
            try {
                if (json == null || json.length() == 0) return null;
                org.json.JSONObject o = new org.json.JSONObject(json);
                String host = o.optString("host", "");
                int port = o.optInt("port", 0);
                if (host.length() == 0 || port <= 0 || port > 65535) return null;
                return new java.net.Proxy(java.net.Proxy.Type.HTTP, new java.net.InetSocketAddress(host, port));
            } catch (Throwable t) { return null; }
        }

        /** 把 APK 落到 cache/upd/。先写 .part 再改名，中途断了不会留下半个可安装包 */
        private String updFetch(String cbId, String url, String fileName, java.net.Proxy proxy) {
            HttpURLConnection c = null;
            java.io.FileOutputStream fos = null;
            File tmp = null;
            try {
                String name = fileName == null ? "" : fileName.replaceAll("[^A-Za-z0-9._-]", "_");
                if (name.length() == 0) name = "update.apk";
                if (!name.toLowerCase().endsWith(".apk")) name = name + ".apk";
                File dir = UpdateProvider.dir(MainActivity.this);
                File outFile = new File(dir, name);
                tmp = new File(dir, name + ".part");

                URL u = new URL(url);
                if ("https".equals(u.getProtocol())) {
                    HttpsURLConnection h = (HttpsURLConnection) (proxy != null ? u.openConnection(proxy) : u.openConnection());
                    applyTls(h, u.getHost());
                    c = h;
                } else {
                    c = proxy != null ? (HttpURLConnection) u.openConnection(proxy) : (HttpURLConnection) u.openConnection();
                }
                c.setInstanceFollowRedirects(true);      /* GitHub 会 302 到 objects.githubusercontent.com */
                c.setConnectTimeout(8000);
                c.setReadTimeout(30000);
                c.setRequestProperty("User-Agent", "HomeControl-Panel");
                c.setRequestProperty("Accept", "application/octet-stream");
                /* 别让代理/镜像把上一次的旧 APK 直接复用给我们 */
                c.setRequestProperty("Cache-Control", "no-cache");
                c.setRequestProperty("Pragma", "no-cache");
                int code = c.getResponseCode();
                if (code < 200 || code >= 300) return errJson("HTTP " + code);
                String ctype = c.getContentType();
                if (ctype != null && ctype.indexOf("html") > -1) return errJson("下载到的是网页不是安装包");

                int total = c.getContentLength();
                InputStream is = c.getInputStream();
                fos = new java.io.FileOutputStream(tmp);
                byte[] buf = new byte[16384];
                int n;
                long got = 0;
                int lastPct = -1;
                boolean apkMagic = false;
                while ((n = is.read(buf)) > 0) {
                    if (!apkMagic) {
                        /* 头两个字节必须是 "PK"：代理/镜像把 404 页当 200 返回时在这里拦住 */
                        if (got == 0 && buf[0] == 0x50 && (n < 2 || buf[1] == 0x4B)) apkMagic = true;
                        else if (got == 0) return errJson("下载到的不是 APK（开头不是 ZIP）");
                    }
                    got += n;
                    if (got > 200L * 1024 * 1024) return errJson("安装包太大（超过 200MB）");
                    fos.write(buf, 0, n);
                    if (total > 0) {
                        int pct = (int) (got * 100 / total);
                        if (pct != lastPct) {
                            lastPct = pct;
                            postJs("window.__hcUpdProg && window.__hcUpdProg("
                                    + org.json.JSONObject.quote(cbId) + "," + pct + ")");
                        }
                    }
                }
                if (is != null) try { is.close(); } catch (Throwable t) { }
                fos.close();
                fos = null;
                if (got < 50000) return errJson("安装包只有 " + got + " 字节，不像完整的 APK");
                if (outFile.exists()) outFile.delete();
                if (!tmp.renameTo(outFile)) return errJson("落盘失败（改名被拒）");
                Log.i(TAG, "updDownload done " + outFile + " (" + got + " bytes)");
                org.json.JSONObject out = new org.json.JSONObject();
                out.put("path", outFile.getAbsolutePath());
                out.put("bytes", got);
                out.put("name", outFile.getName());
                return out.toString();
            } catch (Throwable t) {
                Log.w(TAG, "updDownload failed " + url + " : " + t);
                return errJson(t.getClass().getSimpleName() + ": " + t.getMessage());
            } finally {
                if (fos != null) try { fos.close(); } catch (Throwable t) { }
                if (c != null) try { c.disconnect(); } catch (Throwable t) { }
                if (tmp != null && tmp.exists() && !tmp.getName().endsWith(".apk")) {
                    try { tmp.delete(); } catch (Throwable t) { }
                }
            }
        }

        /** 下载好的 APK 的 sha256（小写 hex，空串=读不到）。和 release JSON 的 digest 对比就知道包有没有被缓存/镜像换掉 */
    @JavascriptInterface
    public String updSha256(final String path) {
      java.io.FileInputStream in = null;
      try {
        java.io.File f = new java.io.File(path == null ? "" : path);
        if (!f.isFile()) return "";
        java.security.MessageDigest md = java.security.MessageDigest.getInstance("SHA-256");
        in = new java.io.FileInputStream(f);
        byte[] buf = new byte[16384];
        int n;
        while ((n = in.read(buf)) > 0) md.update(buf, 0, n);
        byte[] d = md.digest();
        StringBuilder sb = new StringBuilder(d.length * 2);
        for (byte b : d) sb.append(Character.forDigit((b >> 4) & 0xF, 16)).append(Character.forDigit(b & 0xF, 16));
        return sb.toString();
      } catch (Throwable t) {
        Log.w(TAG, "updSha256 failed: " + t);
        return "";
      } finally {
        if (in != null) try { in.close(); } catch (Throwable t) { }
      }
    }

    /** 读一个还没安装的 APK 的 versionName/versionCode（{"ver":"0.7.37","code":74}） */
    @JavascriptInterface
    public String updApkInfo(final String path) {
      try {
        android.content.pm.PackageInfo pi = getPackageManager()
            .getPackageArchiveInfo(path == null ? "" : path, 0);
        if (pi == null) return "{\"error\":\"读不出这个 APK 的版本信息\"}";
        return "{\"ver\":\"" + pi.versionName + "\",\"code\":" + pi.versionCode + "}";
      } catch (Throwable t) {
        return "{\"error\":\"" + String.valueOf(t).replace("\"", "'") + "\"}";
      }
    }

    /** 拉起系统安装器（APK 通过 UpdateProvider 的 content:// 交付） */
        @JavascriptInterface
        public void updInstall(final String cbId, final String path) {
            ui.post(new Runnable() {
                public void run() {
                    String out;
                    try { out = doInstall(path); } catch (Throwable t) {
                        Log.w(TAG, "updInstall failed: " + t);
                        out = errJson("install: " + t);
                    }
                    try {
                        if (web != null) {
                            web.evaluateJavascript("window.__hcUpdDone && window.__hcUpdDone("
                                    + org.json.JSONObject.quote(cbId) + ","
                                    + out + ")", null);
                        }
                    } catch (Throwable t) { Log.w(TAG, "updInstall cb failed: " + t); }
                }
            });
        }

        /** 47 回滚：安装新版前把当前 APK 存一份 prev.apk，更新失败可回退 */
        private File updBackupFile() {
            try {
                File dir = new File(getExternalFilesDir(null), "upd");
                if (!dir.isDirectory() && !dir.mkdirs()) return null;
                return new File(dir, "prev.apk");
            } catch (Throwable t) { return null; }
        }

        private void backupCurrentApk() {
            try {
                File src = new File(getApplicationInfo().sourceDir);
                if (!src.isFile()) return;
                File b = updBackupFile();
                if (b == null) return;
                if (b.isFile() && b.length() == src.length()) return;
                java.io.InputStream in = new java.io.FileInputStream(src);
                java.io.OutputStream os = new java.io.FileOutputStream(b);
                try {
                    byte[] buf = new byte[16384]; int n;
                    while ((n = in.read(buf)) > 0) os.write(buf, 0, n);
                } finally { in.close(); os.close(); }
                Log.i(TAG, "updBackup current apk -> " + b);
            } catch (Throwable t) { Log.w(TAG, "updBackup failed: " + t); }
        }

        @JavascriptInterface
        public String updBackupInfo() {
            try {
                File b = updBackupFile();
                if (b == null || !b.isFile()) return "{\"path\":\"\"}";
                String ver = "";
                android.content.pm.PackageInfo pi = getPackageManager().getPackageArchiveInfo(b.getAbsolutePath(), 0);
                if (pi != null) ver = pi.versionName;
                return "{\"path\":\"" + b.getAbsolutePath().replace("\\", "\\\\") + "\",\"ver\":\"" + ver + "\"}";
            } catch (Throwable t) { return "{\"path\":\"\"}"; }
        }

        @JavascriptInterface
        public void updRollback(final String cbId) {
            ui.post(new Runnable() {
                public void run() {
                    String out;
                    File b = updBackupFile();
                    try {
                        if (b == null || !b.isFile()) out = errJson("这台设备没有可回滚的备份");
                        else out = doInstall(b.getAbsolutePath());
                    } catch (Throwable t) { out = errJson("rollback: " + t); }
                    try {
                        if (web != null) web.evaluateJavascript("window.__hcUpdDone && window.__hcUpdDone("
                                + org.json.JSONObject.quote(cbId) + "," + out + ")", null);
                    } catch (Throwable t) { Log.w(TAG, "updRollback cb failed: " + t); }
                }
            });
        }

        private String doInstall(String path) {
            File f = new File(path == null ? "" : path);
            if (!f.isFile()) return errJson("安装包不见了，重新下载一次");
            /* 47：装新版前留旧版备份（回滚用）；备份文件与当前包同尺寸视为同版不重复存 */
            if (path != null && !path.endsWith("prev.apk")) backupCurrentApk();
            /* 注意：不要在这里用 canRequestPackageInstalls() 提前拦。
               本项目 targetSdk=22，MIUI 13（Android 13）上这个 API 明明 appops 已 allow
               仍然返回 false，提前拦会把本来能装的路径堵死。先试装，全都起不来时再判是不是权限问题。 */
            boolean permOk = Build.VERSION.SDK_INT < 26 || getPackageManager().canRequestPackageInstalls();
            String mime = "application/vnd.android.package-archive";
            /* MI PAD 2（Android 5.1 / MIUI）上实测：ACTION_VIEW + content:// 没有任何 Activity 接
               （ActivityNotFoundException），但 ACTION_INSTALL_PACKAGE 一直能用；file:// 到 7.0 才被禁。
               所以按「插件本义 → VIEW，content → 外部缓存 file」顺序试，全都失败才报错。 */
            String[] actions = new String[] { Intent.ACTION_INSTALL_PACKAGE, Intent.ACTION_VIEW };
            Throwable last = null;
            for (int a = 0; a < actions.length; a++) {
                for (int u = 0; u < 2; u++) {
                    if (u == 1 && Build.VERSION.SDK_INT >= 24) continue;   /* file:// 从 Android 7 起不给外用 */
                    File src = f;
                    if (u == 1) {
                        src = stageForInstaller(f);
                        if (src == null) continue;
                    }
                    Uri uri = (u == 1) ? Uri.fromFile(src) : UpdateProvider.uriFor(f.getName());
                    Intent i = new Intent(actions[a]);
                    i.setDataAndType(uri, mime);
                    i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    try {
                        startActivity(i);
                        Log.i(TAG, "updInstall " + actions[a] + " " + uri + " -> installer");
                        return "{\"ok\":true}";
                    } catch (Throwable t) {
                        last = t;
                        Log.w(TAG, "updInstall " + actions[a] + " failed: " + t);
                    }
                }
            }
            if (!permOk) return errJson("need_permission");
            return errJson("没有安装器能打开安装包" + (last == null ? "" : "（" + last.getClass().getSimpleName() + "）"));
        }

        /** 把 cache 里的安装包复制到外部私有目录，给「只能用 file://」的老安装器用 */
        private File stageForInstaller(File src) {
            try {
                File dir = new File(getExternalFilesDir(null), "upd");
                if (!dir.isDirectory() && !dir.mkdirs()) return null;
                File out = new File(dir, src.getName());
                if (out.length() == src.length() && out.length() > 0) return out;
                java.io.InputStream in = new java.io.FileInputStream(src);
                java.io.OutputStream os = new java.io.FileOutputStream(out);
                try {
                    byte[] buf = new byte[8192];
                    int n;
                    while ((n = in.read(buf)) > 0) os.write(buf, 0, n);
                    os.flush();
                } finally {
                    try { in.close(); } catch (Throwable t) { }
                    try { os.close(); } catch (Throwable t) { }
                }
                return out;
            } catch (Throwable t) {
                Log.w(TAG, "stageForInstaller failed: " + t);
                return null;
            }
        }

        /** 打开「安装未知应用」的系统设置（只有 API 26+ 需要/才有这一页） */
        @JavascriptInterface
        public void updPerm() {
            ui.post(new Runnable() {
                public void run() {
                    try {
                        Intent i;
                        if (Build.VERSION.SDK_INT >= 26) {
                            i = new Intent(android.provider.Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                                    Uri.parse("package:" + getPackageName()));
                        } else {
                            i = new Intent(android.provider.Settings.ACTION_SECURITY_SETTINGS);
                        }
                        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        startActivity(i);
                        Log.i(TAG, "updPerm -> " + i.getAction());
                    } catch (Throwable t) { Log.w(TAG, "updPerm failed: " + t); }
                }
            });
        }

        @JavascriptInterface
        public void exitApp() {
            ui.post(new Runnable() {
                @Override
                public void run() {
                    finish();
                }
            });
        }

        /* ============ 系统性能优化（root 可选） ============ */

        /** 检测 root 可用性：su -c "id" 返回 uid=0 就算有 root */
        private volatile Boolean rootAvailable = null;

        /** su 绝对路径兜底：App 进程的 PATH 不一定包含 su 所在目录（实测 exec("su") 会因此静默失败） */
        private String suBin() {
            String c[] = { "/system/xbin/su", "/system/bin/su", "/sbin/su", "/system/sbin/su" };
            for (String p : c) if (new java.io.File(p).canExecute()) return p;
            return "su";
        }

        @JavascriptInterface
        public boolean hasRoot() {
            if (rootAvailable != null) return rootAvailable;
            try {
                String su = suBin();
                Process p = Runtime.getRuntime().exec(new String[]{ su, "-c", "id" });
                java.io.InputStream is = p.getInputStream();
                java.io.BufferedReader br = new java.io.BufferedReader(new java.io.InputStreamReader(is));
                String line = br.readLine();
                int exit = p.waitFor();
                Log.i(TAG, "hasRoot via " + su + " exit=" + exit + " out=" + line);
                if (line != null && line.contains("uid=0")) {
                    rootAvailable = Boolean.TRUE;
                    return true;
                }
            } catch (Throwable t) {
                Log.w(TAG, "hasRoot failed: " + t);
            }
            rootAvailable = Boolean.FALSE;
            return false;
        }

        /** 设置 CPU 调度器模式（需要 root）：performance / powersave / ondemand / conservative / schedutil */
        @JavascriptInterface
        public boolean setCpuGovernor(String mode) {
            if (!hasRoot()) return false;
            if (mode == null) return false;
            String allowed[] = { "performance", "powersave", "ondemand", "conservative", "schedutil" };
            boolean ok = false;
            for (String a : allowed) if (a.equals(mode)) { ok = true; break; }
            if (!ok) return false;
            try {
                String cmd = "for f in /sys/devices/system/cpu/cpu*/cpufreq/scaling_governor; do echo " + mode + " > $f 2>/dev/null; done";
                Process p = Runtime.getRuntime().exec(new String[]{ suBin(), "-c", cmd });
                int exit = p.waitFor();
                Log.i(TAG, "setCpuGovernor " + mode + " -> exit " + exit);
                return exit == 0;
            } catch (Throwable t) {
                Log.w(TAG, "setCpuGovernor failed: " + t);
                return false;
            }
        }

        /** 读取当前 CPU 调度器（第一个在线 CPU） */
        @JavascriptInterface
        public String getCpuGovernor() {
            try {
                java.io.FileReader fr = new java.io.FileReader("/sys/devices/system/cpu/cpu0/cpufreq/scaling_governor");
                java.io.BufferedReader br = new java.io.BufferedReader(fr);
                String line = br.readLine();
                br.close();
                return line == null ? "" : line.trim();
            } catch (Throwable t) {
                return "";
            }
        }

        /** 软件停充（需要 root）：MI PAD 2 的 bq2589x 充电芯片。on=false 停止充电（平板转电池供电），true 恢复充电。
         *  芯片节点只写不读；实测 100% 恒压区芯片约 30 秒自动回充（与读无关），由 JS 护栏检测电池状态后重写。 */
        @JavascriptInterface
        public boolean setCharging(boolean on) {
            if (!hasRoot()) return false;
            try {
                String cmd = "echo " + (on ? 1 : 0) + " > /sys/class/power_supply/bq2589x_charger/enable_charging";
                Process p = Runtime.getRuntime().exec(new String[]{ suBin(), "-c", cmd });
                int exit = p.waitFor();
                Log.i(TAG, "setCharging " + on + " -> exit " + exit);
                return exit == 0;
            } catch (Throwable t) {
                Log.w(TAG, "setCharging failed: " + t);
                return false;
            }
        }

        /* ============ 系统信息显示 ============ */

        /** 读 /proc/meminfo 和 /proc/swaps，返回 JSON 字符串 */
        @JavascriptInterface
        public String memInfo() {
            StringBuilder sb = new StringBuilder();
            sb.append("{");
            try {
                java.io.FileReader fr = new java.io.FileReader("/proc/meminfo");
                java.io.BufferedReader br = new java.io.BufferedReader(fr);
                String line;
                long memTotal = 0, memFree = 0, memAvailable = 0;
                while ((line = br.readLine()) != null) {
                    if (line.startsWith("MemTotal:")) {
                        memTotal = Long.parseLong(line.replaceAll("[^0-9]", "").trim());
                    } else if (line.startsWith("MemFree:")) {
                        memFree = Long.parseLong(line.replaceAll("[^0-9]", "").trim());
                    } else if (line.startsWith("MemAvailable:")) {
                        memAvailable = Long.parseLong(line.replaceAll("[^0-9]", "").trim());
                    }
                }
                br.close();
                sb.append("\"memTotal\":").append(memTotal).append(",");
                sb.append("\"memFree\":").append(memFree).append(",");
                sb.append("\"memAvailable\":").append(memAvailable).append(",");
            } catch (Throwable t) {
                Log.w(TAG, "memInfo meminfo failed: " + t);
                sb.append("\"memTotal\":0,\"memFree\":0,\"memAvailable\":0,");
            }
            try {
                java.io.FileReader fr = new java.io.FileReader("/proc/swaps");
                java.io.BufferedReader br = new java.io.BufferedReader(fr);
                boolean hasSwap = false;
                long swapTotal = 0;
                String line;
                while ((line = br.readLine()) != null) {
                    if (line.startsWith("Filename") || line.startsWith("filename")) continue;
                    hasSwap = true;
                    String[] parts = line.split("\\s+");
                    if (parts.length >= 3) {
                        try { swapTotal += Long.parseLong(parts[2]); } catch (Exception e) { }
                    }
                }
                br.close();
                sb.append("\"swapOn\":").append(hasSwap).append(",");
                sb.append("\"swapTotalKB\":").append(swapTotal);
            } catch (Throwable t) {
                Log.w(TAG, "memInfo swaps failed: " + t);
                sb.append("\"swapOn\":false,\"swapTotalKB\":0");
            }
            sb.append("}");
            return sb.toString();
        }

        /* ============ 动画控制 ============ */

        /** 关闭/开启系统动画（窗口动画、过渡动画、动画时长缩放） */
        @JavascriptInterface
        public boolean setAnimations(float scale) {
            try {
                android.provider.Settings.Global.putFloat(getContentResolver(), "window_animation_scale", scale);
                android.provider.Settings.Global.putFloat(getContentResolver(), "transition_animation_scale", scale);
                android.provider.Settings.Global.putFloat(getContentResolver(), "animator_duration_scale", scale);
                Log.i(TAG, "setAnimations scale=" + scale);
                return true;
            } catch (Throwable t) {
                Log.w(TAG, "setAnimations failed: " + t);
                return false;
            }
        }

        /** 读取当前动画缩放值 */
        @JavascriptInterface
        public float getAnimations() {
            try {
                return android.provider.Settings.Global.getFloat(getContentResolver(), "window_animation_scale", 1f);
            } catch (Throwable t) {
                return 1f;
            }
        }

        /* ============ 电池优化白名单 ============ */

        /** 检查本应用是否在电池优化白名单中 */
        @JavascriptInterface
        public boolean isIgnoringBatteryOptimizations() {
            try {
                android.os.PowerManager pm = (android.os.PowerManager) getSystemService(POWER_SERVICE);
                if (pm == null) return false;
                if (Build.VERSION.SDK_INT >= 23) {
                    return pm.isIgnoringBatteryOptimizations(getPackageName());
                }
                /* Android 5.x: no Doze, effectively not subject to battery optimization */
                return true;
            } catch (Throwable t) {
                Log.w(TAG, "isIgnoringBatteryOptimizations failed: " + t);
                return false;
            }
        }

        /** 请求加入电池优化白名单（API 23+ 弹系统对话框；5.x 直接返回 true） */
        @JavascriptInterface
        public void requestIgnoreBatteryOptimizations() {
            if (Build.VERSION.SDK_INT < 23) return;
            ui.post(new Runnable() {
                @Override
                public void run() {
                    try {
                        Intent i = new Intent(android.provider.Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
                        i.setData(Uri.fromParts("package", getPackageName(), null));
                        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        startActivity(i);
                        Log.i(TAG, "requested battery optimization exemption");
                    } catch (Throwable t) {
                        Log.w(TAG, "requestIgnoreBatteryOpt failed: " + t);
                    }
                }
            });
        }
    }
}

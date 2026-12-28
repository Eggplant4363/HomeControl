package com.homecontrol.panel;

import android.content.Intent;
import android.content.SharedPreferences;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Build;
import android.util.Log;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.SecureRandom;
import java.security.cert.X509Certificate;

import javax.net.ssl.HostnameVerifier;
import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLSession;
import javax.net.ssl.TrustManager;
import javax.net.ssl.X509TrustManager;

/** exposed to the panel as window.AndroidBridge */
class Bridge {
    /** 构造传入的外层 Activity 引用（替代原内部类的 this$0），外部成员一律经它访问 */
    private final MainActivity act;

    Bridge(MainActivity act) {
        this.act = act;
    }

    /* 下面三个常量原为 MainActivity 的 private static，这里用别名保持调用点原样 */
    private static final String TAG = MainActivity.TAG;
    private static final String PREFS = MainActivity.PREFS;
    private static final String KEY_URL = MainActivity.KEY_URL;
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
        act.lastBeat = System.currentTimeMillis();
        act.everBeat = true;
        if (act.retryCount > 0) act.retryCount = 0;
    }

    /** 系统媒体音量的比例 0..1（拿不到返回 -1，前端自己退回） */
    @JavascriptInterface
    public float getVolume() {
        AudioManager am = (AudioManager) act.getSystemService(act.AUDIO_SERVICE);
        if (am == null) return -1f;
        int max = am.getStreamMaxVolume(AudioManager.STREAM_MUSIC);
        if (max <= 0) return -1f;
        return am.getStreamVolume(AudioManager.STREAM_MUSIC) / (float) max;
    }

    /** 直接拧系统媒体音量；flag 0 = 不弹系统的音量条 */
    @JavascriptInterface
    public void setVolume(float v) {
        AudioManager am = (AudioManager) act.getSystemService(act.AUDIO_SERVICE);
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
        MqttClient m = act.mqtt;
        return m != null && m.publish(topic, payload, "1".equals(retain) || "true".equals(retain));
    }

    /** 弹层保存 mqtt.json 后重启客户端；返回当前状态 JSON */
    @JavascriptInterface
    public String mqttRestart(String cfgJson) {
        act.restartMqtt(cfgJson);
        MqttClient m = act.mqtt;
        return m == null ? "{\"state\":\"off\"}" : m.status();
    }

    @JavascriptInterface
    public String mqttState() {
        MqttClient m = act.mqtt;
        return m == null ? "{\"state\":\"off\"}" : m.status();
    }

    @JavascriptInterface
    public void reload() {
        act.ui.post(new Runnable() {
            @Override
            public void run() {
                act.retryCount = 0;
                act.loadPanel();
            }
        });
    }

    String appVersion() {
        try {
            return act.getPackageManager().getPackageInfo(act.getPackageName(), 0).versionName;
        } catch (Throwable t) { return "?"; }
    }

    /** versionCode：面板拿它判断「下载到的包是不是真的比我现在新」 */
    long appVersionCode() {
        try {
            return act.getPackageManager().getPackageInfo(act.getPackageName(), 0).versionCode;
        } catch (Throwable t) { return 0L; }
    }

    @JavascriptInterface
    public String info() {
        String ua = "";
        try {
            ua = WebSettings.getDefaultUserAgent(act);
        } catch (Throwable t) { }
        ua = ua.replace("\\", "/").replace("\"", "'");
        /* beatAge = 距离上一次面板心跳过了多久（-1 = 从来没跳过）。诊断页与回归脚本靠它
           判断 JS 定时器还活着（页面卡住时它会一直涨到看门狗阈值）。 */
        /* aid = 安卓设备 id：配置备份按设备分开存时用它区分两台同型号的屏 */
        String aid = "";
        try {
            aid = android.provider.Settings.Secure.getString(
                    act.getContentResolver(), android.provider.Settings.Secure.ANDROID_ID);
        } catch (Throwable t) { }
        return "{\"sdk\":" + Build.VERSION.SDK_INT
                + ",\"model\":\"" + Build.MODEL + "\""
                + ",\"device\":\"" + Build.DEVICE + "\""
                + ",\"aid\":\"" + (aid == null ? "" : aid) + "\""
                + ",\"ver\":\"" + appVersion() + "\""
    + ",\"verCode\":" + appVersionCode()
                + ",\"beatAge\":" + (act.lastBeat == 0L ? -1 : (System.currentTimeMillis() - act.lastBeat))
                + ",\"ua\":\"" + ua + "\"}";
    }

    /** 当前系统「自动锁屏」值（毫秒），回归脚本用它核对策略真的生效 */
    @JavascriptInterface
    public String screenTimeout() {
        try {
            return String.valueOf(android.provider.Settings.System.getInt(
                    act.getContentResolver(), android.provider.Settings.System.SCREEN_OFF_TIMEOUT, -1));
        } catch (Throwable t) {
            return "-1";
        }
    }

    /** 现在是不是走在全黑兜底上（回归脚本用来区分「真灭屏」与「全黑」） */
    @JavascriptInterface
    public boolean blackoutState() {
        return act.blackout;
    }

    /** 全黑状态下被碰一下：醒过来。遮罩吞掉点击，不会穿透到下面的卡片误触开关。 */
    @JavascriptInterface
    public void wakeBlackout() {
        act.ui.post(new Runnable() {
            public void run() { act.setBlackout(false); }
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
                    act.getApplicationContext().getSystemService(act.WIFI_SERVICE);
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
            android.content.Intent bi = act.getApplicationContext().registerReceiver(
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
        SharedPreferences sp = act.getSharedPreferences(PREFS, act.MODE_PRIVATE);
        return sp.getString(KEY_URL, "");
    }

    /** last-modified stamp of a config file, used by the panel for hot reload during development */
    @JavascriptInterface
    public long mtime(String path) {
        String canon = MainActivity.safeConfigPath(path);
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
        String canon = MainActivity.safeConfigPath(path);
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
        String canon = MainActivity.safeConfigPath(path);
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
        String canon = MainActivity.safeConfigPath(path);
        if (canon == null) {
            Log.w(TAG, "readText denied: " + path);
            return "";
        }
        return act.readConfig(canon);
    }

    /** 调屏幕背光：优先 root 直写 sysfs，无 root 则退回窗口亮度（MIUI 最低只到 2%）。
        负数 = 恢复系统亮度。上墙后夜里整屏压暗但背光还 100% 时太刺眼，也省电。
        root 模式可突破窗口亮度 0.02 的下限，夜间可压到 0（纯黑）。 */
    @JavascriptInterface
    public void setBrightness(float v) {
        final float val = v;
        act.lastBriPct = val < 0 ? -1 : Math.max(0, Math.min(100, Math.round(val * 100)));
        act.wantBriPct = act.lastBriPct;
        act.ui.post(new Runnable() {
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
                    WindowManager.LayoutParams lp = act.getWindow().getAttributes();
                    lp.screenBrightness = val < 0 ? -1f : (val < 0.02f ? 0.02f : (val > 1f ? 1f : val));
                    act.getWindow().setAttributes(lp);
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
        return act.currentBrightnessPct();
    }
    /** 环境光传感器照度（lux）；无传感器或还没读数时返回 -1 */
    @JavascriptInterface
    public int lightLux() {
        float v = act.lastLux;
        return v < 0 ? -1 : Math.round(v);
    }
    /** 离家熄屏 / 在家亮屏：面板按 HA 的 person.* 决定，offMs 是没人碰屏幕多久后熄灭 */
    @JavascriptInterface
    public void setScreenPolicy(boolean home, int offMs) {
        act.applyScreenPolicy(home, offMs);
    }

    /** 能不能改屏幕超时（Android 6+ 要用户授权）；面板设置里据此提示 */
    @JavascriptInterface
    public boolean screenWritable() {
        return act.settingsWritable();
    }

    /** 跳到系统设置里的「修改系统设置」授权页（Android 6+ 改屏幕超时必须先授权） */
    @JavascriptInterface
    public void openWriteSettings() {
        act.ui.post(new Runnable() {
            @Override
            public void run() {
                try {
                    Intent i = new Intent(android.provider.Settings.ACTION_MANAGE_WRITE_SETTINGS);
                    i.setData(Uri.fromParts("package", act.getPackageName(), null));
                    i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    act.startActivity(i);
                    Log.i(TAG, "opened WRITE_SETTINGS grant page");
                } catch (Throwable t) {
                    Log.w(TAG, "openWriteSettings failed: " + t);
                }
            }
        });
    }
    /** 懒建：第一次域名请求时才付信任库初始化的钱（以前 onCreate 里同步建，boot 白等 100~300ms） */
    private TlsPolicy tlsPolicy() {
        TlsPolicy t = act.tls;
        if (t == null) {
            synchronized (act) {
                if (act.tls == null) act.tls = new TlsPolicy(act);
            }
        }
        return act.tls;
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
            if (code >= 200 && code < 400) act.rememberVerifiedHost(baseUrl);   /* HA 域名验过也放行（WebView 的 WS/REST 走同一主机） */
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
        act.netPool.execute(new Runnable() {
            public void run() {
                final String out = restCall(baseUrl, token, method, path, payload);
                act.ui.post(new Runnable() {
                    public void run() {
                        try {
                            if (act.web != null) {
                                act.web.evaluateJavascript("window.__restCb && window.__restCb("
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
            if (code >= 200 && code < 400) act.rememberVerifiedHost(u);   /* 开机探活验过的主机也记下来 */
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
        act.netPool.execute(new Runnable() {
            public void run() {
                final String out = httpText(url, method, headersJson, body);
                act.ui.post(new Runnable() {
                    public void run() {
                        try {
                            if (act.web != null) {
                                act.web.evaluateJavascript("window.__musicHttpCb && window.__musicHttpCb("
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
        act.netPool.execute(new Runnable() {
            public void run() {
                final String out = httpBytes(url, method, headersJson);
                act.ui.post(new Runnable() {
                    public void run() {
                        try {
                            if (act.web != null) {
                                act.web.evaluateJavascript("window.__musicBinaryCb && window.__musicBinaryCb("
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
            if (code >= 200 && code < 300) act.rememberVerifiedHost(url);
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
            if (code >= 200 && code < 400) act.rememberVerifiedHost(url);   /* 登录/曲目/歌词验过的主机也放行音频流 */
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
        act.ui.post(new Runnable() {
            public void run() {
                try {
                    if (act.web != null) act.web.evaluateJavascript(s, null);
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
        act.netPool.execute(new Runnable() {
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
        act.netPool.execute(new Runnable() {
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
            File dir = UpdateProvider.dir(act);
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
    android.content.pm.PackageInfo pi = act.getPackageManager()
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
        act.ui.post(new Runnable() {
            public void run() {
                String out;
                try { out = doInstall(path); } catch (Throwable t) {
                    Log.w(TAG, "updInstall failed: " + t);
                    out = errJson("install: " + t);
                }
                try {
                    if (act.web != null) {
                        act.web.evaluateJavascript("window.__hcUpdDone && window.__hcUpdDone("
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
            File dir = new File(act.getExternalFilesDir(null), "upd");
            if (!dir.isDirectory() && !dir.mkdirs()) return null;
            return new File(dir, "prev.apk");
        } catch (Throwable t) { return null; }
    }

    private void backupCurrentApk() {
        try {
            File src = new File(act.getApplicationInfo().sourceDir);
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
            android.content.pm.PackageInfo pi = act.getPackageManager().getPackageArchiveInfo(b.getAbsolutePath(), 0);
            if (pi != null) ver = pi.versionName;
            return "{\"path\":\"" + b.getAbsolutePath().replace("\\", "\\\\") + "\",\"ver\":\"" + ver + "\"}";
        } catch (Throwable t) { return "{\"path\":\"\"}"; }
    }

    @JavascriptInterface
    public void updRollback(final String cbId) {
        act.ui.post(new Runnable() {
            public void run() {
                String out;
                File b = updBackupFile();
                try {
                    if (b == null || !b.isFile()) out = errJson("这台设备没有可回滚的备份");
                    else out = doInstall(b.getAbsolutePath());
                } catch (Throwable t) { out = errJson("rollback: " + t); }
                try {
                    if (act.web != null) act.web.evaluateJavascript("window.__hcUpdDone && window.__hcUpdDone("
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
        boolean permOk = Build.VERSION.SDK_INT < 26 || act.getPackageManager().canRequestPackageInstalls();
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
                    act.startActivity(i);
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
            File dir = new File(act.getExternalFilesDir(null), "upd");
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
        act.ui.post(new Runnable() {
            public void run() {
                try {
                    Intent i;
                    if (Build.VERSION.SDK_INT >= 26) {
                        i = new Intent(android.provider.Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                                Uri.parse("package:" + act.getPackageName()));
                    } else {
                        i = new Intent(android.provider.Settings.ACTION_SECURITY_SETTINGS);
                    }
                    i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    act.startActivity(i);
                    Log.i(TAG, "updPerm -> " + i.getAction());
                } catch (Throwable t) { Log.w(TAG, "updPerm failed: " + t); }
            }
        });
    }

    @JavascriptInterface
    public void exitApp() {
        act.ui.post(new Runnable() {
            @Override
            public void run() {
                act.finish();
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
            android.provider.Settings.Global.putFloat(act.getContentResolver(), "window_animation_scale", scale);
            android.provider.Settings.Global.putFloat(act.getContentResolver(), "transition_animation_scale", scale);
            android.provider.Settings.Global.putFloat(act.getContentResolver(), "animator_duration_scale", scale);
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
            return android.provider.Settings.Global.getFloat(act.getContentResolver(), "window_animation_scale", 1f);
        } catch (Throwable t) {
            return 1f;
        }
    }

    /* ============ 电池优化白名单 ============ */

    /** 检查本应用是否在电池优化白名单中 */
    @JavascriptInterface
    public boolean isIgnoringBatteryOptimizations() {
        try {
            android.os.PowerManager pm = (android.os.PowerManager) act.getSystemService(act.POWER_SERVICE);
            if (pm == null) return false;
            if (Build.VERSION.SDK_INT >= 23) {
                return pm.isIgnoringBatteryOptimizations(act.getPackageName());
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
        act.ui.post(new Runnable() {
            @Override
            public void run() {
                try {
                    Intent i = new Intent(android.provider.Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
                    i.setData(Uri.fromParts("package", act.getPackageName(), null));
                    i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    act.startActivity(i);
                    Log.i(TAG, "requested battery optimization exemption");
                } catch (Throwable t) {
                    Log.w(TAG, "requestIgnoreBatteryOpt failed: " + t);
                }
            }
        });
    }
}

/* hc-self：从 app.js 纯搬迁（行为不变） */
'use strict';

  /* ---------------- 把自己挂进 Home Assistant ---------------- */
  /* HA 的 REST 允许 POST /api/states/<entity_id>（实测 201：不存在就新建），所以面板
      不用 MQTT 也能上报自己：主状态 + 连接 + 电量 + 充电 + 夜间模式开关。
      夜间开关是双向的：面板写自己的皮肤，HA 那边把开关拨了，面板跟着换皮肤。 */
  /* 每台屏各写各的实体：实体 id 带设备型号后缀，否则平板和测试机互相覆盖对方的电量。
     型号里的空格/点换成下划线，全小写；拿不到型号就用 'panel' 兜底。 */
  function selfSlug() {
    var m = (selfInfo().model || '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
    return m || 'panel';
  }
  var SELF = {
    get main() { return 'sensor.homecontrol_panel_' + selfSlug(); },
    get conn() { return 'binary_sensor.homecontrol_panel_' + selfSlug() + '_connected'; },
    get batt() { return 'sensor.homecontrol_panel_' + selfSlug() + '_battery'; },
    get charg() { return 'binary_sensor.homecontrol_panel_' + selfSlug() + '_charging'; },
    get dark() { return 'switch.homecontrol_panel_' + selfSlug() + '_dark_mode'; },
    get lyric() { return 'sensor.homecontrol_panel_' + selfSlug() + '_lyric'; }
  };
  var selfWritten = {};      /* 我们最后写出去的值 */
  var selfWriteAt = {};      /* 写出去的时刻：HA 的值比这晚 2 秒以上才算「别人改的」，
                                不然会把我们自己的回声当成指令（曾经两个设备互相打摆子） */

  function selfInfo() {
    var b = window.AndroidBridge;
    var out = { model: 'MI PAD 2', ver: '?', sdk: 0, ip: '', ssid: '', theme: isLight() ? 'light' : 'dark', battery: -1, charging: false };
    if (b && b.info) {
      try { var i = JSON.parse(b.info()); if (i.model) out.model = i.model; if (i.ver) out.ver = i.ver; out.sdk = i.sdk || 0; } catch (e) { }
    }
    if (b && b.netInfo) { try { var n = JSON.parse(b.netInfo()); out.ip = n.ip || ''; out.ssid = n.ssid || ''; } catch (e) { } }
    if (b && b.battery) { try { var bt = JSON.parse(b.battery()); out.battery = bt.level; out.charging = !!bt.charging; } catch (e) { } }
    return out;
  }

  function selfPost(ent, state, attrs) {
    if (!S.real || !S.backend || !S.backend.rest) return;
    selfWritten[ent] = state;
    selfWriteAt[ent] = Date.now();
    S.backend.rest('POST', '/api/states/' + ent, { state: state, attributes: attrs || {} }, function (ok, code) {
      if (!ok) actLog('self ' + ent + ' 写入失败 ' + (code || '网络'));
    });
  }

  /* HA 那边真改了开关才换皮肤：看 last_updated 是不是比我们上次写出去晚 2 秒以上。
     只看值不看时间的话，别的设备（或我们自己）刚写出去的值会被当成外部指令，
     两边立刻互相来回拨——模拟器上实测过这个打摆子。 */
  function followHa(sw) {
    if (!sw || !sw.state || !sw.last_updated) return;
    var t = new Date(sw.last_updated).getTime();
    if (t <= (selfWriteAt[SELF.dark] || 0) + 2000) return;
    var want = sw.state === 'on' ? 'dark' : 'light';
    selfWritten[SELF.dark] = sw.state;
    if (prefs().theme !== want) {
      actLog('HA 改夜间模式 → ' + want);
      setPref('theme', want);
    }
  }

  /* 歌词当状态上报 HA：music.js 在行变化/播放/暂停/切歌/停止时回调 __HC_MUSIC_REPORT__；reportSelf 每 60 秒兜底刷新 */
  function reportLyric() {
    if (!S.real) return;
    var mu = window.MusicUI;
    var title = '', artist = '', album = '', line = '', next = '', playing = false;
    if (mu) {
      try {
        var t = mu.playing ? mu.playing() : null;
        if (t) { title = t.title || ''; artist = t.artist || ''; album = t.album || ''; }
        playing = !!(mu.isPlaying && mu.isPlaying());
        var L = mu.lyrics ? mu.lyrics() : null;
        var idx = mu.lyricLine ? mu.lyricLine() : -1;
        if (L && L.lines && idx >= 0 && idx < L.lines.length) {
          line = L.lines[idx].text || '';
          if (idx + 1 < L.lines.length) next = L.lines[idx + 1].text || '';
        }
      } catch (e) { }
    }
    if (line.length > 200) line = line.slice(0, 200);
    var state = line || (playing ? '…' : 'off');
    selfPost(SELF.lyric, state, {
      friendly_name: 'HomeControl 面板 · 歌词',
      title: title, artist: artist, album: album,
      next_line: next, playing: playing,
      last_seen: new Date().toISOString(), by: 'panel'
    });
  }

  function reportSelf() {
    if (!S.real) return;
    var info = selfInfo();
    var online = !!(S.status && S.status.connected);
    var seen = new Date().toISOString();
    reportLyric();
    var name = 'HomeControl 面板（' + info.model + '）';
    selfPost(SELF.main, online ? 'online' : 'offline', {
      friendly_name: name, model: info.model, app_version: info.ver, sdk: info.sdk,
      ip: info.ip, ssid: info.ssid, theme: info.theme, battery: info.battery,
      charging: info.charging, last_seen: seen, by: 'panel'
    });
    selfPost(SELF.conn, online ? 'on' : 'off', {
      friendly_name: name + ' · 连接', device_class: 'connectivity', last_seen: seen, by: 'panel'
    });
    if (info.battery >= 0) {
      /* 电量实体归 MQTT（homeassistant/sensor/<slug>_battery）：这里再写同一个
         entity_id 会和 MQTT discovery 抢，HA 会静默拒掉后到的那个，实体名字/属性来回跳。 */
      selfPost(SELF.charg, info.charging ? 'on' : 'off', {
        friendly_name: name + ' · 充电', device_class: 'charging', last_seen: seen, by: 'panel'
      });
    }
    /* 写之前先看 HA 现在的值：外部刚改的就先跟上再写，写出去的就是跟上后的值 */
    followHa(S.states && S.states[SELF.dark]);
    selfPost(SELF.dark, isLight() ? 'off' : 'on', {
      friendly_name: name + ' · 夜间模式', last_seen: seen, by: 'panel'
    });
  }

  /* 状态刷新时也跟一次（不等 60 秒的定时上报） */
  function selfFollow(states) {
    followHa(states && states[SELF.dark]);
  }


/* 事件通知：关注清单 + 触发判定 + toast / 顶栏铃铛角标 / 通知中心。
 *
 * 独立模块，照 mqtt.js / update.js 的模式挂 window.HCNotify：
 *  - 触发判定由 app.js 的 onState 增量事件喂进来：HCNotify.check(id, prev, st)。
 *    初始加载与断线重连走 onStates 全量、不经过这里，所以开机/重连不会刷屏。
 *  - 设置页「通知」节由 sectionHtml() 提供；「添加关注」用模块内 pickMode 做就地下钻，
 *    不弹新弹层、不占 S.sheetShow。
 *  - 通知中心（铃铛点开）是独立弹层，由 app.js 的 openNotifyCenter() 用 centerHtml() 渲染。
 *  - 存储全在 localStorage：hc.watch（关注清单）/ hc.notif（通知记录）/ hc.notifycfg（开关）。
 *  - 对 app.js 的依赖只走 window.__PANEL_NOTIFY_HOST__ / __PANEL_TOAST__ / __PANEL_ACTLOG__，
 *    缺哪个就安静降级；模块加载期不碰 DOM（paintBell 由 app.js 在 boot 里调）。
 *
 * v1 条件只有 变为开/变为关/状态变化 三档；数值阈值（高于/低于）留到下一版。
 */
(function () {
  'use strict';

  var WATCH_KEY = 'hc.watch';
  var NOTIF_KEY = 'hc.notif';
  var CFG_KEY = 'hc.notifycfg';
  var NOTIF_MAX = 60;
  var COOLDOWN_MS = 8000;            /* 同一实体两次通知的最小间隔，防抖 */
  var CONDS = [
    { v: 'on', t: '变为开' },
    { v: 'off', t: '变为关' },
    { v: 'change', t: '状态变化' }
  ];

  var lastFired = {};                /* entity -> 上次通知时间戳（内存级，reload 清零即可） */
  var pickMode = false;              /* 设置页「通知」节是否正处于「挑设备」下钻 */
  var watchCache = null;             /* 关注清单内存缓存：onState 每条都查，别每次都 JSON.parse */
  var cfgCache = null;

  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }
  function isNa(s) { return s === 'unavailable' || s === 'unknown'; }
  function host() { return window.__PANEL_NOTIFY_HOST__ || {}; }
  function toast(t) { if (window.__PANEL_TOAST__) window.__PANEL_TOAST__(t); }
  function actLog(w) { if (window.__PANEL_ACTLOG__) window.__PANEL_ACTLOG__(w); }

  /* ---------------- 存储 ---------------- */
  function readWatch() {
    if (watchCache) return watchCache;
    var out = [];
    try {
      var o = JSON.parse(localStorage.getItem(WATCH_KEY) || '[]');
      if (Array.isArray(o)) out = o;
    } catch (e) { }
    watchCache = out;
    return out;
  }
  function writeWatch(list) {
    watchCache = list || [];
    try { localStorage.setItem(WATCH_KEY, JSON.stringify(watchCache)); } catch (e) { }
  }
  function readNotif() {
    try {
      var o = JSON.parse(localStorage.getItem(NOTIF_KEY) || '[]');
      return Array.isArray(o) ? o : [];
    } catch (e) { return []; }
  }
  function writeNotif(list) {
    try { localStorage.setItem(NOTIF_KEY, JSON.stringify((list || []).slice(0, NOTIF_MAX))); } catch (e) { }
  }
  function readCfg() {
    if (cfgCache) return cfgCache;
    var out = { on: true, wake: true };
    try {
      var o = JSON.parse(localStorage.getItem(CFG_KEY) || 'null');
      if (o && typeof o === 'object') { if (o.on === false) out.on = false; if (o.wake === false) out.wake = false; }
    } catch (e) { }
    cfgCache = out;
    return out;
  }
  function writeCfg(c) {
    cfgCache = c;
    try { localStorage.setItem(CFG_KEY, JSON.stringify(c)); } catch (e) { }
  }

  function findWatch(entity) {
    var list = readWatch();
    for (var i = 0; i < list.length; i++) if (list[i] && list[i].entity === entity) return list[i];
    return null;
  }

  /* ---------------- 触发判定 ---------------- */
  function evalCond(entry, prev, st) {
    if (!entry || !st || isNa(st.state)) return false;
    var ns = st.state, ps = prev ? prev.state : null;
    if (entry.cond === 'on') return ns === 'on' && ps !== 'on';
    if (entry.cond === 'off') return ns === 'off' && ps !== 'off';
    if (entry.cond === 'change') return ps !== null && !isNa(ps) && ns !== ps;
    return false;
  }

  function nameOf(id, st) {
    var h = host();
    if (h.nameOf) { try { var n = h.nameOf(id, st); if (n) return n; } catch (e) { } }
    var a = st && st.attributes;
    return (a && a.friendly_name) || String(id).split('.')[1] || id;
  }

  /* 通知文案：尽量说人话（门磁 on=打开了，人体 on=检测到活动），别只甩一个 on/off */
  function describe(entry, prev, st, name) {
    var a = (st && st.attributes) || {};
    var dc = a.device_class || '';
    var s = st.state;
    if (entry.cond === 'change') return name + ' 状态变化：' + (prev ? prev.state : '?') + ' → ' + s;
    if (entry.cond === 'on') {
      if (dc === 'motion' || dc === 'occupancy' || dc === 'presence') return name + ' 检测到活动';
      if (dc === 'smoke' || dc === 'gas' || dc === 'moisture' || dc === 'heat') return name + ' 报警了';
      if (dc === 'door' || dc === 'window' || dc === 'garage_door' || dc === 'opening') return name + ' 打开了';
      return name + ' 打开了';
    }
    if (entry.cond === 'off') return name + ' 关闭了';
    return name + ' 变为 ' + s;
  }

  /* app.js 的 onState 每条增量状态都调这里；只有命中关注清单且满足条件才通知。
     常见路径（这个实体根本没被关注）在内存缓存的数组上扫一遍就返回，几乎零开销。 */
  function check(id, prev, st) {
    if (!id || !st) return;
    var list = readWatch();
    if (!list.length) return;
    var entry = findWatch(id);
    if (!entry) return;
    var cfg = readCfg();
    if (!cfg.on) return;
    if (!evalCond(entry, prev, st)) return;
    var now = Date.now();
    if (lastFired[id] && now - lastFired[id] < COOLDOWN_MS) return;
    lastFired[id] = now;
    fire(entry, prev, st, cfg);
  }

  function fire(entry, prev, st, cfg) {
    var name = nameOf(entry.entity, st);
    var text = describe(entry, prev, st, name);
    toast(text);
    actLog('notify ' + entry.entity + ' · ' + text);
    var log = readNotif();
    log.unshift({ t: Date.now(), entity: entry.entity, name: name, text: text, seen: false });
    writeNotif(log);
    paintBell();
    /* 待机（调暗）时 toast 被 .dim（z-index 90）盖住看不见：按设置唤醒屏幕 */
    var h = host();
    if (cfg.wake && h.isDim && h.isDim() && h.wake) { try { h.wake(); } catch (e) { } }
  }

  /* ---------------- 关注清单管理 ---------------- */
  function defaultCond(entity) {
    return String(entity).indexOf('binary_sensor.') === 0 ? 'on' : 'change';
  }
  function add(entity) {
    entity = String(entity || '');
    if (!entity) return;
    var list = readWatch(), out = [];
    var dup = false, i;
    for (i = 0; i < list.length; i++) { if (list[i] && list[i].entity === entity) dup = true; else out.push(list[i]); }
    if (dup) { toast('已经在关注里了'); return; }
    out.push({ entity: entity, cond: defaultCond(entity) });
    writeWatch(out);
    actLog('notify watch add ' + entity);
    toast('已关注 · ' + nameOf(entity, null));
    pickMode = false;
    repaint();
    paintBell();
  }
  function remove(entity) {
    var list = readWatch(), out = [];
    for (var i = 0; i < list.length; i++) if (list[i] && list[i].entity !== entity) out.push(list[i]);
    writeWatch(out);
    actLog('notify watch remove ' + entity);
    repaint();
    paintBell();
  }
  function setCond(entity, cond) {
    var ok = false, i;
    for (i = 0; i < CONDS.length; i++) if (CONDS[i].v === cond) ok = true;
    if (!ok) return;
    var list = readWatch(), out = [];
    for (i = 0; i < list.length; i++) {
      if (list[i] && list[i].entity === entity) list[i].cond = cond;
      out.push(list[i]);
    }
    writeWatch(out);
    actLog('notify watch cond ' + entity + '=' + cond);
    repaint();
  }
  function setCfg(key, val) {
    if (key !== 'on' && key !== 'wake') return;
    var cfg = readCfg();
    cfg[key] = !!val;
    writeCfg(cfg);
    actLog('notify cfg ' + key + '=' + cfg[key]);
    paintBell();
  }
  function setPick(v) { pickMode = !!v; }

  function repaint() { if (host().repaint) { try { host().repaint(); } catch (e) { } } }

  /* ---------------- 设置页「通知」节 ---------------- */
  function segRow2(label, on, actBase) {
    return '<div class="set-row"><div class="set-k">' + esc(label) + '</div><div class="set-v">' +
      '<button class="seg' + (on ? ' on' : '') + '" data-act="' + actBase + '" data-val="true">开</button>' +
      '<button class="seg' + (!on ? ' on' : '') + '" data-act="' + actBase + '" data-val="false">关</button>' +
      '</div></div>';
  }

  function watchRowHtml(entry) {
    var name = nameOf(entry.entity, null);
    var segs = '';
    for (var i = 0; i < CONDS.length; i++) {
      var c = CONDS[i];
      segs += '<button class="seg' + (entry.cond === c.v ? ' on' : '') + '" data-act="notify-cond:' +
        esc(entry.entity) + '" data-val="' + c.v + '">' + c.t + '</button>';
    }
    return '<div class="set-row"><div class="set-k">' + esc(name) + '</div>' +
      '<div class="set-v notify-conds">' + segs +
      '<button class="btn notify-rm" data-act="notify-remove:' + esc(entry.entity) + '">移除</button>' +
      '</div></div>';
  }

  function sectionHtml() {
    if (pickMode) return pickHtml();
    var cfg = readCfg();
    var list = readWatch();
    var h = '<div class="set-sec">事件通知</div>' +
      '<div class="cfg-desc">盯着一些设备，它们的状态一有变化就在这块屏上提醒你。开机、断线重连不会刷屏。</div>' +
      segRow2('事件通知', cfg.on, 'notify-toggle') +
      segRow2('提醒时唤醒屏幕', cfg.wake, 'notify-wake') +
      '<div class="set-sec">关注清单（' + list.length + '）</div>';
    if (!list.length) {
      h += '<div class="cfg-desc">还没关注任何设备。点下面按钮挑几个——门磁、人体、漏水这类最实用。</div>';
    } else {
      for (var i = 0; i < list.length; i++) h += watchRowHtml(list[i]);
    }
    h += '<div class="cfg-actions"><button class="btn primary" data-act="notify-add">添加关注</button></div>';
    return h;
  }

  /* 「添加关注」下钻：列出可关注的实体（候选由宿主 app.js 提供） */
  function pickHtml() {
    var h = host();
    var cands = [];
    if (h.candidates) { try { cands = h.candidates() || []; } catch (e) { cands = []; } }
    var watching = {};
    var list = readWatch(), i;
    for (i = 0; i < list.length; i++) if (list[i]) watching[list[i].entity] = 1;
    var out = '<div class="set-sec">添加关注</div>' +
      '<div class="cfg-desc">挑一个设备加入关注清单。门磁/人体/漏水这类 binary_sensor 默认按「变为开」提醒。</div>';
    if (!cands.length) {
      out += '<div class="cfg-desc">还没有可关注的设备（先连上 Home Assistant 并读到状态）。</div>';
    } else {
      out += '<div class="ed-list">';
      for (i = 0; i < cands.length; i++) {
        var c = cands[i];
        var on = !!watching[c.id];
        out += '<button class="ed-row' + (on ? ' on' : '') + '"' + (on ? ' disabled' : ' data-act="notify-pick:' + esc(c.id) + '"') + '>' +
          '<span class="ed-box">' + (on ? '✓' : '') + '</span>' +
          '<span class="ed-name">' + esc(c.name) + '</span>' +
          '<span class="ed-id">' + esc(c.type) + '</span></button>';
      }
      out += '</div>';
    }
    out += '<div class="cfg-actions"><button class="btn" data-act="notify-pick-back">返回</button></div>';
    return out;
  }

  /* ---------------- 通知中心（铃铛点开的弹层） ---------------- */
  function timeText(t) {
    var d = new Date(t);
    return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
  }

  function centerHtml() {
    var log = readNotif();
    var h = '<div class="cfg-head">通知</div>';
    if (!log.length) {
      h += '<div class="cfg-desc">还没有收到过通知。在设置 →「通知」里关注一些设备吧。</div>';
    } else {
      h += '<div class="notify-list">';
      for (var i = 0; i < log.length; i++) {
        var n = log[i];
        h += '<div class="notify-item' + (n.seen ? '' : ' unread') + '">' +
          '<span class="notify-time">' + timeText(n.t) + '</span>' +
          '<span class="notify-text">' + esc(n.text) + '</span></div>';
      }
      h += '</div>';
    }
    h += '<div class="cfg-actions">' +
      '<button class="btn" data-act="notify-clear">清空</button>' +
      '<button class="btn primary" data-act="close">关闭</button></div>';
    return h;
  }

  function unread() {
    var log = readNotif(), n = 0;
    for (var i = 0; i < log.length; i++) if (log[i] && !log[i].seen) n++;
    return n;
  }
  function markSeen() {
    var log = readNotif(), changed = false;
    for (var i = 0; i < log.length; i++) if (log[i] && !log[i].seen) { log[i].seen = true; changed = true; }
    if (changed) writeNotif(log);
    paintBell();
  }
  function clearLog() {
    writeNotif([]);
    actLog('notify clear');
    paintBell();
  }

  /* ---------------- 顶栏铃铛角标 ---------------- */
  function paintBell() {
    var b = document.getElementById('notifyBell');
    if (!b) return;
    var n = unread();
    var hasWatch = readWatch().length > 0;
    if (!hasWatch && n === 0) { b.className = 'notify-bell'; b.innerHTML = ''; return; }
    var ico = window.ICONS && window.ICONS.bell;
    var glyph = ico
      ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">' + ico + '</svg>'
      : '<span class="notify-bell-fb">!</span>';
    b.innerHTML = glyph + (n > 0 ? '<span class="notify-badge">' + (n > 99 ? '99+' : n) + '</span>' : '');
    b.className = 'notify-bell show' + (n > 0 ? ' has' : '');
  }

  window.HCNotify = {
    check: check,
    sectionHtml: sectionHtml,
    centerHtml: centerHtml,
    pickHtml: pickHtml,
    add: add,
    remove: remove,
    setCond: setCond,
    setCfg: setCfg,
    setPick: setPick,
    unread: unread,
    markSeen: markSeen,
    clearLog: clearLog,
    paintBell: paintBell,
    readWatch: readWatch,
    readNotif: readNotif,
    evalCond: evalCond,
    describe: describe,
    defaultCond: defaultCond,
    timeText: timeText,
    CONDS: CONDS,
    COOLDOWN_MS: COOLDOWN_MS
  };
})();

/* hc-pick：从 app.js 纯搬迁（行为不变） */
'use strict';

  /* ---------------- 屏幕亮度 ---------------- */
  /* 当前背光百分比：优先问原生桥（返回真实窗口亮度，熄屏兜底时是 2%），
     桥不在就退回「唤醒亮度」偏好 —— 离线单测里走的就是这条 */
  function currentBrightPct() {
    var b = window.AndroidBridge;
    if (b && b.brightnessPct) {
      try {
        var v = parseInt(b.brightnessPct(), 10);
        if (isFinite(v) && v > 0) return Math.max(1, Math.min(100, v));
      } catch (e) { }
    }
    return Math.max(1, Math.min(100, num(prefs().bright, 100)));
  }

  /* 立即改背光并记住：拖滑块 = 改「唤醒亮度」，熄屏/离家回来还是这个值。
     persist=false 只给临时压暗用（不污染偏好）。 */
  function setBrightPct(pct, persist) {
    var v = Math.max(1, Math.min(100, Math.round(num(pct, 100))));
    setBacklight(v / 100);
    if (persist !== false) {
      setPref('bright', v);
      repaintSegRow('bright');
    }
    return v;
  }

  /* ---------------- 自动亮度（夜间时段 + 离家） ---------------- */
  /* 时间值一律是「当天分钟数」（0–1439），超界回绕。0.7.91 存过「小时」——不折算：
     0–23 分（00:00–00:23，恰是 0 点附近）和旧小时值无法区分，折算反而出错；
     真读错了滚轮上立刻看得见（00:22 之类），拖一下就改回来。 */
  function briTimeMin(v) { return wmod(Math.round(num(v, 0)), 1440); }
  /* 夜间判定：时段按分钟比（精确到分），支持跨午夜（如 22:00–07:00），区间算法和 isNight() 一致。 */
  function autoBriNightOn() {
    var p = prefs();
    if (!p.autoBriNight) return false;
    var d = new Date();
    var hm = d.getHours() * 60 + d.getMinutes();
    var s = briTimeMin(p.nightBriStart), e = briTimeMin(p.nightBriEnd);
    return s <= e ? (hm >= s && hm < e) : (hm >= s || hm < e);
  }
  /* 离家判定：和「离家熄屏」同样的保守规则——没有 person.* 或状态全 unknown 不动手；
     所有人都离家（且至少一个明确 not_home）才算离家。 */
  function autoBriAwayOn() {
    var p = prefs();
    if (!p.autoBriAway) return false;
    var list = personList();
    if (!list.length) return false;
    var home = 0, away = 0;
    for (var i = 0; i < list.length; i++) {
      if (whoState(list[i]).home) home++;
      else if (String(list[i].state) === 'not_home') away++;
    }
    return home === 0 && away > 0;
  }
  /* 光线传感器模式：开着时亮度跟环境光走（压过夜间/离家的时段规则）；
     桥不在或读不到传感器（-1）自动退回时段规则。对数曲线：0 lux → 5%，≥200 lux → 唤醒亮度。 */
  function sensorBriPct() {
    var b = window.AndroidBridge;
    if (!b || !b.lightLux) return -1;
    try {
      var lux = parseInt(b.lightLux(), 10);
      if (!isFinite(lux) || lux < 0) return -1;
      var lo = 5, hi = Math.max(1, Math.min(100, num(prefs().bright, 100)));
      var t = Math.log(1 + Math.min(lux, 200)) / Math.log(201);
      return Math.max(lo, Math.min(hi, Math.round(lo + (hi - lo) * t)));
    } catch (e) { return -1; }
  }
  /** 当前规则签名：'' = 无规则（屏幕跟「唤醒亮度」基线走）；传感器模式优先；时段规则两条同时命中按离家算 */
  function autoBriWant() {
    var p = prefs();
    if (p.briSensor) {
      var sp = sensorBriPct();
      if (sp > 0) return 'sensor:' + sp;
    }
    if (autoBriAwayOn()) return 'away:' + Math.max(1, Math.min(100, num(p.awayBri, 10)));
    if (autoBriNightOn()) return 'night:' + Math.max(1, Math.min(100, num(p.nightBri, 20)));
    return '';
  }
  /* 唤醒宽限期：用户碰屏/亮屏后的 BRI_GRACE_MS 内，自动调暗规则不压亮度（见 autoBriPump）。
     Java 侧 onResume（电源键亮屏）会调 __hcWakeGrace。 */
  var BRI_GRACE_MS = 3 * 60 * 1000;
  function briGraceTouch() { S.briGraceUntil = new Date().getTime() + BRI_GRACE_MS; }
  window.__hcWakeGrace = briGraceTouch;
  /* 泵：每分钟一次 + 人员/设置变化时立即。规则「切换」了才动手（无规则↔夜间↔离家，
     或等级改了）：规则没切换时屏幕不归它管——用户中途手动拖亮度条不会被抢回去。
     force=true（规则设置本身被改）时立即重算；熄屏待机期间亮度归调暗管，泵不碰。 */
  function autoBriPump(force) {
    if (S.dimOn) return;
    /* 唤醒宽限：用户碰过屏后的 BRI_GRACE_MS 内不让自动调暗把亮度压回去——
       否则刚唤醒屏幕几秒内就被「夜间/离家」规则拍回百分之几，看着像没亮屏
       （2026-12-16 夜实测：夜间亮度 5% 一唤醒就被压回）。
       宽限期内清掉「已应用」记录，宽限期一过泵会按当前规则重新压上。 */
    if (new Date().getTime() < (S.briGraceUntil || 0)) {
      S.briAutoReal = null;
      return;
    }
    var sig = autoBriWant();
    if (!force && sig === S.briAutoReal) return;
    S.briAutoReal = sig;
    if (sig === '') setBacklight(num(prefs().bright, 100) / 100);   /* 规则结束：回唤醒亮度 */
    else setBacklight(parseInt(sig.split(':')[1], 10) / 100);
    actLog('auto-bri ' + (sig || 'off'));
  }

  /* ---------------- 数值/时间设置项：统一「点行弹小窗调」（渐进披露） ---------------- */
  /* PICK_META 是唯一来源：行名（=小窗标题）、滑瓣范围/步长、行值文案。
     time:true 的项小窗里是时/分滚轮，其余是滑瓣。列表行只读：名字 + 当前值 + ›。 */
  function pctText(v) { return v + '%'; }
  var PICK_META = {
    cols:          { label: '每行卡片', min: 3, max: 10, text: function (v) { return v + ' 张'; } },
    undo:          { label: '误触撤销', min: 1, max: 15, text: function (v) { return v + ' 秒'; } },
    awayOff:       { label: '熄屏延时', min: 1000, max: 30000, step: 1000, text: function (v) { return (v / 1000) + ' 秒'; } },
    lyricSize:     { label: '歌词大小', min: 16, max: 96, text: function (v) { return v + 'px'; } },
    fontScale:     { label: '界面字号', min: 80, max: 130, step: 4, text: function (v) { return v + '%'; } },
    alarmTime:     { label: '闹钟时间', time: true },
    bright:        { label: '唤醒亮度', min: 5, max: 100, text: pctText },
    dimBri:        { label: '空闲调暗亮度', min: 5, max: 100, text: pctText },
    nightBri:      { label: '夜间亮度', min: 5, max: 50, text: pctText },
    awayBri:       { label: '离家亮度', min: 5, max: 50, text: pctText },
    battLow:       { label: '开始充电', min: 15, max: 90, text: pctText },
    battHigh:      { label: '停止充电', min: 15, max: 95, text: pctText },
    nightBriStart: { label: '夜间开始', time: true },
    nightBriEnd:   { label: '夜间结束', time: true }
  };
  function pickMeta(key) { return PICK_META[key] || { label: key, min: 0, max: 100, text: pctText }; }
  function pickIsTime(key) { return !!PICK_META[key].time; }
  function pickText(key, v) { return pickMeta(key).text(v); }
  /* 时间项的行值文案：当天分钟数 → HH:MM */
  function timeText(total) { return pad(Math.floor(total / 60) % 24) + ':' + pad(total % 60); }

  /** 只读设置行：名字 + 当前值 + 小箭头；点行（data-act="pick"）弹小窗 */
  function pickRowHtml(key) {
    var m = pickMeta(key), txt;
    if (m.time) txt = timeText(briTimeMin(prefs()[key]));
    else txt = m.text(Math.max(m.min, Math.min(m.max, num(prefs()[key], m.min))));
    return '<div class="set-row" data-row="range-' + esc(key) + '" data-act="pick" data-key="' + esc(key) + '">' +
      '<div class="set-k">' + esc(m.label) + '</div>' +
      '<div class="set-v"><b id="' + esc(key) + 'Val">' + esc(txt) + '</b><span class="set-arrow">›</span></div></div>';
  }

  /* 滑瓣事件：input 拖着走、change 松手（两者都接，老 WebView 有时只给其中一个）。
     滑瓣只活在小窗里（pref-range）：拖一下立即写偏好，行内值和小窗值一起同步。 */
  function onBriInput(ev) {
    var t = ev.target;
    if (!t || !t.getAttribute) return;
    if (t.getAttribute('data-act') !== 'pref-range') return;
    var key = t.getAttribute('data-key');
    var lo = num(t.getAttribute('min'), 0), hi = num(t.getAttribute('max'), 100);
    var rv = Math.max(lo, Math.min(hi, Math.round(num(t.value, lo))));
    setPref(key, rv);
    t.style.setProperty('--pct', Math.round((rv - lo) / (hi - lo) * 100) + '%');
    setBriLabel(key, pickText(key, rv));
    /* 原来挂在分段行点击上的副作用，现在跟着滑瓣走：按偏好语义接上 */
    if (key === 'cols') gridClassOnly();
    if (key === 'awayOff') applyScreenPolicy();
    if (key.indexOf('batt') === 0) battGuard();
  }

  /* ---------------- 时间滚轮（苹果时钟闹钟那种：时/分两列，无限滚动） ---------------- */
  var WHEEL_ROWS = 5, WHEEL_ROW_H = 44;
  function wmod(n, m) { return ((n % m) + m) % m; }

  /** 一列滚轮：range 个值循环（23→0），value 是停在中间的整数。rows 是可见行数（小窗里 3 行就够）。
   *  行按初始整数位置摆好（pos=value），插进 DOM 就是对的，不用等 JS 再画一遍。 */
  function wheelColHtml(key, part, range, value, rows) {
    rows = rows || 3;
    var mid = (rows - 1) / 2, off = (rows * WHEEL_ROW_H - WHEEL_ROW_H) / 2, inner = '';
    for (var i = 0; i < rows; i++) {
      var y = (i - mid) * WHEEL_ROW_H + off;
      inner += '<div class="wheel-i' + (i === mid ? ' on' : '') + '" style="top:' + y + 'px">' + pad(wmod(value + (i - mid), range)) + '</div>';
    }
    return '<div class="wheel" data-act="wheel" data-key="' + esc(key) + '" data-part="' + part +
      '" data-range="' + range + '" data-rows="' + rows + '" data-pos="' + value +
      '" style="height:' + (rows * WHEEL_ROW_H) + 'px">' + inner + '</div>';
  }

  /* 把滚轮画到滚动位置 pos（浮点，单位是「行」）：只动可见的几行，值循环取模 */
  function paintWheel(el, pos) {
    var range = parseInt(el.getAttribute('data-range'), 10) || 1;
    var rows = parseInt(el.getAttribute('data-rows'), 10) || WHEEL_ROWS;
    var mid = (rows - 1) / 2, off = (rows * WHEEL_ROW_H - WHEEL_ROW_H) / 2;
    var base = Math.round(pos);
    var items = el.querySelectorAll('.wheel-i');
    for (var i = 0; i < items.length; i++) {
      var idx = base + (i - mid);
      items[i].style.top = ((idx - pos) * WHEEL_ROW_H + off) + 'px';
      items[i].textContent = pad(wmod(idx, range));
      items[i].className = (i === mid) ? 'wheel-i on' : 'wheel-i';
    }
    el.setAttribute('data-pos', pos);
  }

  /* 拖动状态：单指场景一个就够；touchmove 里 preventDefault，别让设置页跟着滚 */
  var wheelDrag = null;
  function onWheelTouch(ev) {
    if (ev.type === 'touchstart') {
      var t0 = ev.touches ? ev.touches[0] : null;
      var w = closest(ev.target, 'wheel', null);
      if (!w || !t0) return;
      if (w.__hcAnim) { cancelAnimationFrame(w.__hcAnim); w.__hcAnim = 0; }
      wheelDrag = { el: w, startY: t0.clientY, startPos: parseFloat(w.getAttribute('data-pos')) || 0, moved: false };
      return;
    }
    if (!wheelDrag) return;
    if (ev.type === 'touchmove') {
      var t = ev.touches ? ev.touches[0] : null;
      if (!t) return;
      var dy = wheelDrag.startY - t.clientY;
      if (Math.abs(dy) > 3) wheelDrag.moved = true;
      paintWheel(wheelDrag.el, wheelDrag.startPos + dy / WHEEL_ROW_H);
      ev.preventDefault();
      return;
    }
    /* touchend / touchcancel：吸附到最近一格，ease-out 滚完再写偏好 */
    var el = wheelDrag.el, from = parseFloat(el.getAttribute('data-pos')) || 0, moved = wheelDrag.moved;
    wheelDrag = null;
    if (!moved) return;
    var target = Math.round(from), t0 = Date.now();
    var step = function () {
      var k = Math.min(1, (Date.now() - t0) / 140);
      paintWheel(el, from + (target - from) * (1 - (1 - k) * (1 - k)));
      if (k < 1) { el.__hcAnim = requestAnimationFrame(step); return; }
      el.__hcAnim = 0;
      paintWheel(el, target);
      wheelCommit(el, target);
    };
    step();
  }

  /* 滚轮停稳：把这一列的值读出来，和另一列拼成总分钟写进偏好（setPref 会立即重评自动亮度规则） */
  function wheelCommit(el, target) {
    var key = el.getAttribute('data-key'), part = el.getAttribute('data-part');
    var val = wmod(target, parseInt(el.getAttribute('data-range'), 10) || 1);
    var total = briTimeMin(prefs()[key]);
    var h = Math.floor(total / 60) % 24, m = total % 60;
    if (part === 'h') h = val; else m = val;
    var nv = h * 60 + m;
    if (nv === total) return;
    setPref(key, nv);
    setBriLabel(key, pad(Math.floor(nv / 60) % 24) + ':' + pad(nv % 60));
  }

  /* 设置行的值 + 小窗里的值一起改（两个 id：行里 keyVal，小窗里 keyPickVal） */
  function setBriLabel(key, txt) {
    var lab = document.getElementById(key + 'Val');
    if (lab) lab.textContent = txt;
    var plab = document.getElementById(key + 'PickVal');
    if (plab) plab.textContent = txt;
  }

  /* ---------------- 数值小窗（picker 对话框） ---------------- */
  /* 设计原则：渐进披露——列表行只报当前值，控件（滚轮/滑瓣）只在用户要改时弹出来；
     小窗居中、不遮满屏；拖动即生效（改 = 应用），「完成」只负责关窗。 */
  var pickEls = null, pickKind = null, pickKey = null;

  function pickEnsure() {
    if (pickEls) return pickEls;
    var mask = document.createElement('div');
    mask.className = 'pick-mask';
    var box = document.createElement('div');
    box.className = 'pick-box';
    document.body.appendChild(mask);
    document.body.appendChild(box);
    /* 小窗不在 el.sheet/el.view 里，委托要另挂一份：滚轮触摸 + 滑瓣 input（同一套处理器） */
    ['touchstart', 'touchmove', 'touchend', 'touchcancel'].forEach(function (ev) { box.addEventListener(ev, onWheelTouch, false); });
    ['input', 'change'].forEach(function (ev) { box.addEventListener(ev, onBriInput, false); });
    mask.addEventListener('click', function () { closePick(); });
    box.addEventListener('click', function (ev) {
      var t = closest(ev.target, null, 'data-act');
      if (t && t.getAttribute('data-act') === 'pick-done') closePick();
    });
    pickEls = { mask: mask, box: box };
    return pickEls;
  }

  /** 小窗内容：time → 时/分滚轮（3 可见行，小窗不高）；其余 → 滑瓣（范围/步长/文案按 PICK_META） */
  function pickHtml(key) {
    var m = pickMeta(key);
    var title = esc(m.label);
    if (m.time) {
      var total = briTimeMin(prefs()[key]);
      var h = Math.floor(total / 60) % 24, mi = total % 60;
      return '<div class="pick-title">' + title + '</div>' +
        '<div class="pick-value" id="' + esc(key) + 'PickVal">' + timeText(total) + '</div>' +
        '<div class="wheel-row">' + wheelColHtml(key, 'h', 24, h, 3) +
        '<div class="wheel-col">:</div>' + wheelColHtml(key, 'm', 60, mi, 3) + '</div>' +
        '<button class="btn pick-done" data-act="pick-done">完成</button>';
    }
    var lo = m.min, hi = m.max, st = m.step || 1;
    var v = Math.max(lo, Math.min(hi, num(prefs()[key], lo)));
    return '<div class="pick-title">' + title + '</div>' +
      '<div class="pick-value" id="' + esc(key) + 'PickVal">' + esc(m.text(v)) + '</div>' +
      '<div class="pick-bri"><input class="slider" type="range" min="' + lo + '" max="' + hi + '" step="' + st + '" value="' + v +
      '" data-act="pref-range" data-key="' + esc(key) + '" style="--pct:' + Math.round((v - lo) / (hi - lo) * 100) + '%"></div>' +
      '<button class="btn pick-done" data-act="pick-done">完成</button>';
  }

  function openPick(key) {
    var e = pickEnsure();
    pickKey = key;
    pickKind = pickIsTime(key) ? 'time' : 'num';
    e.box.innerHTML = pickHtml(key);
    e.mask.className = 'pick-mask on';
    e.box.className = 'pick-box on';
    actLog('pick open ' + key);
  }

  function closePick() {
    if (!pickEls) return;
    pickEls.mask.className = 'pick-mask';
    pickEls.box.className = 'pick-box';
    pickKind = null; pickKey = null;
    actLog('pick close');
  }

  /* mqtt.js 的亮度命令走这里（桥 + 偏好一套逻辑，别两边各写一份）。
     HA 拖亮度 = 想让屏幕照着这个值亮，所以顺手退出熄屏/待机：
     否则待机里的压暗（dimCfg().brightness，默认 0.35）下一拍就把亮度改回去，
     HA 那边看起来「拖了没反应」。 */
  window.__hcBrightness = function () { return currentBrightPct(); };
  window.__hcSetBrightness = function (pct) {
    /* 先退熄屏（里面可能把自动亮度压回去），再设 HA 要的值：手动意图最后落地 */
    if (S.dimOn) exitDim();
    var v = setBrightPct(pct, true);
    return v;
  };

  var SEG_LABEL = {};
  var SEG_OPTS = {};

  function segRow(label, key, opts) {    SEG_LABEL[key] = label;
    SEG_OPTS[key] = opts;
    var cur = prefs()[key], h = '';
    opts.forEach(function (o) {
      var on = String(o.v) === String(cur);
      h += '<button class="seg' + (on ? ' on' : '') + '" data-act="pref" data-key="' + esc(key) +
        '" data-val="' + esc(String(o.v)) + '">' + esc(o.t) + '</button>';
    });
    return '<div class="set-row" data-row="' + esc(key) + '"><div class="set-k">' + esc(label) + '</div><div class="set-v">' + h + '</div></div>';
  }

  /** 只重画某一行的选项（重建整张弹层在老机器上会卡一下） */
  function repaintSegRow(key) {
    var host = settingsHost();
    if (!host) return;
    if (!(key in SEG_OPTS)) { repaintRangeRow(key); return; }   /* 滑瓣行：同步数值与填充，别重画成分段按钮 */
    var node = host.querySelector ? host.querySelector('[data-row="' + key + '"]') : null;
    if (!node) return;
    node.innerHTML = segRowInline(key);
  }

  /* 滑瓣/滚轮行同步：恢复默认设置等外部改动后，把控件位置和数值对齐 */
  function repaintRangeRow(key) {
    var host = settingsHost();
    if (!host || !host.querySelector) return;
    var m = pickMeta(key);
    var sl = host.querySelector('[data-act="pref-range"][data-key="' + key + '"]');
    if (sl) {
      var lo = num(sl.getAttribute('min'), m.min), hi = num(sl.getAttribute('max'), m.max);
      var cur = Math.max(lo, Math.min(hi, num(prefs()[key], lo)));
      sl.value = String(cur);
      sl.style.setProperty('--pct', Math.round((cur - lo) / (hi - lo) * 100) + '%');
      setBriLabel(key, pickText(key, cur));
      return;
    }
    /* 时间滚轮行：把两列滚回偏好值，HH:MM 标签跟着改 */
    if (m.time) {
      var total = briTimeMin(prefs()[key]);
      var whs = host.querySelectorAll ? host.querySelectorAll('.wheel[data-key="' + key + '"]') : [];
      for (var i = 0; i < whs.length; i++) {
        var v = whs[i].getAttribute('data-part') === 'h' ? Math.floor(total / 60) % 24 : total % 60;
        whs[i].setAttribute('data-pos', v);
        paintWheel(whs[i], v);
      }
      setBriLabel(key, timeText(total));
    }
  }

  function segRowInline(key) {
    var cur = prefs()[key], opts = SEG_OPTS[key] || [], h = '';
    opts.forEach(function (o) {
      var on = String(o.v) === String(cur);
      h += '<button class="seg' + (on ? ' on' : '') + '" data-act="pref" data-key="' + esc(key) +
        '" data-val="' + esc(String(o.v)) + '">' + esc(o.t) + '</button>';
    });
    return '<div class="set-k">' + esc(SEG_LABEL[key] || key) + '</div><div class="set-v">' + h + '</div>';
  }

  /* 设置页二级菜单：一级是这 8 个标签，点进去才是一组设置。
     以前 8 节全挤在一页里，找「电池保养」要在平板上滚两屏。 */
  var SETTINGS_TABS = [
    { id: 'ui', t: '外观', ico: 'sun' },
    { id: 'screen', t: '屏幕', ico: 'moon' },
    { id: 'music', t: '音乐', ico: 'music' },
    { id: 'batt', t: '电池', ico: 'battery' },
    { id: 'notify', t: '通知', ico: 'bell' },
    { id: 'plugins', t: '插件', ico: 'plug' },
    { id: 'conn', t: '连接', ico: 'wifi' },
    { id: 'upd', t: '升级', ico: 'refresh' },
    { id: 'store', t: '配置', ico: 'dots' },
    { id: 'about', t: '关于', ico: 'gear' }
  ];

  function settingsTabMeta(id) {
    for (var i = 0; i < SETTINGS_TABS.length; i++) if (SETTINGS_TABS[i].id === id) return SETTINGS_TABS[i];
    return SETTINGS_TABS[0];
  }

  function settingsTab() {
    var t = S.settingsTab;
    for (var i = 0; i < SETTINGS_TABS.length; i++) if (SETTINGS_TABS[i].id === t) return t;
    return 'ui';
  }

  /* 左侧分类栏：图标 + 名字，当前项用强调色底（iPadOS 设置那种左栏） */
  function settingsTabsHtml() {
    var cur = settingsTab(), h = '<div class="set-side">';
    SETTINGS_TABS.forEach(function (x) {
      h += '<button class="set-nav-i' + (x.id === cur ? ' on' : '') + '" data-act="settings-tab" data-val="' + x.id + '">' +
        svg(x.ico || 'list') + '<span>' + esc(x.t) + '</span></button>';
    });
    return h + '</div>';
  }

  function roomRowsHtml() {
    var hid = hiddenRooms(), h = '';
    cfg.rooms.forEach(function (r) {
      var off = hid.indexOf(r.id) > -1;
      h += '<div class="p-row"><div class="p-name">' + svg(r.icon || 'sofa') + esc(r.name) + '</div>' +
        '<button class="p-sw' + (off ? '' : ' on') + '" data-act="room-toggle:' + esc(r.id) + '">' +
        (off ? '已隐藏' : '显示中') + '</button></div>';
    });
    return h;
  }

  /** 「配置」页：把本地配置存成文件 / 备份进 HA 账户（具体收口在 store.js）
      账户里的备份按设备分开（键名带设备标识），只手动备份、手动恢复，开机不自动拉。 */
  function storeSectionHtml() {
    var S2 = window.HCStore;
    if (!S2) return '<div class="set-sec">配置中枢没加载（store.js 缺失）</div>';
    var st = S2.status();
    var dev = S2.deviceTag ? S2.deviceTag() : '';
    var h = '<div class="set-sec">配置</div>' +
      '<div class="p-row"><div class="p-name">保存成文件</div><button class="btn" data-act="store-file">存到平板</button></div>' +
      '<div class="p-row"><div class="p-name">从文件恢复</div><button class="btn" data-act="store-load">读取</button></div>' +
      '<div class="set-sec">HA 账户（按设备分开备份）</div>' +
      '<div class="cfg-desc">本设备备份键：<span class="mono">' + esc(st.ns) + '</span>' + (dev ? '' : '') + '</div>' +
      '<div class="cfg-desc">' + (st.remoteRich
        ? '本设备已备份 ' + st.remoteRich + ' 项（' + st.remoteAt + '）'
        : '本设备还没备份过（别的设备的备份不会动）') + '</div>' +
      '<div class="p-row"><div class="p-name">备份到 HA 账户</div><button class="btn" data-act="store-push">备份</button></div>' +
      '<div class="p-row"><div class="p-name">从本设备备份恢复</div><button class="btn" data-act="store-pull">恢复</button></div>' +
      '<div class="set-row"><div class="set-k">备份方式</div><div class="set-v"><b>只手动备份 / 恢复，不会自动上传或自动恢复</b></div></div>' +
      (st.msg ? '<div class="cfg-desc">上次：' + esc(st.msg) + '</div>' : '');
    return h;
  }

  /* 息屏显示：列出待机页上能显示的内容 + 歌词字号设置项 + 基于当前视口的预览。
   * 内容行只读（像 iPadOS「关于」那样），歌词字号走 segRow；预览按 window.innerWidth/Height 缩样。 */
  function dimContentHtml() {
    var p = prefs();
    var sz = num(p.lyricSize, 36);
    var h = '<div class="set-sec">息屏显示</div>' +
      infoRow('时钟', '整屏正中 · ' + (p.night ? '夜间抬到上方' : '居中')) +
      infoRow('日期', '月日 · 星期') +
      infoRow('天气', p.wxOn ? '显示' : '隐藏') +
      infoRow('电量', '百分比 + 充电闪电') +
      infoRow('正在播放', p.autoDim ? '放歌时补一条（封面/曲名/艺术家/进度）' : '不显示') +
      infoRow('歌词', '当前行 + 下一行 · 字号 ' + sz + 'px') +
      pickRowHtml('lyricSize') +
      dimPreviewHtml();
    return h;
  }

  /* 预览：按当前视口（innerWidth×innerHeight）缩样，画一个迷你待机页布局。
   * 时钟字号按视口比例缩（220px 基准 → 视口高度比例），歌词字号用设置值缩样。 */
  function dimPreviewHtml() {
    var w = window.innerWidth || 1024;
    var h = window.innerHeight || 768;
    var p = prefs();
    var sz = num(p.lyricSize, 36);
    /* 时钟基准 220px 在 768 高视口上；按视口高度比例缩到预览里 */
    var clockScale = Math.round(220 * (h / 768) / 4);
    var lyricScale = Math.round(sz * (h / 768) / 4);
    var d = new Date();
    var time = pad(d.getHours()) + ':' + pad(d.getMinutes());
    var date = (d.getMonth() + 1) + '月' + d.getDate() + '日 · ' + WD[d.getDay()];
    var html = '<div class="set-sec">预览 · ' + w + '×' + h + '</div>' +
      '<div class="dim-preview" style="width:' + Math.round(w / 6) + 'px;height:' + Math.round(h / 6) + 'px;background:#000">' +
      '<div class="dim-preview-clock" style="font-size:' + clockScale + 'px;font-weight:700;color:#fff">' + esc(time) + '</div>' +
      '<div class="dim-preview-date" style="font-size:' + Math.round(clockScale / 4) + 'px;color:rgba(255,255,255,.42)">' + esc(date) + '</div>' +
      '<div class="dim-preview-lyric" style="font-size:' + lyricScale + 'px;color:rgba(255,255,255,.92)">' + esc('当前行示例') + '</div>' +
      '</div>';
    return html;
  }

  /** 二级菜单：每个标签页自己的内容（segRow / 外部模块一节都照旧） */
  function settingsSectionHtml(tab) {
    var p = prefs();
    if (tab === 'plugins') return pluginsSectionHtml();
    if (tab === 'store') return storeSectionHtml();
    if (tab === 'ui') {
      return '<div class="set-sec">显示</div>' +
        pickRowHtml('cols') +
        segRow('卡片大小', 'size', [{ v: 'sm', t: '紧凑' }, { v: 'md', t: '标准' }, { v: 'lg', t: '大' }]) +
        segRow('传感器卡片', 'sensors', [{ v: true, t: '显示' }, { v: false, t: '隐藏' }]) +
        segRow('离线设备', 'offline', [{ v: true, t: '隐藏' }, { v: false, t: '保留' }]) +
        segRow('皮肤', 'theme', [{ v: 'dark', t: '深色' }, { v: 'light', t: '明亮' }]) +
        pickRowHtml('fontScale') +
        segRow('卡片名字字号', 'labelFs', [{ v: 0, t: '跟随' }, { v: 10, t: '小' }, { v: 12, t: '中' }, { v: 14, t: '大' }]) +
        segRow('环百分比字号', 'pctFs', [{ v: 15, t: '大' }, { v: 13, t: '中' }, { v: 11, t: '小' }]) +
        segRow('圆角', 'radius', [{ v: 'sm', t: '小' }, { v: 'md', t: '中' }, { v: 'lg', t: '大' }]) +
        segRow('无障碍大按钮', 'a11y', [{ v: true, t: '开' }, { v: false, t: '关' }]) +
        '<div class="set-sec">闹钟</div>' +
        segRow('闹钟', 'alarmOn', [{ v: true, t: '开' }, { v: false, t: '关' }]) +
        pickRowHtml('alarmTime') +
        '<div class="set-sec">交互</div>' +
        segRow('点一下卡片', 'tap', [{ v: 'toggle', t: '直接开关' }, { v: 'sheet', t: '打开面板' }]) +
        pickRowHtml('undo') +
        '<div class="set-sec">房间</div>' + roomRowsHtml() +
        '<div class="cfg-actions"><button class="btn" data-act="room-reset">恢复默认房间</button>' +
        '<button class="btn" data-act="names-reset">恢复默认名称</button></div>';
    }
    if (tab === 'screen') {
      return '<div class="set-sec">屏幕</div>' +
        segRow('空闲自动调暗', 'autoDim', [{ v: true, t: '开' }, { v: false, t: '关' }]) +
        pickRowHtml('dimBri') +
        segRow('离家熄屏 · 回家亮屏', 'awayScreen', [{ v: true, t: '开' }, { v: false, t: '关' }]) +
        pickRowHtml('awayOff') +
        screenAuthRow() +
        pickRowHtml('bright') +
        '<div class="set-sec">自动亮度</div>' +
        segRow('夜间自动调暗', 'autoBriNight', [{ v: true, t: '开' }, { v: false, t: '关' }]) +
        pickRowHtml('nightBriStart') +
        pickRowHtml('nightBriEnd') +
        pickRowHtml('nightBri') +
        segRow('离家自动调暗', 'autoBriAway', [{ v: true, t: '开' }, { v: false, t: '关' }]) +
        pickRowHtml('awayBri') +
        segRow('光线传感器自动亮度', 'briSensor', [{ v: true, t: '开' }, { v: false, t: '关' }]) +
        segRow('夜间调暗', 'night', [{ v: true, t: '开' }, { v: false, t: '关' }]) +
        segRow('防烧屏位移', 'burn', [{ v: true, t: '开' }, { v: false, t: '关' }]) +
        segRow('待机天气', 'wxOn', [{ v: true, t: '开' }, { v: false, t: '关' }]) +
        segRow('关闭系统动画', 'animOff', [{ v: true, t: '开' }, { v: false, t: '关' }]) +
        dimContentHtml();
    }
    if (tab === 'music') {
      return '<div class="set-sec">负一屏音乐</div>' +
        '<div class="set-row"><div class="set-k">音乐</div><div class="set-v">' +
        '<button class="btn" data-act="music-cfg">' + esc(musicKindLabel(musicNow().kind)) + ' · 设置</button>' +
        '<button class="btn" data-act="music-open">打开</button></div></div>' +
        '<div class="set-sec">Home Assistant</div>' +
        '<div class="set-row"><div class="set-k">HA 播放歌单</div><div class="set-v">' +
        '<button class="btn" data-act="ha-pl">' + esc(haPlLabel()) + '</button></div></div>';
    }
    if (tab === 'batt') {
      return '<div class="set-sec">电池保养</div>' +
        segRow('自动保养', 'battGuard', [{ v: true, t: '开' }, { v: false, t: '关' }]) +
        segRow('软件停充', 'battSoft', [{ v: true, t: '开' }, { v: false, t: '关' }]) +
        '<div class="set-row"><div class="set-k">充电开关</div><div class="set-v">' +
        '<button class="btn" data-act="batt-switch">' + esc(battSwitchLabel()) + '</button></div></div>' +
        pickRowHtml('battLow') +
        pickRowHtml('battHigh') +
        '<div class="set-row"><div class="set-k">硬保护</div><div class="set-v"><b>≥' + BATT_RAIL_HIGH + '% 断电 · ≤' + BATT_RAIL_LOW + '% 通电</b></div></div>' +
        '<div class="set-row"><div class="set-k">最近动作</div><div class="set-v">' + esc(battLastLabel()) + '</div></div>';
    }
    if (tab === 'notify') return window.HCNotify ? window.HCNotify.sectionHtml() : '<div class="set-sec">通知</div><div class="sheet-desc">这个版本没有通知模块。</div>';
    if (tab === 'conn') {
      var h = '<div class="set-sec">Home Assistant</div>' +
        '<div class="cfg-actions"><button class="btn primary" data-act="open-cfg">HA 地址与令牌</button>' +
        '<button class="btn" data-act="diag-open">连接诊断</button></div>';
      h += '<div class="set-sec">设备列表</div>' +
        '<div class="cfg-actions"><button class="btn primary" data-act="ent-refresh">刷新设备列表</button></div>' +
        segRow('定时刷新', 'entRefresh', [{ v: 0, t: '关' }, { v: 5, t: '5 分钟' }, { v: 15, t: '15 分钟' }, { v: 30, t: '30 分钟' }]);
      /* MQTT 节点（panel/js/mqtt.js）：由它自己渲染一节 */
      if (window.HCMqtt) h += window.HCMqtt.sectionHtml();
      return h;
    }
    if (tab === 'upd') {
      /* 升级（panel/js/update.js）：整块由它自己渲染 */
      if (window.HCUpdate) return window.HCUpdate.sectionHtml();
      return '<div class="set-sec">升级</div><div class="sheet-desc">这个版本没有升级模块。</div>';
    }
    if (tab === 'about') {
      return '<div class="set-sec">系统性能</div>' +
        segRow('CPU 调度', 'cpuPerf', [{ v: true, t: '性能' }, { v: false, t: '默认' }]) +
        '<div class="set-sec">电池优化</div>' +
        segRow('忽略电池优化', 'battWhitelist', [{ v: true, t: '开' }, { v: false, t: '关' }]) +
        '<div class="set-sec">这台平板</div>' + aboutRowsHtml() + memInfoRow() +
        '<div class="set-sec">插件脚本</div>' +
        segRow('加载插件脚本', 'pluginOn', [{ v: true, t: '开' }, { v: false, t: '关' }]) +
        '<div class="cfg-desc">开启后启动时从 HA 用户数据键 <b>homecontrol.plugin</b> 拉一段 JS 执行' +
        '（可用 HCStore.wsCall 发 WS 请求、改 DOM）。脚本写错只影响它自己，不会弄坏面板。</div>' +
        '<div class="set-sec">维护</div>' +
        '<div class="cfg-actions"><button class="btn" data-act="pref-reset">恢复默认设置</button>' +
        '<button class="btn" data-act="panel-reload">重新加载面板</button></div>' +
        diagLogHtml();
    }
    return '';
  }

  /** 诊断日志：文件位置 + 大小 + 上传/另存/清空（实际干活在 panel/js/diaglog.js） */
  function diagLogHtml() {
    var d = window.HCDiag;
    var h = '<div class="set-sec">诊断日志</div>';
    if (!d) return h + '<div class="cfg-desc">这个版本没有诊断日志模块。</div>';
    var st = d.status();
    h += infoRow('日志文件', st.file);
    h += infoRow('大小', (Math.round(st.size / 102.4) / 10) + ' KB' +
      (st.pending ? ' · 上次异常退出，还没上传' : ''));
    h += '<div class="cfg-actions">' +
      '<button class="btn primary" data-act="log-upload">上传到 HA</button>' +
      '<button class="btn" data-act="log-export">存成文件</button>' +
      '<button class="btn" data-act="log-clear">清空</button></div>';
    if (st.msg) h += '<div class="cfg-desc">上次：' + esc(st.msg) + '</div>';
    return h;
  }

  /** 诊断日志的三个动作 */
  function diagAction(act) {
    var d = window.HCDiag;
    if (!d) { toast('这个版本没有诊断日志'); return; }
    if (act === 'log-upload') {
      toast('正在上传日志…');
      d.upload(function (ok, msg) { toast(msg); setTimeout(openSettingsView, 120); });
      return;
    }
    if (act === 'log-export') {
      d.exportFile(function (ok, msg) { toast(msg); setTimeout(openSettingsView, 120); });
      return;
    }
    if (act === 'log-clear') {
      d.clear(function (ok, msg) { toast(msg); setTimeout(openSettingsView, 120); });
      return;
    }
  }

  /* 关于页：只读信息行（像 iPadOS「通用 → 关于本机」那样） */
  function infoRow(k, v) {
    return '<div class="set-row"><div class="set-k">' + esc(k) + '</div><div class="set-v set-v-text">' + esc(v) + '</div></div>';
  }

  function aboutRowsHtml() {
    var ha = (cfg && cfg.ha) || {}, tiles = 0;
    (cfg.rooms || []).forEach(function (r) { tiles += (r.tiles || []).length; });
    var ua = navigator.userAgent || '', m = ua.match(/Chrome\/([0-9.]+)/);
    /* 电量：苹果风「百分比 + 是否充电」，拿不到就写「未知」 */
    var si = selfInfo(), batt;
    if (si.battery < 0) batt = '未知';
    else batt = si.battery + '%' + (si.charging ? ' · 充电中' : '');
    return infoRow('版本', appVer()) +
      infoRow('连接', S.real ? '真实 HA · ' + (haHttpBase(ha.url || '') || '未设置') : '模拟数据') +
      infoRow('电量', batt) +
      infoRow('布局', (cfg.rooms || []).length + ' 个房间 · ' + tiles + ' 张卡') +
      infoRow('实体', Object.keys(S.states || {}).length + ' 个') +
      infoRow('视口', window.innerWidth + '×' + window.innerHeight + ' @' + (window.devicePixelRatio || 1) + 'x') +
      infoRow('内核', (m ? m[1] : '未知') + ' · WebView');
  }

  /* 系统内存/交换信息（P4）：读 AndroidBridge.memInfo() */
  function memInfoRow() {
    try {
      if (typeof AndroidBridge !== 'undefined' && AndroidBridge.memInfo) {
        var info = JSON.parse(AndroidBridge.memInfo());
        var totalMB = Math.round((info.memTotal || 0) / 1024);
        var availMB = Math.round((info.memAvailable || 0) / 1024);
        var swapMB = Math.round((info.swapTotalKB || 0) / 1024);
        return infoRow('内存', totalMB + ' MB 总 / ' + availMB + ' MB 可用') +
          infoRow('交换分区', info.swapOn ? (swapMB + ' MB') : '未启用');
      }
    } catch (e) { }
    return '';
  }

  function panelSheetHtml() {
    var tab = settingsTab(), meta = settingsTabMeta(tab);
    var html = '<div class="set-head"><button class="set-back" data-act="close">' + svg('back') + '<span>返回</span></button></div>';
    html += '<div class="set-shell">' + settingsTabsHtml() +
      '<div class="set-main"><div class="set-title">' + esc(meta.t) + '</div>' +
      settingsSectionHtml(tab) + '</div></div>';
    /* 插件预览的真卡面要等插入 DOM 后才能量尺寸补画（所有 panelSheetHtml 调用点都覆盖） */
    setTimeout(mktPreviewPaint, 0);
    return html;
  }

  /** 弹层打开时，把后面那张大网格暂时冻住：遮罩挡住了它，重绘它纯属浪费 */
  function freezeGrid(on) {
    if (!el.grid) return;
    el.grid.style.visibility = on ? 'hidden' : '';
    if (el.editBar) el.editBar.style.visibility = on ? 'hidden' : '';
    if (el.topbar) el.topbar.style.visibility = on ? 'hidden' : '';
    if (el.toolbar) el.toolbar.style.visibility = on ? 'hidden' : '';
    /* 弹层打开时整块背景换成不透明纯黑：HwUI 走「颜色填充」快路径，
       不再为了 .58 的遮罩去合成后面那张大网格 */
    if (el.app) el.app.style.background = on ? 'var(--bg-deep)' : '';
    document.body.className = on ? 'sheet-open' : '';
  }


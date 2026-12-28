/* hc-dim：从 app.js 纯搬迁（行为不变） */
'use strict';

  /* ---------------- 上墙省电：空闲变暗 / 夜间调暗（防烧屏，也避免半夜刺眼） ---------------- */
  function dimCfg() {
    var d = cfg.dim || {};
    return {
      idleSec: d.idleSec == null ? 90 : d.idleSec,
      nightStart: d.nightStart == null ? 23 : d.nightStart,
      nightEnd: d.nightEnd == null ? 7 : d.nightEnd,
      nightIdleSec: d.nightIdleSec == null ? 20 : d.nightIdleSec,
      /* 遮罩现在永远是纯黑（config.js 的 level/nightLevel 不再影响背景，只剩背光这一档） */
      level: d.level == null ? 0.88 : d.level,
      nightLevel: d.nightLevel == null ? 0.95 : d.nightLevel,
      /* 暗屏亮度以前没透传：enterDim 只能一直用兜底 0.35，config.js 里的 dim.brightness 形同虚设 */
      brightness: d.brightness == null ? 0.35 : d.brightness
    };
  }

  function isNight() {
    if (!prefs().night) return false;
    var c = dimCfg(), h = new Date().getHours();
    return c.nightStart <= c.nightEnd ? (h >= c.nightStart && h < c.nightEnd)
      : (h >= c.nightStart || h < c.nightEnd);
  }

  function scheduleDim() {
    if (!prefs().autoDim) return;
    var c = dimCfg();
    var sec = isNight() ? c.nightIdleSec : c.idleSec;
    clearTimeout(S.dimTimer);
    if (sec <= 0) return;
    S.dimTimer = setTimeout(enterDim, sec * 1000);
  }

  /* 背光：只作用本窗口，退出时传 -1 恢复系统亮度 */
  function setBacklight(v) {
    var b = window.AndroidBridge;
    if (b && b.setBrightness) { try { b.setBrightness(v); } catch (e) { } }
  }

  function enterDim() {
    /* 背光优先级（2026-12-17 需求）：夜间/离家自动调暗 ＞ 空闲遮罩亮度。
       规则命中时遮罩背光跟着规则走（夜间 5% 就是真 5%，不再被遮罩兜底的 35% 顶掉）；
       没有规则命中才用「空闲调暗亮度」偏好 dimBri（设置页可配，默认 35%）。 */
    var sig = autoBriWant();
    actLog('dim enter' + (sig ? ' ' + sig : ''));
    S.briAutoReal = null;                        /* 遮罩态泵不碰亮度；exitDim 时再按规则重评 */
    setBacklight(sig ? parseInt(sig.split(':')[1], 10) / 100 : Math.max(1, Math.min(100, num(prefs().dimBri, 35))) / 100);
    if (S.sheetItem || S.sheetEntity) { scheduleDim(); return; }
    if (el.dim) {
      /* 纯黑不透明：以前按 level/nightLevel 写成半透明，底下卡片的残影会透出来 */
      el.dim.style.background = '#000';
      el.dim.className = 'dim show';
    }
    S.dimOn = true;
    if (window.DimScreen) window.DimScreen.show();
    if (el.dimTime) {
      var d = new Date();
      el.dimTime.textContent = pad(d.getHours()) + ':' + pad(d.getMinutes());
    }
  }

  function exitDim() {
    if (S.dimOn) actLog('dim exit');
    var pb = num(prefs().bright, 100);
    setBacklight(pb / 100);
    autoBriPump(false);       /* 规则还生效就立刻重新压上（enterDim 把 briAutoReal 清空了） */
    if (!S.dimOn) return;
    S.dimOn = false;
    if (window.DimScreen) window.DimScreen.hide();
    if (el.dim) el.dim.className = 'dim';
    scheduleDim();
  }

  /* 夜间静默重载：老设备内存有限，长期点亮容易越用越卡，每天 reload 一次释放 WebView */
  function maybeNightlyReload() {
    var h = cfg.reloadHour == null ? 4 : cfg.reloadHour;
    var d = new Date();
    if (d.getHours() !== h) return;
    var key = d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
    try {
      if (localStorage.getItem('hc.reload') === key) return;
      localStorage.setItem('hc.reload', key);
    } catch (e) { return; }
    setTimeout(function () { location.reload(); }, 4000);
  }
  /* 防烧屏：确定性轮换整体位移。静态的时钟/卡片边框不会一直压在同一个物理像素上。
   * 13×13 偏移循环覆盖 ±12px（maxShift=2）；refreshEveryMin 是低频整页刷新，
   * 补充消除 LCD 残影，默认 90 分钟。transform 只作用 #app 合成层，不触发整页布局；
   * 只 translate 不 scale——露出的边与 body 同色，缩放反而会裁掉内边距里的内容。 */
  function burnRefreshDue(now) {
    var min = num(cfg.burnIn && cfg.burnIn.refreshEveryMin, 0);
    return min > 0 && now - S.refreshAt >= min * 60000;
  }

  function startPixelShift() {
    if (!prefs().burn) return;
    var bi = cfg.burnIn || {};
    var every = Math.max(10, num(bi.shiftEverySec, 60));
    var max = Math.min(2, Math.max(1, num(bi.maxShift, 2)));
    /* 不 scale：位移露出的边是 body 的 --bg，与页面同色、看不见（dim/sheet 等
       弹层都是 #app 的兄弟节点，不受 transform 影响）；scale 反而把 #app 的
       24px 内边距压薄，负向位移时裁掉时钟/右缘按钮（左上角缺块的根因）。
       只 translate：内边距 24 ≥ 位移 12 + 余量 12。 */
    var app = document.getElementById('app');
    if (!app) return;
    startBurnRefresh();
    var step = function () {
      /* 暗屏时整页重栅格毫无意义（遮罩盖着，画面也没内容在变） */
      if (S.dimOn) return;
      var now = Date.now();
      /* 可选刷新先于位移，避免同一 tick 同时做两件重绘工作。 */
      if (burnRefreshDue(now)) {
        S.refreshAt = now;
        S.shiftIndex = 0;
        location.reload();
        return;
      }
      var idx = S.shiftIndex % BURN_IN_OFFSETS.length;
      S.shiftIndex = (S.shiftIndex + 1) % BURN_IN_OFFSETS.length;
      var dx = BURN_IN_OFFSETS[idx][0] * max;
      var dy = BURN_IN_OFFSETS[idx][1] * max;
      app.style.transform = 'translate(' + dx + 'px,' + dy + 'px)';
      actLog('shift ' + dx + ',' + dy);
    };
    step();
    S.shiftTimer = setInterval(step, every * 1000);
  }

  /* 周期性整页刷新是可选的补充机制，不单独开定时器，避免与位移定时器叠加。
   * 这里只记录起始时间；到期判断由 startPixelShift() 的 tick 统一执行。 */
  function startBurnRefresh() {
    S.refreshAt = Date.now();
  }

function bindDim() {
    /* 唤醒的那一下不能穿透到下面的卡片：唤醒后 400ms 内的指针事件一律吞掉 */
    var swallowUntil = 0;
    var guard = function (ev) {
      if (new Date().getTime() < swallowUntil) {
        if (ev && ev.preventDefault) ev.preventDefault();
        if (ev && ev.stopPropagation) ev.stopPropagation();
        return true;
      }
      return false;
    };
    var wake = function (ev) {
      if (guard(ev)) return;
      briGraceTouch();   /* 用户在：宽限期内自动调暗不压亮度 */
      if (S.dimOn) {
        swallowUntil = new Date().getTime() + 400;
        if (ev && ev.preventDefault) ev.preventDefault();
        if (ev && ev.stopPropagation) ev.stopPropagation();
        exitDim();
        return;
      }
      scheduleDim();
    };
    document.addEventListener('touchstart', wake, true);
    document.addEventListener('touchend', wake, true);
    document.addEventListener('mousedown', wake, true);
    document.addEventListener('mouseup', wake, true);
    document.addEventListener('click', wake, true);
    document.addEventListener('keydown', wake, true);
    window.addEventListener('blur', function () { scheduleDim(); });
    scheduleDim();
  }

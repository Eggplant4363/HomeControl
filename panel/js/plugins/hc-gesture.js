/* hc-gesture.js — 灯卡面统一手势总线（全体 9 面共用，不再各面私挂 document 监听）。
 * 规则（一处定义、全面生效）：
 *  1) 单一所有权：一次触摸归手指下最顶的卡面（总线唯一分派，杜绝九面互抢同一 click）；
 *  2) 点按 = 开/关：真卡走宿主 toggle，缩样走演示 paint；拖拽 = 调亮度：真卡本地先画 +
 *     140ms 限流提交 + 松手补发，缩样只本地演示不发命令；
 *  3) 拖拽阈值：真卡 4px、缩样 12px（点按抖动到不了阈值）；拖拽期间 preventDefault，页面不跟滑；
 *  4) 拖拽轴随形：声明 ringR 的环形面 = 转圈（角度→亮度），其余面 = 竖拖（轨道/svg 矩形顶 100 底 0）；
 *  5) 编辑态整体让位宿主；拖后 500ms 吞 click 防误触 toggle。
 * 面插件只需 HC.gesture.register({face, drag, ringR?, ringCY?, trackSel?, local, paint})。
 * 约束：Chrome 51/60 —— ES5、不用 filter/mix-blend。 */
(function () {
  var HC = window.HC;
  if (!HC || HC.gesture) return;
  var api = HC.api;
  var PKEY = 'hc.lvpct';
  var lastPct = loadPct();
  var holdAt = {};                 /* 实体 → 拖后防回弹窗口（挡过渡灯爬坡中间值） */
  var lastDragAt = 0;
  var lastTouchAt = 0;
  var active = null;
  var faces = [];

  function loadPct() {
    try {
      var o = JSON.parse(localStorage.getItem(PKEY) || '{}');
      return o && typeof o === 'object' ? o : {};
    } catch (e) { return {}; }
  }
  function rememberPct(ent, p) {
    if (!ent || lastPct[ent] === p) return;
    lastPct[ent] = p;
    try { localStorage.setItem(PKEY, JSON.stringify(lastPct)); } catch (e) { }
  }
  function pctOf(attrs, on, ent) {
    if (!on) return 0;
    if (attrs.brightness != null) { rememberPct(ent, api.lightPct(attrs)); return lastPct[ent]; }
    return lastPct[ent] || 100;
  }
  function entOf(node) {
    while (node && node !== document) {
      if (node.getAttribute) {
        var e = node.getAttribute('data-entity');
        if (e) return e;
      }
      node = node.parentNode;
    }
    return '';
  }
  function hasClass(n, c) {
    var w = n.getAttribute ? n.getAttribute('class') : null;
    return !!w && (' ' + w + ' ').indexOf(' ' + c + ' ') > -1;
  }
  function closestTile(n) {
    while (n && n !== document) {
      if (hasClass(n, 'tile')) return n;
      n = n.parentNode;
    }
    return null;
  }
  function sendBri(ent, p) {
    if (!ent) return;
    rememberPct(ent, p);
    api.callService('light', 'turn_on', { entity_id: ent, brightness_pct: p }).then(null, function () { });
  }
  /* 面 paint 钩子用：拖拽期间本地手感优先；held = 防回弹窗口内（关/离线推送不受窗口挡） */
  function dragging(tile) { return !!(active && active.tile === tile); }
  function held(ent, on) {
    var t = holdAt[ent];
    if (!t) return false;
    if (on && Date.now() < t) return true;
    delete holdAt[ent];
    return false;
  }

  /* 触点 → 亮度百分比：ringR 面按环心角度（顶=0 顺时针），其余按矩形竖比（顶=100 底=0） */
  function pctAt(pt, f) {
    var svg = f.node.querySelector('.lv1-svg') || f.node.querySelector('.lfx-svg');
    if (!svg) return null;
    var rc = svg.getBoundingClientRect();
    if (!rc.width) return null;
    var u = rc.width / 100;
    var p;
    if (f.def.drag === 'ring') {
      var cx = rc.left + rc.width / 2;
      var cy = rc.top + rc.height / 2 - ((f.def.ringCY || 50) - 50) * (rc.height / 100);
      var dx = pt.clientX - cx, dy = pt.clientY - cy;
      var rr = Math.sqrt(dx * dx + dy * dy) / u;
      var R = f.def.ringR || 45;
      if (rr < R - 14 || rr > R + 14) return null;   /* 只认环带内 */
      var deg = Math.atan2(dy, dx) * 180 / Math.PI;
      p = Math.round(((deg + 90 + 360) % 360) / 3.6);
    } else {
      var tr = f.def.trackSel ? f.node.querySelector(f.def.trackSel) : svg;
      var tc = tr ? tr.getBoundingClientRect() : rc;
      if (!tc.height) return null;
      var frac = (tc.bottom - pt.clientY) / tc.height;
      if (frac < 0) frac = 0;
      if (frac > 1) frac = 1;
      p = Math.round(frac * 100);
    }
    if (p < 1) p = 1;
    if (p > 100) p = 100;
    return p;
  }

  function onDown(ev) {
    if (ev.touches && ev.touches.length > 1) return;
    /* 真机 touchend 后会合成兼容鼠标事件：不挡的话一次点按触发两次切换=回弹 */
    var isTouch = !ev.type || ev.type.indexOf('touch') === 0;
    if (isTouch) lastTouchAt = Date.now();
    else if (Date.now() - lastTouchAt < 700) return;
    if (HC.isEditing && HC.isEditing()) return;
    var pt = ev.touches ? ev.touches[0] : ev;
    var nw = ev.target, hit = null, pv = false;
    while (nw && nw !== document) {
      if (!hit) {
        for (var i = 0; i < faces.length; i++) {
          if (hasClass(nw, faces[i].face)) { hit = { def: faces[i], node: nw }; break; }
        }
      } else if (!pv && (hasClass(nw, 'mkt-pv') || hasClass(nw, 'mkt-card'))) {
        pv = true;
      }
      if (hit && pv) break;
      nw = nw.parentNode;
    }
    if (!hit) return;
    active = { def: hit.def, node: hit.node, tile: closestTile(hit.node), pv: pv,
      ent: pv ? '' : entOf(hit.node),
      x: pt.clientX, y: pt.clientY, moved: false, pct: null, sentAt: 0, sentPct: -1 };
  }
  function onMove(ev) {
    if (!active) return;
    /* 缩样（插件页缩样卡）不接手势：preventDefault 会抢走整页滚动（用户反馈插件页滑不动）；
       缩样交互只保留 click 通道演示开关，拖拽让位给页面滚动 */
    if (active.pv) return;
    /* 拖拽有效期内每个 touchmove 都 preventDefault（不等阈值）：
       否则 Chromium 先起 pan，之后事件 cancelable=false，页面偷走手势带着整页滑 */
    if (ev.cancelable) ev.preventDefault();
    var pt = ev.touches ? ev.touches[0] : ev;
    if (!active.moved) {
      var dx = pt.clientX - active.x, dy = pt.clientY - active.y;
      var th = active.pv ? 144 : 16;               /* 缩样 12px，真卡 4px */
      if (dx * dx + dy * dy < th) return;
      active.moved = true;
    }
    var p = pctAt(pt, active);
    if (p == null) return;
    active.pct = p;
    if (active.def.local) active.def.local(active.node, p);   /* 本地先画，手感不卡网络 */
    var now = Date.now();
    if (!active.pv && now - active.sentAt >= 140) {
      active.sentAt = now; active.sentPct = p; sendBri(active.ent, p);
    }
  }
  function onUp() {
    if (!active) return;
    var a = active; active = null;
    if (!a.moved) return;                          /* 没动 = 点按，click 通道接管 */
    lastDragAt = Date.now();                       /* 吞 click，别误触 toggle/演示 */
    if (!a.pv) {
      holdAt[a.ent] = Date.now() + 2500;
      if (a.pct != null && a.pct !== a.sentPct) sendBri(a.ent, a.pct);
    }
  }
  function onClickCap(ev) {
    if (Date.now() - lastDragAt < 500) ev.stopPropagation();
  }
  /* 缩样点按演示：只认自家卡面类（单一所有权在 click 通道同样成立） */
  function onDemoClick(ev) {
    var nw = ev.target;
    while (nw && nw !== document) {
      if (hasClass(nw, 'mkt-pv') || hasClass(nw, 'mkt-card')) {
        var tile = nw.querySelector ? nw.querySelector('.tile') : null;
        if (tile && tile.__pv) {
          var hitFace = false;
          for (var i = 0; i < faces.length; i++) {
            if (tile.querySelector('.' + faces[i].face)) {
              tile.__demoOn = tile.__demoOn === undefined ? false : !tile.__demoOn;
              faces[i].paint(tile, tile.__demoOn ? 'on' : 'off', {});
              hitFace = true;
              break;
            }
          }
          /* 无手势语义的脸（默认/默认半高）：走 __pvPid 绑定的 def 的 paint 做演示切换，
             否则预览点按无反应（宿主 toggle 对预览实体直接 return 防误发 HA 命令） */
          if (!hitFace && HC.__pvPid) {
            var pid = HC.__pvPid[tile.getAttribute('data-entity')];
            for (var j = 0; j < HC.defs.length; j++) {
              if (HC.defs[j].id === pid && HC.defs[j].paint) {
                tile.__demoOn = tile.__demoOn === undefined ? false : !tile.__demoOn;
                HC.defs[j].paint(tile, tile.__demoOn ? 'on' : 'off', {});
                break;
              }
            }
          }
        }
        return;
      }
      nw = nw.parentNode;
    }
  }
  var bound = 0;
  function ensure() {
    if (bound) return;
    bound = 1;
    document.addEventListener('touchstart', onDown, false);
    /* document 级 touchmove 在 Chromium 56+ 默认 passive：不显式非被动，preventDefault 无效 */
    document.addEventListener('touchmove', onMove, { passive: false });
    document.addEventListener('touchend', onUp, false);
    document.addEventListener('touchcancel', onUp, false);
    /* 鼠标通道（桌面浏览器预览用）：onDown/onMove 本就兼容非 touch 事件 */
    document.addEventListener('mousedown', onDown, false);
    document.addEventListener('mousemove', onMove, false);
    document.addEventListener('mouseup', onUp, false);
    document.addEventListener('click', onClickCap, true);
    document.addEventListener('click', onDemoClick, false);
  }

  HC.gesture = {
    register: function (f) { ensure(); faces.push(f); },
    pctOf: pctOf,
    entOf: entOf,
    rememberPct: rememberPct,
    dragging: dragging,
    held: held,
    lastPct: lastPct          /* read-only reference: face paint judges "has brightness memory" */
  };
})();

/* 灯插件「光柱」（备选卡面 1/5）：1×1 竖向亮度柱——细轨淡槽 + 内嵌暖色渐变柱，柱高=亮度，
 * 柱身可拖（按住竖拖即调亮度，本地先画、限流提交、松手补发，拖后短窗防回弹）；
 * 整卡可点切换；非 1×1 与灯组弃权，回落宿主模板。
 * 设计语言（SF Symbols 式）：单线圆头描边、单一暖色重音、光以渐变呈现。
 * 约束：Chrome 51/60 —— 不用 flex gap、不用内联元素边框/背景盒，装饰走 SVG；增量更新走 paint 钩子。 */
(function () {
  var HC = window.HC;
  if (!HC) return;
  var api = HC.api;
  var PKEY = 'hc.lvpct';            /* 与光晕环共用亮度记忆：换风格不丢亮度 */
  var lastPct = loadPct();
  var holdAt = {};
  var lastDragAt = 0;
  var drag = null;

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
  function q(node, role) { return node.querySelector('[data-role="' + role + '"]'); }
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
  function closestLBar(n) {
    while (n && n !== document) {
      var c = n.getAttribute ? n.getAttribute('class') : null;
      if (c && (' ' + c + ' ').indexOf(' lbar ') > -1) return n;
      n = n.parentNode;
    }
    return null;
  }
  function closestTile(n) {
    while (n && n !== document) {
      var c = n.getAttribute ? n.getAttribute('class') : null;
      if (c && (' ' + c + ' ').indexOf(' tile ') > -1) return n;
      n = n.parentNode;
    }
    return null;
  }
  function sendBri(ent, p) {
    if (!ent) return;
    rememberPct(ent, p);
    api.callService('light', 'turn_on', { entity_id: ent, brightness_pct: p }).then(null, function () { });
  }
  /* 触点 y → 柱上百分比：轨道矩形内按下才认，顶=100 底=0 */
  var TOP = 16, H = 68;
  function pctAtPoint(pt, track) {
    var rc = track.getBoundingClientRect();
    if (!rc.height) return null;
    var frac = (rc.bottom - pt.clientY) / rc.height;
    if (frac < 0) frac = 0;
    if (frac > 1) frac = 1;
    var p = Math.round(frac * 100);
    if (p < 1) p = 1;
    if (p > 100) p = 100;
    return p;
  }
  function fillGeom(rect, p) {
    var h = H * p / 100;
    rect.setAttribute('y', (TOP + H - h).toFixed(1));
    rect.setAttribute('height', h.toFixed(1));
    rect.style.opacity = p > 0 ? '' : '0';
  }
  var lastTouchAt = 0;
  function onDown(ev) {
    if (ev.touches && ev.touches.length > 1) return;
    var isTouch = !ev.type || ev.type.indexOf('touch') === 0;
    if (isTouch) lastTouchAt = Date.now();
    else if (Date.now() - lastTouchAt < 700) return;
    var pt = ev.touches ? ev.touches[0] : ev;
    var lb = closestLBar(ev.target);
    if (!lb) return;
    /* 预览样本也起拖（本地演示调亮度、不发命令），但拖拽阈值放宽到 12px：
       手指点按的抖动到不了阈值 = 点按，留给点击演示；过阈值 = 拖拽，页面不跟滑 */
    var pv = false;
    var nw = ev.target;
    while (nw && nw !== document) {
      var cw = nw.getAttribute ? nw.getAttribute('class') : null;
      if (cw && ((' ' + cw + ' ').indexOf(' mkt-pv ') > -1 || (' ' + cw + ' ').indexOf(' mkt-card ') > -1)) { pv = true; break; }
      nw = nw.parentNode;
    }
    if (HC.isEditing && HC.isEditing()) return;
    var track = lb.querySelector('.lbar-track');
    if (!track) return;
    drag = { node: lb, tile: closestTile(lb), track: track, ent: pv ? '' : entOf(lb),
      x: pt.clientX, y: pt.clientY, moved: false, pv: pv, pct: null, sentAt: 0, sentPct: -1 };
  }
  function onMove(ev) {
    if (!drag) return;
    /* 拖拽有效期内每个 touchmove 都 preventDefault（不等 4px 阈值）：
       否则 Chromium 先起 pan，之后事件 cancelable=false，页面偷走手势带着整页滑 */
    if (ev.cancelable) ev.preventDefault();
    var pt = ev.touches ? ev.touches[0] : ev;
    if (!drag.moved) {
      var dx = pt.clientX - drag.x, dy = pt.clientY - drag.y;
      if (dx * dx + dy * dy < (drag.pv ? 144 : 16)) return;   /* 预览缩样 12px 阈值，真卡 4px */
      drag.moved = true;
    }
    var p = pctAtPoint(pt, drag.track);
    if (p == null) return;
    drag.pct = p;
    fillGeom(q(drag.node, 'lbarfill') || drag.track, p);
    var now = Date.now();
    if (now - drag.sentAt >= 140) {
      drag.sentAt = now; drag.sentPct = p; sendBri(drag.ent, p);
    }
  }
  function onUp() {
    if (!drag) return;
    var d = drag; drag = null;
    if (!d.moved) return;
    lastDragAt = Date.now();
    holdAt[d.ent] = Date.now() + 2500;
    if (d.pct != null && d.pct !== d.sentPct) sendBri(d.ent, d.pct);
  }
  function onClickCap(ev) {
    if (Date.now() - lastDragAt < 500) ev.stopPropagation();
  }
  document.addEventListener('click', onClickCap, true);
  var docBound = 0;
  function bindDrag(node) {
    if (node.__lbDrag) return;
    node.__lbDrag = 1;
    if (!docBound) {
      docBound = 1;
      document.addEventListener('touchstart', onDown, false);
      /* document 级 touchmove 在 Chromium 56+ 默认 passive：不显式非被动，preventDefault 无效 */
      document.addEventListener('touchmove', onMove, { passive: false });
      document.addEventListener('touchend', onUp, false);
      document.addEventListener('touchcancel', onUp, false);
      document.addEventListener('mousedown', onDown, false);
      document.addEventListener('mousemove', onMove, false);
      document.addEventListener('mouseup', onUp, false);
    }
  }

  HC.define({
    id: 'hc.card.light.bar', name: '光柱', version: '1.0.0', kind: 'bundled',
    meta: { caps: [], sizes: [[1, 1]] },
    match: function (tile) { return tile.type === 'light'; },
    html: function (tile, st, attrs, size) {
      if (size && !(size.span === 1 && size.rows === 1)) return '';
      if (attrs && (attrs.entity_members || []).length) return '';
      var on = st === 'on';
      var p = pctOf(attrs, on, tile.entity);
      return '<div class="lbar" data-act="toggle">' +
        '<div class="lfx-core"><svg class="lfx-svg" viewBox="0 0 100 100">' +
        '<defs><linearGradient id="gbar" x1="0" y1="1" x2="0" y2="0">' +
        '<stop offset="0" style="stop-color:rgb(var(--lv-warm))" stop-opacity="0.95"/>' +
        '<stop offset="1" style="stop-color:rgb(var(--lv-warm))" stop-opacity="0.25"/>' +
        '</linearGradient></defs>' +
        '<rect class="lbar-track" x="42" y="14" width="16" height="72" rx="8"/>' +
        '<rect class="lbar-fill" data-role="lbarfill" fill="url(#gbar)" x="45" width="10" rx="5" y="84" height="0"' +
        (p > 0 ? '' : ' style="opacity:0"') + '/>' +
        '</svg></div></div>';
    },
    paint: function (node, st, attrs) {
      bindDrag(node);
      var ent = entOf(node);
      if (drag && drag.tile === node) return;
      var on = st === 'on';
      var na = api.isNa(st);
      if (on && !na) {
        if (holdAt[ent] && Date.now() < holdAt[ent]) return;
      } else if (holdAt[ent]) {
        delete holdAt[ent];
      }
      var p = na ? 0 : pctOf(attrs, on, ent);
      var fill = q(node, 'lbarfill');
      if (fill) fillGeom(fill, p);
    }
  });

  /* 插件页预览：单击 = 开/关演示（tap-only 面没有拖拽，直接走 click；
     演示态存节点上，首点切到「关」；真卡不在 .mkt-pv 里，不受影响） */
  var me = HC.defs[HC.defs.length - 1];
  document.addEventListener('click', function (ev) {
    var nw = ev.target;
    while (nw && nw !== document) {
      var cw = nw.getAttribute ? nw.getAttribute('class') : null;
      if (cw && ((' ' + cw + ' ').indexOf(' mkt-pv ') > -1 || (' ' + cw + ' ').indexOf(' mkt-card ') > -1)) {
        var tile = nw.querySelector ? nw.querySelector('.tile') : null;
        if (tile && tile.__pv && tile.querySelector('.lbar')) {
          tile.__demoOn = tile.__demoOn === undefined ? false : !tile.__demoOn;
          var ent = entOf(tile);
          me.paint(tile, tile.__demoOn ? 'on' : 'off', ent ? (api.attrsOf(ent) || {}) : {});
        }
        return;
      }
      nw = nw.parentNode;
    }
  }, false);
})();
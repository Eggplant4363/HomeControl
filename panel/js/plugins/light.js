/* 灯卡插件（0.7.178 重新设计）：1×1「光晕亮度环」——环是亮度计（无亮度的灯开=满环），
 * 中心灯泡字形 + 光晕随亮度呼吸，整卡可点切换（开关态靠环色与灯泡，不放角标）；
 * 环带可拖：按住环画圈即调亮度（本地先画、限流提交、松手补发，拖后短窗防回弹）；
 * 非 1×1 尺寸与灯组弃权，回落宿主模板。
 * 约束：Chrome 51/60 —— 不用 flex gap、不用内联元素边框/背景盒，装饰走 SVG；增量更新走 paint 钩子。 */
(function () {
  var HC = window.HC;
  if (!HC) return;
  var api = HC.api;
  var BULB = (window.ICONS && window.ICONS.bulb) || '';
  var R = 45, C = 2 * Math.PI * R;   /* 环半径与周长（viewBox 100） */
  var PKEY = 'hc.lvpct';            /* 亮度记忆落盘：冷启动关→开不闪 100%（HA turn_on 也恢复上次亮度） */
  var lastPct = loadPct();          /* 坡道中间值也会写，但收敛那帧是最后一笔，记忆自然落在真值 */
  var holdAt = {};                   /* 实体 → 拖后防回弹窗口 */
  var lastDragAt = 0;                /* 拖结束时刻：500ms 内吞掉 click，别误触 toggle */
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
    if (!on) return 0;                      /* 关灯 = 环 0%，亮度属性残留不参与 */
    /* 读数分支认 attrs.brightness != null：hasBri 走 supported_color_modes，
       乐观 patch 置 on 的窗口里 brightness 还是 null，lightPct 会把 null 当默认 255 画成 100 */
    if (attrs.brightness != null) { rememberPct(ent, api.lightPct(attrs)); return lastPct[ent]; }
    return lastPct[ent] || 100;             /* 无真读数：用记忆值；纯开关灯没记忆才满环 */
  }
  function q(node, role) { return node.querySelector('[data-role="' + role + '"]'); }
  /* 整卡钩子的 body 被宿主包在 .t-surf 里，data-entity 在更外层的 .tile 上：一路向上找 */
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
  function closestLv(n) {
    while (n && n !== document) {
      var c = n.getAttribute ? n.getAttribute('class') : null;
      if (c && (' ' + c + ' ').indexOf(' lv1 ') > -1) return n;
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
    rememberPct(ent, p);                    /* 拖到的值先记住：HA 过渡慢，下次开灯直接画它 */
    api.callService('light', 'turn_on', { entity_id: ent, brightness_pct: p }).then(null, function () { });
  }
  /* 触点 → 环上百分比：中心角度顺时针映射 0..100，只认环带内按下 */
  function pctAtPoint(pt, svg) {
    var rc = svg.getBoundingClientRect();
    if (!rc.width) return null;
    var cx = rc.left + rc.width / 2, cy = rc.top + rc.height / 2;
    var dx = pt.clientX - cx, dy = pt.clientY - cy;
    var rr = Math.sqrt(dx * dx + dy * dy) / (rc.width / 100);   /* viewBox 单位半径 */
    if (rr < R - 14 || rr > R + 14) return null;
    var deg = Math.atan2(dy, dx) * 180 / Math.PI;
    var p = Math.round(((deg + 90 + 360) % 360) / 3.6);
    if (p < 1) p = 1;
    if (p > 100) p = 100;
    return p;
  }
  function localPaint(node, p) {
    var prog = q(node, 'lv1prog');
    if (prog) {
      var dash = C * p / 100;
      prog.setAttribute('stroke-dasharray', dash.toFixed(1) + ' ' + (C - dash).toFixed(1));
      prog.style.opacity = '';
    }
    var txt = q(node, 'lv1pct');
    if (txt) txt.textContent = p + '%';
  }
  var lastTouchAt = 0;
  function onDown(ev) {
    if (ev.touches && ev.touches.length > 1) return;
    /* 真机 touchend 后会合成兼容鼠标事件（mousedown/up）：不挡的话一次点按触发两次切换=回弹 */
    var isTouch = !ev.type || ev.type.indexOf('touch') === 0;
    if (isTouch) lastTouchAt = Date.now();
    else if (Date.now() - lastTouchAt < 700) return;
    var pt = ev.touches ? ev.touches[0] : ev;
    var lv = closestLv(ev.target);
    /* 预览样本：点预览框任意位置（含 padding）都算点卡面，别只认环本体 */
    if (!lv) {
      var nw = ev.target;
      while (nw && nw !== document) {
        var cw = nw.getAttribute ? nw.getAttribute('class') : null;
        /* 整张条目卡都可点：预览框或名字行点哪都算 */
        if (cw && ((' ' + cw + ' ').indexOf(' mkt-pv ') > -1 || (' ' + cw + ' ').indexOf(' mkt-card ') > -1)) { lv = nw.querySelector('.lv1'); break; }
        nw = nw.parentNode;
      }
    }
    if (!lv) return;
    /* 预览样本不拖拽，只认单击演示 */
    if (lv.__pvSample) {
      drag = { node: lv, tile: null, svg: null, ent: '', moved: false, tapOnly: true,
        x: pt.clientX, y: pt.clientY, pct: null, sentAt: 0, sentPct: -1 };
      return;
    }
    /* 编辑态：拖卡换位置归宿主 dragStart 管，环不参与亮度拖拽
       （否则编辑态按住环带会真发 turn_on 改亮度）；问 HC.isEditing 拿权威状态 */
    if (HC.isEditing && HC.isEditing()) return;
    drag = { node: lv, tile: closestTile(lv), svg: lv.querySelector('.lv1-svg'), ent: entOf(lv),
      x: pt.clientX, y: pt.clientY, moved: false, pct: null, sentAt: 0, sentPct: -1 };
  }
  function onMove(ev) {
    if (!drag || drag.tapOnly) return;
    /* 拖拽有效期内每个 touchmove 都 preventDefault（不等 4px 阈值）：
       否则 Chromium 先起 pan，之后事件 cancelable=false，页面偷走手势带着整页滑 */
    if (ev.cancelable) ev.preventDefault();
    var pt = ev.touches ? ev.touches[0] : ev;
    if (!drag.moved) {
      var dx = pt.clientX - drag.x, dy = pt.clientY - drag.y;
      if (dx * dx + dy * dy < 16) return;   /* 没动 = 点按，留给宿主 toggle */
      drag.moved = true;
    }
    var p = pctAtPoint(pt, drag.svg);
    if (p == null) return;
    drag.pct = p;
    localPaint(drag.node, p);               /* 本地先画，手感不卡网络 */
    var now = Date.now();
    if (now - drag.sentAt >= 140) {
      drag.sentAt = now; drag.sentPct = p; sendBri(drag.ent, p);
    }
  }
  function onUp() {
    if (!drag) return;
    var d = drag; drag = null;
    if (d.tapOnly) {
      /* 插件页预览样本：单击 = 开/关演示切换，就地重写卡面观感 */
      d.node.__pvOn = !d.node.__pvOn;
      var on = d.node.__pvOn;
      var p = d.node.__pvPct == null ? 71 : d.node.__pvPct;
      var dash = C * p / 100;
      var prog = d.node.querySelector('[data-role="lv1prog"]');
      if (prog) { prog.setAttribute('stroke-dasharray', dash.toFixed(1) + ' ' + (C - dash).toFixed(1)); prog.style.opacity = on ? '' : '0'; }
      var base = on ? 0.10 + 0.22 * p / 100 : 0;
      var gr = [['lv1g1', 0.45], ['lv1g2', 0.7], ['lv1g3', 1]];
      for (var gi = 0; gi < gr.length; gi++) {
        var g = d.node.querySelector('[data-role="' + gr[gi][0] + '"]');
        if (g) g.setAttribute('fill-opacity', (base * gr[gi][1]).toFixed(2));
      }
      var bulb = d.node.querySelector('[data-role="lv1bulb"]');
      if (bulb) bulb.setAttribute('class', on ? 'lv1-bulb on' : 'lv1-bulb');
      var txt = d.node.querySelector('[data-role="lv1pct"]');
      if (txt) txt.textContent = on ? p + '%' : '';
      return;
    }
    if (!d.moved) return;
    lastDragAt = Date.now();
    holdAt[d.ent] = Date.now() + 2500;      /* 过渡灯回包不拽手感 */
    if (d.pct != null && d.pct !== d.sentPct) sendBri(d.ent, d.pct);
  }
  /* 拖完那一下别触发整卡 toggle（click 捕获里拦掉） */
  function onClickCap(ev) {
    if (Date.now() - lastDragAt < 500) ev.stopPropagation();
  }
  document.addEventListener('click', onClickCap, true);
  var docBound = 0;
  function bindDrag(node) {
    if (node.__lvDrag) return;
    node.__lvDrag = 1;
    /* 统一挂 document：预览框 padding 上点按目标是 .mkt-pv 盒，
       它是 .tile 的祖先，事件不会冒泡到挂在 .tile 上的监听 */
    if (!docBound) {
      docBound = 1;
      document.addEventListener('touchstart', onDown, false);
      /* document 级 touchmove 在 Chromium 56+ 默认 passive：不显式非被动，preventDefault 无效 */
      document.addEventListener('touchmove', onMove, { passive: false });
      document.addEventListener('touchend', onUp, false);
      document.addEventListener('touchcancel', onUp, false);
      /* 鼠标通道（桌面浏览器预览用）：onDown/onMove 本就兼容非 touch 事件 */
      document.addEventListener('mousedown', onDown, false);
      document.addEventListener('mousemove', onMove, false);
      document.addEventListener('mouseup', onUp, false);
    }
  }

  HC.define({
    id: 'hc.card.light.halo', name: '光晕环', version: '2.0.0', kind: 'bundled',
    meta: { caps: [], sizes: [[1, 1], [2, 2]],
      /* 插件自定的设置项：宿主只给面板，值存 hc.pcfg，paint 里自己应用 */
      settings: [
        { k: 'fs', n: '百分比字号', o: [[11, '小'], [13, '中'], [15, '大']], d: 13 },
        { k: 'fw', n: '字重', o: [['400', '细'], ['700', '粗']], d: '700' }
      ] },
    match: function (tile) { return tile.type === 'light'; },
    html: function (tile, st, attrs, size) {
      /* 等比放大：1×1 与 2×2（缩放档）都接，SVG 随盒子等比缩放；其余尺寸/灯组落宿主 */
      if (size && !((size.span === 1 && size.rows === 1) || (size.span === 2 && size.rows === 2))) return '';
      if (attrs && (attrs.entity_members || []).length) return '';  /* 灯组等专用大卡 */
      var on = st === 'on';
      var p = pctOf(attrs, on, tile.entity);
      var dash = C * p / 100;
      /* dash=0 时 round 线帽会在起点画一个圆点：环为 0 就整条隐藏。
         必须写真正的内联 style——原来拼在引号外的 ';opacity:0' 是坏语法，
         解析器只当成垃圾属性，新环要等 paint 补救才隐形，重建时序差一帧
         就露出 0% 圆点（进/出编辑模式时用户看到的亮点） */
      var pv = p > 0 ? '' : ' style="opacity:0"';
      return '<div class="lv1" data-act="toggle">' +
        '<div class="lv1-core"><svg class="lv1-svg" viewBox="0 0 100 100">' +
        '<circle class="lv1-ring" data-role="lv1trk" cx="50" cy="50" r="45"/>' +
        '<circle class="lv1-prog" data-role="lv1prog" cx="50" cy="50" r="45" transform="rotate(-90 50 50)"' +
        ' stroke-dasharray="' + dash.toFixed(1) + ' ' + (C - dash).toFixed(1) + '"' + pv + '/>' +
        '<circle class="lv1-glow" data-role="lv1g3" cx="50" cy="50" r="10" fill-opacity="0"/>' +
        '<circle class="lv1-glow" data-role="lv1g2" cx="50" cy="50" r="17" fill-opacity="0"/>' +
        '<circle class="lv1-glow" data-role="lv1g1" cx="50" cy="50" r="24" fill-opacity="0"/>' +
        /* 字形中心对准环心（path y 3.6..21.2 → 中心 12.4，translate y = 50-12.4）：关时无读数也居中 */
        '<g class="lv1-bulb' + (on ? ' on' : '') + '" data-role="lv1bulb" transform="translate(38,37.6)">' + BULB + '</g>' +
        '<text class="lv1-pct" data-role="lv1pct" x="50" y="86" text-anchor="middle"></text>' +
        '</svg></div></div>';
    },
    paint: function (node, st, attrs) {
      bindDrag(node);
      var ent = entOf(node);
      /* 拖拽期与拖后窗口：本地手感优先，HA 回包不覆盖（paint 的 node 是 .tile 根） */
      if (drag && drag.tile === node) return;
      var on = st === 'on';
      var na = api.isNa(st);
      /* 防回弹窗口只挡「过渡灯爬坡的中间亮度值」；关/离线是确定态，窗口内到达也必须
         立刻画并清窗口——否则刚调完百分比再关灯，off 推送被吞掉，卡面停在旧开态 */
      if (on && !na) {
        if (holdAt[ent] && Date.now() < holdAt[ent]) return;
      } else if (holdAt[ent]) {
        delete holdAt[ent];
      }
      var p = na ? 0 : pctOf(attrs, on, ent);
      var dash = C * p / 100;
      var prog = q(node, 'lv1prog');
      if (prog) {
        var s = dash.toFixed(1) + ' ' + (C - dash).toFixed(1);
        if (prog.getAttribute('stroke-dasharray') !== s) prog.setAttribute('stroke-dasharray', s);
        var po = p > 0 ? '' : '0';
        if ((prog.style.opacity || '') !== po) prog.style.opacity = po;
      }
      /* 三环同心伪渐变：中心亮边缘淡，避免硬边圆盘 */
      var base = on && !na ? 0.10 + 0.22 * p / 100 : 0;
      var gr = [['lv1g1', 0.45], ['lv1g2', 0.7], ['lv1g3', 1]];
      for (var gi = 0; gi < gr.length; gi++) {
        var g = q(node, gr[gi][0]);
        if (g) {
          var go = (base * gr[gi][1]).toFixed(2);
          if (g.getAttribute('fill-opacity') !== go) g.setAttribute('fill-opacity', go);
        }
      }
      var bulb = q(node, 'lv1bulb');
      if (bulb) {
        var bc = on ? 'lv1-bulb on' : 'lv1-bulb';
        if (bulb.getAttribute('class') !== bc) bulb.setAttribute('class', bc);
      }
      var txt = q(node, 'lv1pct');
      if (txt) {
        /* 关 = 不写读数（环轨常显读「没有亮度」，字形居中）；开但无真读数不硬写数 */
        var t = na ? '离线' : (on && (attrs.brightness != null || lastPct[ent]) ? p + '%' : '');
        if ((txt.textContent || '') !== t) txt.textContent = t;
        /* 插件自己的设置：字号 / 字重（宿主 HC.cfg 合并默认值） */
        if (window.HC && window.HC.cfg) {
          var cfg = window.HC.cfg('hc.card.light.halo', ent);
          var fs = cfg.fs ? +cfg.fs : 0;
          if (fs) txt.style.fontSize = fs + 'px';
          if (cfg.fw) txt.style.fontWeight = cfg.fw;
        }
      }
    }
  });
})();

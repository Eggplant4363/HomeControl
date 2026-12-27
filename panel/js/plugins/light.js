/* 灯卡插件族：一种灯卡 = 一个注册插件（风格候选），编辑态→风格 逐卡手选。
 * 7 种卡面：光晕 halo / 亮度环 ring / 光带 band / 色温 ct / 灯罩 shade / 流光 flow / 灯组 group。
 * 约束：Chrome 51/60 —— 不用 flex gap、不用内联元素边框/背景盒，装饰走 SVG/字形/块级 div；
 * 增量更新走 paint 钩子（updateTile 状态推送时调用），值没变不写 DOM。 */
(function () {
  var HC = window.HC;
  if (!HC) return;
  var api = HC.api;
  var BULB = (window.ICONS && window.ICONS.bulb) || '';

  /* 默认卡面（注册序第一 = 「自动」命中它）：数值 + 亮度条骨架 */
  HC.define({
    id: 'hc.card.light', name: '灯卡', version: '1.2.0', kind: 'bundled',
    meta: { caps: ['bri'], fallback: true },
    match: function (tile) { return tile.type === 'light'; },
    mid: function () {
      return '<div class="t-val" data-role="val"></div>' + api.barHtml();
    },
    val: function (tile, st, attrs) {
      if (api.isNa(st)) return '离线';
      /* 开/关不写文字：电源钮就是状态；只有亮度这种真数值才显示 */
      if (!api.hasBri(attrs)) return '';
      return (st === 'on' ? api.lightPct(attrs) : 0) + '<span class="u">%</span>';
    }
  });

  function on(st) { return st === 'on'; }
  function bri01(attrs, st) {
    if (!api.hasBri(attrs)) return on(st) ? 1 : 0;
    return Math.max(0, Math.min(1, api.num(attrs.brightness, 0) / 255));
  }
  function pct(attrs, st) { return Math.round(bri01(attrs, st) * 100); }
  /* 色温位置：mireds 越小越暖 → 0=暖 1=冷；不支持色温返回 null */
  function ctPos(attrs) {
    var ct = api.num(attrs.color_temp, NaN);
    if (isNaN(ct)) return null;
    var lo = api.num(attrs.min_mireds, 150), hi = api.num(attrs.max_mireds, 500);
    return Math.max(0, Math.min(1, (hi - ct) / Math.max(1, hi - lo)));
  }

  /* 头部：名称/副行/电源钮走 data-role 钩子由 updateTile 维护；图标区让给变体本体 */
  function head(tile) {
    return '<div class="tile-head lv-head">' +
      '<div class="t-id"><div class="t-name" data-role="cardname"></div>' +
      '<div class="t-sub" data-role="sub"></div></div>' +
      '<button class="t-power" data-act="toggle" title="开关">' + api.svg('power') + '</button>' +
      '</div>';
  }

  /* 灯泡字形嵌进自定义 SVG（24 viewBox 缩放到 64 坐标系中心） */
  function bulbG(cx, cy, s, cls) {
    return '<g class="' + (cls || 'lv-bulb') + '" transform="translate(' + (cx - 12 * s) + ',' + (cy - 12 * s) + ') scale(' + s + ')">' + BULB + '</g>';
  }
  /* 光晕：三层同心圆，无渐变 defs（避免多卡 id 冲突），透明度由 paint 给 */
  function glow(cx, cy, r) {
    /* 初始 fill-opacity 写属性（paint 会改）；CSS 里别设同名属性，会盖掉表现属性 */
    return '<circle class="lv-glow" data-role="lvg1" cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="rgb(var(--lv-warm))" fill-opacity="0"/>' +
      '<circle class="lv-glow" data-role="lvg2" cx="' + cx + '" cy="' + cy + '" r="' + (r * 0.66) + '" fill="rgb(var(--lv-warm))" fill-opacity="0"/>' +
      '<circle class="lv-glow" data-role="lvg3" cx="' + cx + '" cy="' + cy + '" r="' + (r * 0.38) + '" fill="rgb(var(--lv-warm))" fill-opacity="0"/>';
  }
  function haloSvg(cx, cy, r, s) {
    return '<svg class="lv-svg" viewBox="0 0 64 64">' + glow(cx, cy, r) + bulbG(cx, cy, s) + '</svg>';
  }

  /* ---------- 1 光晕 ---------- */
  function haloPaint(node, st, attrs) {
    var b = on(st) ? 0.25 + 0.75 * bri01(attrs, st) : 0;
    setOp(node, 'lvg1', b * 0.3); setOp(node, 'lvg2', b * 0.45); setOp(node, 'lvg3', b * 0.6);
    setCls(node, 'lv-bulb', on(st) ? 'lv-bulb on' : 'lv-bulb');
  }
  HC.define({
    id: 'hc.card.light.halo', name: '灯卡·光晕', version: '1.0.0', kind: 'bundled',
    meta: { caps: ['bri'], sizes: ['1x1'] },
    match: function (tile) { return tile.type === 'light'; },
    html: function (tile, st, attrs, o) {
      if (o.half) return '';   /* 半高列表行弃权，落回宿主模板 */
      var body = o.tiny
        ? '<div class="t-core lv-core">' + haloSvg(32, 26, 24, 1.4) + '</div>' +
          '<div class="t-line" data-role="cardname"></div>'
        : head(tile) +
          '<div class="tile-mid"><div class="lv-wrap">' + haloSvg(32, 32, 28, 1.7) +
          '<div class="t-val lv-val" data-role="val"></div></div></div>';
      return body;
    },
    val: function (tile, st, attrs) {
      if (api.isNa(st)) return '离线';
      if (!api.hasBri(attrs)) return '';
      return (st === 'on' ? pct(attrs, st) : 0) + '<span class="u">%</span>';
    },
    paint: function (node, st, attrs) {
      haloPaint(node, st, attrs);
    }
  });

  /* ---------- 2 亮度环 ---------- */
  function ringSvg(big) {
    var r = big ? 26 : 22;
    return '<svg class="lv-svg lv-ring" viewBox="0 0 64 64">' +
      '<circle cx="32" cy="32" r="' + r + '" fill="none" stroke="rgba(var(--surf),.5)" stroke-width="5"/>' +
      '<circle data-role="lvr" cx="32" cy="32" r="' + r + '" fill="none" stroke="rgb(var(--lv-warm))" stroke-width="5" ' +
      'stroke-linecap="round" transform="rotate(-90 32 32)"/>' +
      '<text data-role="lrt" x="32" y="36" text-anchor="middle" class="lv-ring-t"></text></svg>';
  }
  function ringPaint(node, st, attrs) {
    var r = node.querySelector('[data-role="lvr"]');
    var t = node.querySelector('[data-role="lrt"]');
    if (!r) return;
    var c = 2 * Math.PI * 26;
    var v = node.querySelector('[data-role="lvr"]');
    var rr = parseFloat(v.getAttribute('r'));
    var circ = 2 * Math.PI * rr;
    var b = on(st) ? bri01(attrs, st) : 0;
    var off = (circ * (1 - b)).toFixed(1);
    if (v.getAttribute('stroke-dashoffset') !== off) {
      v.setAttribute('stroke-dasharray', circ.toFixed(1));
      v.setAttribute('stroke-dashoffset', off);
    }
    if (t) {
      var txt = api.isNa(st) ? '离线' : (api.hasBri(attrs) ? pct(attrs, st) + '%' : (on(st) ? '开' : '关'));
      if (t.textContent !== txt) t.textContent = txt;
    }
  }
  HC.define({
    id: 'hc.card.light.ring', name: '灯卡·亮度环', version: '1.0.0', kind: 'bundled',
    meta: { caps: ['bri'], sizes: ['2x2'] },
    match: function (tile) { return tile.type === 'light'; },
    html: function (tile, st, attrs, o) {
      if (o.half) return '';
      var core = o.tiny
        ? '<div class="t-core lv-core">' + ringSvg(false) + '</div><div class="t-line" data-role="cardname"></div>'
        : head(tile) + '<div class="tile-mid"><div class="lv-wrap">' + ringSvg(true) + '</div></div>';
      return core;
    },
    paint: ringPaint
  });

  /* ---------- 3 光带 ---------- */
  function bandHtml() {
    return '<div class="lv-band"><i data-role="lvband"></i></div>';
  }
  function bandPaint(node, st, attrs) {
    var b = node.querySelector('[data-role="lvband"]');
    if (!b) return;
    var w = (on(st) ? bri01(attrs, st) * 100 : 0).toFixed(0) + '%';
    if (b.style.width !== w) b.style.width = w;
  }
  HC.define({
    id: 'hc.card.light.band', name: '灯卡·光带', version: '1.0.0', kind: 'bundled',
    meta: { caps: ['bri'], sizes: ['2x1'] },
    match: function (tile) { return tile.type === 'light'; },
    html: function (tile, st, attrs, o) {
      if (o.half) return '';
      if (o.tiny) {
        return '<div class="t-core lv-core">' + haloSvg(32, 24, 22, 1.3) + bandHtml() + '</div>' +
          '<div class="t-line" data-role="cardname"></div>';
      }
      return head(tile) + '<div class="tile-mid"><div class="lv-wrap">' + bandHtml() +
        '<div class="t-val lv-val" data-role="val"></div></div></div>';
    },
    val: function (tile, st, attrs) {
      if (api.isNa(st)) return '离线';
      if (!api.hasBri(attrs)) return '';
      return (st === 'on' ? pct(attrs, st) : 0) + '<span class="u">%</span>';
    },
    paint: function (node, st, attrs) { bandPaint(node, st, attrs); haloPaint(node, st, attrs); }
  });

  /* ---------- 4 色温暖冷条 ---------- */
  function ctHtml() {
    return '<div class="lv-ct"><i data-role="lvctdot"></i></div>';
  }
  function ctPaint(node, st, attrs) {
    var dot = node.querySelector('[data-role="lvctdot"]');
    var band = node.querySelector('[data-role="lvband"]');
    var p = ctPos(attrs);
    if (dot) {
      var x = p == null ? -1 : (on(st) ? p * 100 : -1);
      var w = x < 0 ? '' : x.toFixed(0) + '%';
      if (dot.style.left !== w) dot.style.left = w;
      /* 样式表里是 display:none，清空内联盖不掉，得显式写 block */
      dot.style.display = x < 0 ? 'none' : 'block';
    }
    if (band) {
      /* 不支持色温的灯回退成亮度填充 */
      var bw = (on(st) ? bri01(attrs, st) * 100 : 0).toFixed(0) + '%';
      if (band.style.width !== bw) band.style.width = bw;
    }
  }
  HC.define({
    id: 'hc.card.light.ct', name: '灯卡·色温', version: '1.0.0', kind: 'bundled',
    meta: { caps: ['ct'], sizes: ['2x1'], pref: 5 },
    match: function (tile) { return tile.type === 'light'; },
    html: function (tile, st, attrs, o) {
      if (o.half) return '';
      if (o.tiny) {
        return '<div class="t-core lv-core">' + haloSvg(32, 24, 22, 1.3) + ctHtml() + '</div>' +
          '<div class="t-line" data-role="cardname"></div>';
      }
      return head(tile) + '<div class="tile-mid"><div class="lv-wrap">' + ctHtml() +
        '<div class="t-val lv-val" data-role="val"></div></div></div>';
    },
    val: function (tile, st, attrs) {
      if (api.isNa(st)) return '离线';
      if (ctPos(attrs) != null) return Math.round(api.num(attrs.color_temp, 0)) + '<span class="u">mireds</span>';
      if (!api.hasBri(attrs)) return '';
      return (st === 'on' ? pct(attrs, st) : 0) + '<span class="u">%</span>';
    },
    paint: function (node, st, attrs) { ctPaint(node, st, attrs); haloPaint(node, st, attrs); }
  });

  /* ---------- 5 灯罩筒灯 ---------- */
  function shadeSvg() {
    return '<svg class="lv-svg lv-shade" viewBox="0 0 64 64">' +
      '<polygon data-role="lvcone" points="26,30 38,30 50,58 14,58" fill="rgb(var(--lv-warm))" fill-opacity="0"/>' +
      '<path data-role="lvshade" d="M22 18h20l4 12H18z" class="lv-shade-b"/>' +
      '</svg>';
  }
  function shadePaint(node, st, attrs) {
    var c = node.querySelector('[data-role="lvcone"]');
    if (c) {
      var o = on(st) ? 0.12 + 0.5 * bri01(attrs, st) : 0;
      var s = o.toFixed(2);
      if (c.getAttribute('fill-opacity') !== s) c.setAttribute('fill-opacity', s);
    }
    setCls(node, 'lv-shade-b', on(st) ? 'lv-shade-b on' : 'lv-shade-b');
  }
  HC.define({
    id: 'hc.card.light.shade', name: '灯卡·灯罩', version: '1.0.0', kind: 'bundled',
    meta: { caps: ['bri'], sizes: ['2x2'] },
    match: function (tile) { return tile.type === 'light'; },
    html: function (tile, st, attrs, o) {
      if (o.half) return '';
      var body = o.tiny
        ? '<div class="t-core lv-core">' + shadeSvg() + '</div><div class="t-line" data-role="cardname"></div>'
        : head(tile) + '<div class="tile-mid"><div class="lv-wrap">' + shadeSvg() +
          '<div class="t-val lv-val" data-role="val"></div></div></div>';
      return body;
    },
    val: function (tile, st, attrs) {
      if (api.isNa(st)) return '离线';
      if (!api.hasBri(attrs)) return '';
      return (st === 'on' ? pct(attrs, st) : 0) + '<span class="u">%</span>';
    },
    paint: function (node, st, attrs) { shadePaint(node, st, attrs); }
  });

  /* ---------- 6 流光效果带 ---------- */
  function flowHtml() {
    return '<div class="lv-band lv-flow"><i data-role="lvband"></i>' +
      '<svg class="lv-dots" viewBox="0 0 100 6" preserveAspectRatio="none">' +
      '<line data-role="lvflow" x1="0" y1="3" x2="100" y2="3" stroke="rgb(var(--lv-warm))" stroke-width="4" stroke-linecap="round"/></svg></div>';
  }
  function flowPaint(node, st, attrs) {
    var b = node.querySelector('[data-role="lvband"]');
    var l = node.querySelector('[data-role="lvflow"]');
    var w = (on(st) ? bri01(attrs, st) * 100 : 0).toFixed(0) + '%';
    if (b && b.style.width !== w) b.style.width = w;
    if (l) {
      var run = on(st) && !!attrs.effect;
      if (l.getAttribute('data-run') !== (run ? '1' : '0')) l.setAttribute('data-run', run ? '1' : '0');
    }
  }
  HC.define({
    id: 'hc.card.light.flow', name: '灯卡·流光', version: '1.0.0', kind: 'bundled',
    meta: { caps: ['effect'], sizes: ['2x1'], pref: 5 },
    match: function (tile) { return tile.type === 'light'; },
    html: function (tile, st, attrs, o) {
      if (o.half) return '';
      if (o.tiny) {
        return '<div class="t-core lv-core">' + haloSvg(32, 24, 22, 1.3) + '</div><div class="t-line" data-role="cardname"></div>';
      }
      return head(tile) + '<div class="tile-mid"><div class="lv-wrap">' + flowHtml(attrs) +
        '<div class="t-val lv-val" data-role="val"></div></div></div>';
    },
    val: function (tile, st, attrs) {
      if (api.isNa(st)) return '离线';
      if (!api.hasBri(attrs)) return '';
      return (st === 'on' ? pct(attrs, st) : 0) + '<span class="u">%</span>';
    },
    paint: flowPaint
  });

  /* ---------- 7 灯组矩阵 ---------- */
  function groupHtml(attrs) {
    var m = attrs.entity_members || [];
    var dots = '';
    if (!m.length) return '';
    for (var i = 0; i < Math.min(4, m.length); i++) {
      dots += '<span class="lv-mdot" data-m="' + api.esc(m[i]) + '">' + api.svg('bulb') + '</span>';
    }
    return '<div class="lv-grid">' + dots + '</div>';
  }
  function groupPaint(node, st, attrs) {
    var dots = node.querySelectorAll('.lv-mdot');
    for (var i = 0; i < dots.length; i++) {
      var mst = api.stateOf(dots[i].getAttribute('data-m'));
      var cls = 'lv-mdot' + (mst === 'on' ? ' on' : (api.isNa(mst) ? ' na' : ''));
      if (dots[i].className !== cls) dots[i].className = cls;
    }
  }
  HC.define({
    id: 'hc.card.light.group', name: '灯卡·灯组', version: '1.0.0', kind: 'bundled',
    meta: { caps: ['members'], sizes: ['2x2'], pref: 5 },
    match: function (tile) { return tile.type === 'light'; },
    html: function (tile, st, attrs, o) {
      if (o.half) return '';
      if (o.tiny) {
        return '<div class="t-core lv-core">' + haloSvg(32, 24, 22, 1.3) + '</div><div class="t-line" data-role="cardname"></div>';
      }
      return head(tile) + '<div class="tile-mid"><div class="lv-wrap">' + groupHtml(attrs) +
        '<div class="t-val lv-val" data-role="val"></div></div></div>';
    },
    val: function (tile, st, attrs) {
      var m = attrs.entity_members || [];
      if (!m.length) return '';
      var n = 0;
      for (var i = 0; i < m.length; i++) if (api.stateOf(m[i]) === 'on') n++;
      return n + '<span class="u">/' + m.length + ' 亮</span>';
    },
    paint: function (node, st, attrs) { groupPaint(node, st, attrs); }
  });

  /* 小工具：设透明度/类名，值没变不写 DOM */
  function setOp(node, role, v) {
    var n = node.querySelector('[data-role="' + role + '"]');
    if (!n) return;
    var s = v.toFixed(2);
    if (n.getAttribute('fill-opacity') !== s) n.setAttribute('fill-opacity', s);
  }
  function setCls(node, base, cls) {
    var n = node.querySelector('.' + base.split(' ')[0]);
    if (n && n.className !== cls) n.className = cls;
  }
})();

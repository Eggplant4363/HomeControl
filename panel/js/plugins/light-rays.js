/* 灯插件「流光」（备选卡面 3/5）：1×1 中心圆 + 八向圆头光线，光线透明度=亮度（关=极淡射线）；
 * 整卡可点切换；非 1×1 与灯组弃权，回落宿主模板。
 * 设计语言（SF Symbols 式）：单线圆头描边、单一暖色重音、光以渐变呈现。
 * 约束：Chrome 51/60 —— 不用 flex gap、不用内联元素边框/背景盒，装饰走 SVG；增量更新走 paint 钩子。 */
(function () {
  var HC = window.HC;
  if (!HC) return;
  var api = HC.api;
  var PKEY = 'hc.lvpct';
  var lastPct = loadPct();

  function loadPct() {
    try {
      var o = JSON.parse(localStorage.getItem(PKEY) || '{}');
      return o && typeof o === 'object' ? o : {};
    } catch (e) { return {}; }
  }
  function pctOf(attrs, on, ent) {
    if (!on) return 0;
    if (attrs.brightness != null) { lastPct[ent] = api.lightPct(attrs); return lastPct[ent]; }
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
  /* 八向圆头射线：内半径 16、外半径 27，等角度排布（构建一次复用） */
  var RAYS = (function () {
    var s = '';
    for (var i = 0; i < 8; i++) {
      var a = Math.PI / 4 * i;
      var c = Math.cos(a), n = Math.sin(a);
      s += '<line x1="' + (50 + c * 16).toFixed(1) + '" y1="' + (50 + n * 16).toFixed(1) +
        '" x2="' + (50 + c * 27).toFixed(1) + '" y2="' + (50 + n * 27).toFixed(1) + '"/>';
    }
    return s;
  })();

  HC.define({
    id: 'hc.card.light.rays', name: '流光', version: '1.0.0', kind: 'bundled',
    meta: { caps: [], sizes: [[1, 1]] },
    match: function (tile) { return tile.type === 'light'; },
    html: function (tile, st, attrs, size) {
      if (size && !(size.span === 1 && size.rows === 1)) return '';
      if (attrs && (attrs.entity_members || []).length) return '';
      var on = st === 'on';
      var p = pctOf(attrs, on, tile.entity);
      var lit = on && !api.isNa(st);
      var ro = lit ? (0.25 + 0.75 * p / 100).toFixed(2) : '0.12';
      return '<div class="lrays" data-act="toggle">' +
        '<div class="lfx-core"><svg class="lfx-svg" viewBox="0 0 100 100">' +
        '<g class="lrays-rays" data-role="rayg" opacity="' + ro + '">' + RAYS + '</g>' +
        '<circle class="lrays-bulb' + (lit ? ' on' : '') + '" cx="50" cy="50" r="8"/>' +
        '</svg></div></div>';
    },
    paint: function (node, st, attrs) {
      var ent = entOf(node);
      var on = st === 'on';
      var na = api.isNa(st);
      var p = na ? 0 : pctOf(attrs, on, ent);
      var lit = on && !na;
      var g = q(node, 'rayg');
      if (g) {
        var v = lit ? (0.25 + 0.75 * p / 100).toFixed(2) : '0.12';
        if (g.getAttribute('opacity') !== v) g.setAttribute('opacity', v);
      }
      var b = node.querySelector('.lrays-bulb');
      if (b) {
        var bc = lit ? 'lrays-bulb on' : 'lrays-bulb';
        if (b.getAttribute('class') !== bc) b.setAttribute('class', bc);
      }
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
        if (tile && tile.__pv && tile.querySelector('.lrays')) {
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
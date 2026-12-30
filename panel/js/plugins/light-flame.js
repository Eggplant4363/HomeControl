/* 灯插件「烛火」（备选卡面 4/5）：1×1 蜡烛——单线烛身 + 泪滴火苗 + 径向光晕，火苗高度与光晕=亮度；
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
  /* 泪滴火苗：底=烛芯顶 y=49，高度随亮度 10..22 */
  function flamePath(p) {
    var fh = 10 + 12 * p / 100;
    var tip = 49 - fh;
    var mid = 49 - fh * 0.5;
    var up = 49 - fh * 0.85;
    return 'M50 49 C54.5 ' + mid.toFixed(1) + ' 53 ' + up.toFixed(1) + ' 50 ' + tip.toFixed(1) +
      ' C47 ' + up.toFixed(1) + ' 45.5 ' + mid.toFixed(1) + ' 50 49 Z';
  }

  HC.define({
    id: 'hc.card.light.flame', name: '烛火', version: '1.0.0', kind: 'bundled',
    meta: { caps: [], sizes: [[1, 1]] },
    match: function (tile) { return tile.type === 'light'; },
    html: function (tile, st, attrs, size) {
      if (size && !(size.span === 1 && size.rows === 1)) return '';
      if (attrs && (attrs.entity_members || []).length) return '';
      var on = st === 'on';
      var p = pctOf(attrs, on, tile.entity);
      var lit = on && !api.isNa(st);
      return '<div class="lflame" data-act="toggle">' +
        '<div class="lfx-core"><svg class="lfx-svg" viewBox="0 0 100 100">' +
        '<defs><radialGradient id="gflame">' +
        '<stop offset="0" style="stop-color:rgb(var(--lv-warm))" stop-opacity="0.5"/>' +
        '<stop offset="1" style="stop-color:rgb(var(--lv-warm))" stop-opacity="0"/>' +
        '</radialGradient></defs>' +
        '<circle class="lflame-glow" data-role="flameglow" fill="url(#gflame)" fill-opacity="0" cx="50" cy="40" r="26"/>' +
        '<rect class="lflame-body" x="42" y="54" width="16" height="28" rx="5"/>' +
        '<line class="lflame-wick" x1="50" y1="54" x2="50" y2="49"/>' +
        '<path class="lflame-flame" data-role="flame" fill-opacity="0" d="' + flamePath(p) + '"/>' +
        '</svg></div></div>';
    },
    paint: function (node, st, attrs) {
      var ent = entOf(node);
      var on = st === 'on';
      var na = api.isNa(st);
      var p = na ? 0 : pctOf(attrs, on, ent);
      var lit = on && !na;
      var fl = q(node, 'flame');
      if (fl) {
        fl.setAttribute('d', flamePath(p));
        var fo = lit ? '0.95' : '0';
        if (fl.getAttribute('fill-opacity') !== fo) fl.setAttribute('fill-opacity', fo);
      }
      var gl = q(node, 'flameglow');
      if (gl) {
        var go = lit ? (0.3 + 0.6 * p / 100).toFixed(2) : '0';
        if (gl.getAttribute('fill-opacity') !== go) gl.setAttribute('fill-opacity', go);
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
        if (tile && tile.__pv && tile.querySelector('.lflame')) {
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
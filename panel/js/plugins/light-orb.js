/* 灯插件「光球」（备选卡面 5/5）：1×1 柔和发光圆球——三层同心圆（核最亮、外晕最淡），
 * 整体强度=亮度；关=只留一圈淡轨；整卡可点切换；非 1×1 与灯组弃权，回落宿主模板。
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
  /* 三层同心：核 1.0 / 中 0.55 / 外 0.25，基准随亮度 */
  var LAYERS = [['orbcore', 1], ['orbmid', 0.55], ['orbour', 0.25]];
  function orbSet(node, base) {
    for (var i = 0; i < LAYERS.length; i++) {
      var c = q(node, LAYERS[i][0]);
      if (c) {
        var v = (base * LAYERS[i][1]).toFixed(2);
        if (c.getAttribute('fill-opacity') !== v) c.setAttribute('fill-opacity', v);
      }
    }
  }

  HC.define({
    id: 'hc.card.light.orb', name: '光球', version: '1.0.0', kind: 'bundled',
    meta: { caps: [], sizes: [[1, 1]] },
    match: function (tile) { return tile.type === 'light'; },
    html: function (tile, st, attrs, size) {
      if (size && !(size.span === 1 && size.rows === 1)) return '';
      if (attrs && (attrs.entity_members || []).length) return '';
      var on = st === 'on';
      var p = pctOf(attrs, on, tile.entity);
      return '<div class="lorb" data-act="toggle">' +
        '<div class="lfx-core"><svg class="lfx-svg" viewBox="0 0 100 100">' +
        '<circle class="lorb-ring" cx="50" cy="50" r="34"/>' +
        '<circle class="lorb-outer" data-role="orbour" cx="50" cy="50" r="32" fill-opacity="0"/>' +
        '<circle class="lorb-mid" data-role="orbmid" cx="50" cy="50" r="24" fill-opacity="0"/>' +
        '<circle class="lorb-core" data-role="orbcore" cx="50" cy="50" r="16" fill-opacity="0"/>' +
        '</svg></div></div>';
    },
    paint: function (node, st, attrs) {
      var ent = entOf(node);
      var on = st === 'on';
      var na = api.isNa(st);
      var p = na ? 0 : pctOf(attrs, on, ent);
      orbSet(node, on && !na ? (0.35 + 0.65 * p / 100) : 0);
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
        if (tile && tile.__pv) {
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
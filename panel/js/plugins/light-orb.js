/* 灯插件「光球」（备选卡面 5/5）：1×1 一颗径向渐变柔光球 + 亮核，强度=亮度；
 * 关=只留一圈细轨；整卡可点切换；非 1×1 与灯组弃权，回落宿主模板。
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

  HC.define({
    id: 'hc.card.light.orb', name: '光球', version: '1.0.0', kind: 'bundled',
    meta: { caps: [], sizes: [[1, 1]] },
    match: function (tile) { return tile.type === 'light'; },
    html: function (tile, st, attrs, size) {
      if (size && !(size.span === 1 && size.rows === 1)) return '';
      if (attrs && (attrs.entity_members || []).length) return '';
      var on = st === 'on';
      var p = pctOf(attrs, on, tile.entity);
      var lit = on && !api.isNa(st);
      var base = lit ? 0.35 + 0.65 * p / 100 : 0;
      return '<div class="lorb" data-act="toggle">' +
        '<div class="lfx-core"><svg class="lfx-svg" viewBox="0 0 100 100">' +
        '<defs><radialGradient id="gorb">' +
        '<stop offset="0" style="stop-color:rgb(var(--lv-warm))" stop-opacity="0.85"/>' +
        '<stop offset="0.55" style="stop-color:rgb(var(--lv-warm))" stop-opacity="0.3"/>' +
        '<stop offset="1" style="stop-color:rgb(var(--lv-warm))" stop-opacity="0"/>' +
        '</radialGradient></defs>' +
        '<circle class="lorb-ring" cx="50" cy="50" r="30"/>' +
        '<circle class="lorb-halo" data-role="orbhalo" fill="url(#gorb)" fill-opacity="' + base.toFixed(2) + '" cx="50" cy="50" r="30"/>' +
        '<circle class="lorb-core" data-role="orbcore" fill-opacity="' + Math.min(1, base * 1.1).toFixed(2) + '" cx="50" cy="50" r="11"/>' +
        '</svg></div></div>';
    },
    paint: function (node, st, attrs) {
      var ent = entOf(node);
      var on = st === 'on';
      var na = api.isNa(st);
      var p = na ? 0 : pctOf(attrs, on, ent);
      var base = on && !na ? 0.35 + 0.65 * p / 100 : 0;
      var halo = q(node, 'orbhalo');
      if (halo) {
        var v = base.toFixed(2);
        if (halo.getAttribute('fill-opacity') !== v) halo.setAttribute('fill-opacity', v);
      }
      var core = q(node, 'orbcore');
      if (core) {
        var cv = Math.min(1, base * 1.1).toFixed(2);
        if (core.getAttribute('fill-opacity') !== cv) core.setAttribute('fill-opacity', cv);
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
        if (tile && tile.__pv && tile.querySelector('.lorb')) {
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
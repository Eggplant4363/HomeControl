/* 灯插件「环泡」（备选卡面 · 豆包设计建议方案三，极简线性，适合小卡）：外圈状态环（弧长=亮度）+ 线性灯泡 + 少量光线短线；
 * 关态=灰描边、环弧隐藏；亮度只改 dasharray 弧长与光线透明度，不改形状。
 * 约束：Chrome 51/60 —— 不用 filter/blur/mix-blend；动画只 opacity/dasharray；增量更新走 paint 钩子。 */
(function () {
  var HC = window.HC;
  if (!HC) return;
  var api = HC.api;
  var PKEY = 'hc.lvpct';
  var lastPct = loadPct();
  var C = 251.33; /* 2 * PI * 40 */
  var BULB = 'M38 63 C29.5 57 26.5 46.5 30.5 38 C34.5 29.5 43 25 50 25 C57 25 65.5 29.5 69.5 38 C73.5 46.5 70.5 57 62 63 L62 68 L38 68 Z';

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
    id: 'hc.card.light.ring', name: '环泡', version: '1.0.0', kind: 'bundled',
    meta: { caps: [], sizes: [[1, 1]] },
    match: function (tile) { return tile.type === 'light'; },
    html: function (tile, st, attrs, size) {
      if (size && !(size.span === 1 && size.rows === 1)) return '';
      if (attrs && (attrs.entity_members || []).length) return '';
      var on = st === 'on';
      var p = pctOf(attrs, on, tile.entity);
      var lit = on && !api.isNa(st);
      return '<div class="lring" data-act="toggle">' +
        '<div class="lfx-core"><svg class="lfx-svg" viewBox="0 0 100 100">' +
        '<circle class="lring-track" cx="50" cy="50" r="40"/>' +
        '<circle class="lring-arc" data-role="ringarc" cx="50" cy="50" r="40" transform="rotate(-90 50 50)" stroke-dasharray="' + (C * p / 100).toFixed(1) + ' ' + C.toFixed(2) + '"/>' +
        '<g class="lring-rays" data-role="ringrays" opacity="' + (lit ? (0.3 + 0.7 * p / 100).toFixed(2) : '0') + '">' +
        '<line x1="50" y1="24" x2="50" y2="18"/>' +
        '<line x1="33" y1="30" x2="29" y2="26"/>' +
        '<line x1="67" y1="30" x2="71" y2="26"/>' +
        '</g>' +
        '<path class="lring-bulb' + (lit ? ' on' : '') + '" data-role="ringbulb" d="' + BULB + '" transform="translate(50 50) scale(0.78) translate(-50 -50)"/>' +
        '</svg></div></div>';
    },
    paint: function (node, st, attrs) {
      var ent = entOf(node);
      var on = st === 'on';
      var na = api.isNa(st);
      var p = na ? 0 : pctOf(attrs, on, ent);
      var lit = on && !na;
      var arc = q(node, 'ringarc');
      if (arc) {
        var dv = (C * p / 100).toFixed(1) + ' ' + C.toFixed(2);
        if (arc.getAttribute('stroke-dasharray') !== dv) arc.setAttribute('stroke-dasharray', dv);
      }
      var bulb = q(node, 'ringbulb');
      if (bulb) {
        var cl = lit ? 'lring-bulb on' : 'lring-bulb';
        if (bulb.getAttribute('class') !== cl) bulb.setAttribute('class', cl);
      }
      var rays = q(node, 'ringrays');
      if (rays) {
        var rv = lit ? (0.3 + 0.7 * p / 100).toFixed(2) : '0';
        if (rays.getAttribute('opacity') !== rv) rays.setAttribute('opacity', rv);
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
        if (tile && tile.__pv && tile.querySelector('.lring')) {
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
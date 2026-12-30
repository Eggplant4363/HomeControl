/* 灯插件「柔光」（备选卡面 · 豆包设计建议方案一）：圆角灯泡填充 + 很淡径向光晕 + 底部亮度条；
 * 亮度只改填充透明度/光晕透明度/灯丝透明度，不改形状；关态=中性灰填充+灰描边（低对比）。
 * 约束：Chrome 51/60 —— 不用 filter/blur/mix-blend，光晕靠径向渐变；动画只 opacity；增量更新走 paint 钩子。 */
(function () {
  var HC = window.HC;
  if (!HC) return;
  var api = HC.api;
  var PKEY = 'hc.lvpct';
  var lastPct = loadPct();
  var BULB = 'M38 63 C29.5 57 26.5 46.5 30.5 38 C34.5 29.5 43 25 50 25 C57 25 65.5 29.5 69.5 38 C73.5 46.5 70.5 57 62 63 L62 68 L38 68 Z';
  /* 灯丝走经典锯齿折线（W 形），不用正弦波——波浪读起来像水波不像灯丝 */
  var FIL = 'M43.5 49 L47 43.5 L50 47.5 L53 43.5 L56.5 49';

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
    id: 'hc.card.light.soft', name: '柔光', version: '1.0.0', kind: 'bundled',
    meta: { caps: [], sizes: [[1, 1]] },
    match: function (tile) { return tile.type === 'light'; },
    html: function (tile, st, attrs, size) {
      if (size && !(size.span === 1 && size.rows === 1)) return '';
      if (attrs && (attrs.entity_members || []).length) return '';
      var on = st === 'on';
      var p = pctOf(attrs, on, tile.entity);
      var lit = on && !api.isNa(st);
      var base = lit ? 0.4 + 0.6 * p / 100 : 0;
      return '<div class="lsoft" data-act="toggle">' +
        '<div class="lfx-core"><svg class="lfx-svg" viewBox="0 0 100 100">' +
        '<defs>' +
        '<radialGradient id="gsoft">' +
        '<stop offset="0" style="stop-color:rgb(var(--lv-warm))" stop-opacity="0.5"/>' +
        '<stop offset="0.6" style="stop-color:rgb(var(--lv-warm))" stop-opacity="0.16"/>' +
        '<stop offset="1" style="stop-color:rgb(var(--lv-warm))" stop-opacity="0"/>' +
        '</radialGradient>' +
        '<linearGradient id="gsoftf" x1="0" y1="0" x2="0" y2="1">' +
        '<stop offset="0" style="stop-color:rgb(var(--lv-warm))" stop-opacity="1"/>' +
        '<stop offset="1" style="stop-color:rgb(var(--lv-warm))" stop-opacity="0.72"/>' +
        '</linearGradient>' +
        '</defs>' +
        '<circle data-role="softglow" cx="50" cy="46" r="44" fill="url(#gsoft)" fill-opacity="' + (lit ? (0.25 + 0.45 * p / 100).toFixed(2) : '0') + '"/>' +
        '<g class="lsoft-on" data-role="softon" opacity="' + base.toFixed(2) + '">' +
        '<path d="' + BULB + '" fill="url(#gsoftf)"/>' +
        '<rect x="41" y="72" width="18" height="4.5" rx="2.2" fill="url(#gsoftf)"/>' +
        '<rect x="43" y="80" width="14" height="4.5" rx="2.2" fill="url(#gsoftf)"/>' +
        '<path class="lsoft-fil" d="' + FIL + '" fill="none" stroke="rgba(0,0,0,0.4)" stroke-width="3" stroke-linecap="round"/>' +
        '</g>' +
        '<g class="lsoft-off" data-role="softoff" opacity="' + (lit ? 0 : 1) + '">' +
        '<path d="' + BULB + '"/>' +
        '<rect x="41" y="72" width="18" height="4.5" rx="2.2"/>' +
        '<rect x="43" y="80" width="14" height="4.5" rx="2.2"/>' +
        '<path class="lsoft-fil" d="' + FIL + '" fill="none"/>' +
        '</g>' +
        '<rect x="22" y="91" width="56" height="4" rx="2" fill="rgba(var(--line-rgb),0.7)"/>' +
        '<rect class="lsoft-barf" data-role="softbar" x="22" y="91" height="4" rx="2" width="' + (56 * p / 100).toFixed(1) + '"/>' +
        '</svg></div></div>';
    },
    paint: function (node, st, attrs) {
      var ent = entOf(node);
      var on = st === 'on';
      var na = api.isNa(st);
      var p = na ? 0 : pctOf(attrs, on, ent);
      var lit = on && !na;
      var base = lit ? 0.4 + 0.6 * p / 100 : 0;
      var glow = q(node, 'softglow');
      if (glow) {
        var gv = lit ? (0.25 + 0.45 * p / 100).toFixed(2) : '0';
        if (glow.getAttribute('fill-opacity') !== gv) glow.setAttribute('fill-opacity', gv);
      }
      var onG = q(node, 'softon');
      if (onG) {
        var ov = base.toFixed(2);
        if (onG.getAttribute('opacity') !== ov) onG.setAttribute('opacity', ov);
      }
      var offG = q(node, 'softoff');
      if (offG) {
        var fv = lit ? '0' : '1';
        if (offG.getAttribute('opacity') !== fv) offG.setAttribute('opacity', fv);
      }
      var bar = q(node, 'softbar');
      if (bar) {
        var bv = (56 * p / 100).toFixed(1);
        if (bar.getAttribute('width') !== bv) bar.setAttribute('width', bv);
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
        if (tile && tile.__pv && tile.querySelector('.lsoft')) {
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
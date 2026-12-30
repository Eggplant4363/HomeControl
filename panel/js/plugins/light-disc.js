/* 灯插件「灯盘」（备选卡面 · 豆包设计建议方案二，Google Home 式）：外圈柔光 + 圆形灯盘 + 中心线性灯泡图标 + 底部亮度条；
 * 灯盘半径不变，亮度只改灯盘填充透明度与光晕透明度；<20% 亮度隐去光晕留微弱填充；关态=灰盘+灰描边。
 * 约束：Chrome 51/60 —— 不用 filter/blur/mix-blend，光晕靠径向渐变；动画只 opacity；增量更新走 paint 钩子。 */
(function () {
  var HC = window.HC;
  if (!HC) return;
  var api = HC.api;
  var PKEY = 'hc.lvpct';
  var lastPct = loadPct();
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
    id: 'hc.card.light.disc', name: '灯盘', version: '1.0.0', kind: 'bundled',
    meta: { caps: [], sizes: [[1, 1]] },
    match: function (tile) { return tile.type === 'light'; },
    html: function (tile, st, attrs, size) {
      if (size && !(size.span === 1 && size.rows === 1)) return '';
      if (attrs && (attrs.entity_members || []).length) return '';
      var on = st === 'on';
      var p = pctOf(attrs, on, tile.entity);
      var lit = on && !api.isNa(st);
      var fillOp = lit ? 0.55 + 0.45 * p / 100 : 0;
      var glowOp = lit && p >= 20 ? 0.3 + 0.4 * p / 100 : (lit ? 0.08 : 0);
      return '<div class="ldisc" data-act="toggle">' +
        '<div class="lfx-core"><svg class="lfx-svg" viewBox="0 0 100 100">' +
        '<defs>' +
        '<radialGradient id="gdisch">' +
        '<stop offset="0" style="stop-color:rgb(var(--lv-warm))" stop-opacity="0.45"/>' +
        '<stop offset="0.55" style="stop-color:rgb(var(--lv-warm))" stop-opacity="0.12"/>' +
        '<stop offset="1" style="stop-color:rgb(var(--lv-warm))" stop-opacity="0"/>' +
        '</radialGradient>' +
        '<radialGradient id="gdiscf" cx="0.5" cy="0.42" r="0.62">' +
        '<stop offset="0" style="stop-color:rgb(var(--lv-warm))" stop-opacity="1"/>' +
        '<stop offset="0.7" style="stop-color:rgb(var(--lv-warm))" stop-opacity="0.82"/>' +
        '<stop offset="1" style="stop-color:rgb(var(--lv-warm))" stop-opacity="0.55"/>' +
        '</radialGradient>' +
        '</defs>' +
        '<circle data-role="discglow" cx="50" cy="48" r="47" fill="url(#gdisch)" fill-opacity="' + glowOp.toFixed(2) + '"/>' +
        '<g class="ldisc-on" data-role="dison" opacity="' + fillOp.toFixed(2) + '">' +
        '<circle cx="50" cy="48" r="30" fill="url(#gdiscf)"/>' +
        '<path d="' + BULB + '" transform="translate(50 48) scale(0.6) translate(-50 -48)" fill="none" stroke="rgba(0,0,0,0.45)" stroke-width="5" stroke-linejoin="round"/>' +
        '</g>' +
        '<g class="ldisc-off" data-role="discoff" opacity="' + (lit ? 0 : 1) + '">' +
        '<circle cx="50" cy="48" r="30"/>' +
        '<path d="' + BULB + '" transform="translate(50 48) scale(0.6) translate(-50 -48)" fill="none" stroke-width="5" stroke-linejoin="round"/>' +
        '</g>' +
        '<rect x="22" y="91" width="56" height="4" rx="2" fill="rgba(var(--line-rgb),0.7)"/>' +
        '<rect class="ldisc-barf" data-role="discbar" x="22" y="91" height="4" rx="2" width="' + (56 * p / 100).toFixed(1) + '"/>' +
        '</svg></div></div>';
    },
    paint: function (node, st, attrs) {
      var ent = entOf(node);
      var on = st === 'on';
      var na = api.isNa(st);
      var p = na ? 0 : pctOf(attrs, on, ent);
      var lit = on && !na;
      var onG = q(node, 'dison');
      if (onG) {
        var ov = (lit ? 0.55 + 0.45 * p / 100 : 0).toFixed(2);
        if (onG.getAttribute('opacity') !== ov) onG.setAttribute('opacity', ov);
      }
      var offG = q(node, 'discoff');
      if (offG) {
        var fv = lit ? '0' : '1';
        if (offG.getAttribute('opacity') !== fv) offG.setAttribute('opacity', fv);
      }
      var glow = q(node, 'discglow');
      if (glow) {
        var gv = lit && p >= 20 ? (0.3 + 0.4 * p / 100).toFixed(2) : (lit ? '0.08' : '0');
        if (glow.getAttribute('fill-opacity') !== gv) glow.setAttribute('fill-opacity', gv);
      }
      var bar = q(node, 'discbar');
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
        if (tile && tile.__pv && tile.querySelector('.ldisc')) {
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
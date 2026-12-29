/* 灯插件「烛火」（备选卡面 4/5）：1×1 蜡烛 + 火苗——火苗高度与光晕随亮度缩放，
 * 关=火苗全隐、烛身变灰；整卡可点切换；非 1×1 与灯组弃权，回落宿主模板。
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
  /* 火苗以烛芯顶 (50,47) 为锚缩放：s = 0.5..1 */
  function flameGeom(g, p) {
    var s = (0.5 + 0.5 * p / 100).toFixed(2);
    g.setAttribute('transform', 'translate(50 47) scale(' + s + ') translate(-50 -47)');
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
      var glow = on ? (0.08 + 0.22 * p / 100).toFixed(2) : '0';
      return '<div class="lflame" data-act="toggle">' +
        '<div class="lfx-core"><svg class="lfx-svg" viewBox="0 0 100 100">' +
        '<circle class="lflame-glow" data-role="flameglow" cx="50" cy="36" r="22" fill-opacity="' + glow + '"/>' +
        '<g class="lflame-flame' + (on ? '' : ' off') + '" data-role="flameg">' +
        '<path d="M50 20 C57 30 57 40 50 47 C43 40 43 30 50 20 Z"/>' +
        '</g>' +
        '<line class="lflame-wick" x1="50" y1="52" x2="50" y2="46"/>' +
        '<rect class="lflame-body' + (on ? ' on' : '') + '" data-role="flamebody" x="42" y="52" width="16" height="30" rx="3"/>' +
        '</svg></div></div>';
    },
    paint: function (node, st, attrs) {
      var ent = entOf(node);
      var on = st === 'on';
      var na = api.isNa(st);
      var p = na ? 0 : pctOf(attrs, on, ent);
      var glow = q(node, 'flameglow');
      if (glow) {
        var go = on && !na ? (0.08 + 0.22 * p / 100).toFixed(2) : '0';
        if (glow.getAttribute('fill-opacity') !== go) glow.setAttribute('fill-opacity', go);
      }
      var g = q(node, 'flameg');
      if (g) {
        flameGeom(g, p);
        var gc = on ? 'lflame-flame' : 'lflame-flame off';
        if (g.getAttribute('class') !== gc) g.setAttribute('class', gc);
      }
      var body = q(node, 'flamebody');
      if (body) {
        var bc = on ? 'lflame-body on' : 'lflame-body';
        if (body.getAttribute('class') !== bc) body.setAttribute('class', bc);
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
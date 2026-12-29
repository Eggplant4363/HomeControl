/* 灯插件「流光」（备选卡面 3/5）：1×1 中心灯泡字形 + 八向放射光线，
 * 光线透明度=亮度（关=光线全隐、灯泡变灰）；整卡可点切换；非 1×1 与灯组弃权，回落宿主模板。
 * 约束：Chrome 51/60 —— 不用 flex gap、不用内联元素边框/背景盒，装饰走 SVG；增量更新走 paint 钩子。 */
(function () {
  var HC = window.HC;
  if (!HC) return;
  var api = HC.api;
  var PKEY = 'hc.lvpct';
  var lastPct = loadPct();
  var BULB = (window.ICONS && window.ICONS.bulb) || '';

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
  /* 八向光线：整组 opacity 随亮度——「流光」感靠光线亮起来（line 是描边，opacity 才生效） */
  var RAYS = '<g class="lrays-rays" data-role="raysg">' +
    '<line x1="76" y1="50" x2="84" y2="50"/><line x1="68.4" y1="68.4" x2="74" y2="74"/>' +
    '<line x1="50" y1="76" x2="50" y2="84"/><line x1="31.6" y1="68.4" x2="26" y2="74"/>' +
    '<line x1="24" y1="50" x2="16" y2="50"/><line x1="31.6" y1="31.6" x2="26" y2="26"/>' +
    '<line x1="50" y1="24" x2="50" y2="16"/><line x1="68.4" y1="31.6" x2="74" y2="26"/>' +
    '</g>';

  HC.define({
    id: 'hc.card.light.rays', name: '流光', version: '1.0.0', kind: 'bundled',
    meta: { caps: [], sizes: [[1, 1]] },
    match: function (tile) { return tile.type === 'light'; },
    html: function (tile, st, attrs, size) {
      if (size && !(size.span === 1 && size.rows === 1)) return '';
      if (attrs && (attrs.entity_members || []).length) return '';
      var on = st === 'on';
      var p = pctOf(attrs, on, tile.entity);
      var ro = on ? (0.35 + 0.65 * p / 100).toFixed(2) : '0';
      return '<div class="lrays" data-act="toggle">' +
        '<div class="lfx-core"><svg class="lfx-svg" viewBox="0 0 100 100">' +
        RAYS.replace('data-role="raysg"', 'data-role="raysg" opacity="' + ro + '"') +
        '<g class="lrays-bulb' + (on ? ' on' : '') + '" data-role="raysbulb" transform="translate(38,37.6)">' + BULB + '</g>' +
        '</svg></div></div>';
    },
    paint: function (node, st, attrs) {
      var ent = entOf(node);
      var on = st === 'on';
      var na = api.isNa(st);
      var p = na ? 0 : pctOf(attrs, on, ent);
      var g = q(node, 'raysg');
      if (g) {
        var go = on && !na ? (0.35 + 0.65 * p / 100).toFixed(2) : '0';
        if (g.getAttribute('opacity') !== go) g.setAttribute('opacity', go);
      }
      var bulb = q(node, 'raysbulb');
      if (bulb) {
        var bc = on ? 'lrays-bulb on' : 'lrays-bulb';
        if (bulb.getAttribute('class') !== bc) bulb.setAttribute('class', bc);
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

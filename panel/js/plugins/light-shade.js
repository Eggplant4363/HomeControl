/* 灯插件「灯罩」（备选卡面 2/5）：1×1 吊灯——单线圆顶灯罩 +  bulb 圆点 + 向下光锥渐变，光锥浓度=亮度；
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

  HC.define({
    id: 'hc.card.light.shade', name: '灯罩', version: '1.0.0', kind: 'bundled',
    meta: { caps: [], sizes: [[1, 1]] },
    match: function (tile) { return tile.type === 'light'; },
    html: function (tile, st, attrs, size) {
      if (size && !(size.span === 1 && size.rows === 1)) return '';
      if (attrs && (attrs.entity_members || []).length) return '';
      var on = st === 'on';
      var p = pctOf(attrs, on, tile.entity);
      return '<div class="lshade" data-act="toggle">' +
        '<div class="lfx-core"><svg class="lfx-svg" viewBox="0 0 100 100">' +
        '<defs><linearGradient id="gshade" x1="0" y1="0" x2="0" y2="1">' +
        '<stop offset="0" style="stop-color:rgb(var(--lv-warm))" stop-opacity="0.45"/>' +
        '<stop offset="1" style="stop-color:rgb(var(--lv-warm))" stop-opacity="0"/>' +
        '</linearGradient></defs>' +
        '<line class="lshade-cord" x1="50" y1="8" x2="50" y2="24"/>' +
        '<path class="lshade-cone" data-role="shadecone" fill="url(#gshade)" fill-opacity="0" d="M34 46 L27 84 L73 84 L66 46 Z"/>' +
        '<path class="lshade-shade" data-role="shadeshade" d="M31 46 Q31 24 50 24 Q69 24 69 46"/>' +
        '<circle class="lshade-bulb" data-role="shadebulb" cx="50" cy="52" r="5"/>' +
        '</svg></div></div>';
    },
    paint: function (node, st, attrs) {
      var ent = entOf(node);
      var on = st === 'on';
      var na = api.isNa(st);
      var p = na ? 0 : pctOf(attrs, on, ent);
      var lit = on && !na;
      var cone = q(node, 'shadecone');
      if (cone) {
        var co = lit ? (0.5 + 0.5 * p / 100).toFixed(2) : '0';
        if (cone.getAttribute('fill-opacity') !== co) cone.setAttribute('fill-opacity', co);
      }
      var shade = q(node, 'shadeshade');
      if (shade) {
        var sc = lit ? 'lshade-shade on' : 'lshade-shade';
        if (shade.getAttribute('class') !== sc) shade.setAttribute('class', sc);
      }
      var bulb = q(node, 'shadebulb');
      if (bulb) {
        var bc = lit ? 'lshade-bulb on' : 'lshade-bulb';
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
        if (tile && tile.__pv && tile.querySelector('.lshade')) {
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
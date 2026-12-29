/* 灯插件「灯罩」（备选卡面 2/5）：1×1 吊灯——吊线 + 梯形灯罩 + 罩下光锥，
 * 光锥与灯泡的暖色强度=亮度；整卡可点切换；非 1×1 与灯组弃权，回落宿主模板。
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
      var cone = on ? (0.10 + 0.25 * p / 100).toFixed(2) : '0';
      return '<div class="lshade" data-act="toggle">' +
        '<div class="lfx-core"><svg class="lfx-svg" viewBox="0 0 100 100">' +
        '<line class="lshade-cord" x1="50" y1="8" x2="50" y2="26"/>' +
        '<path class="lshade-cone' + (on ? ' on' : '') + '" data-role="shadecone" d="M32 44 L24 82 L76 82 L68 44 Z" fill-opacity="' + cone + '"/>' +
        '<path class="lshade-shade' + (on ? ' on' : '') + '" data-role="shadeshade" d="M32 44 L42 26 L58 26 L68 44 Z"/>' +
        '<circle class="lshade-bulb' + (on ? ' on' : '') + '" data-role="shadebulb" cx="50" cy="49" r="6"/>' +
        '</svg></div></div>';
    },
    paint: function (node, st, attrs) {
      var ent = entOf(node);
      var on = st === 'on';
      var na = api.isNa(st);
      var p = na ? 0 : pctOf(attrs, on, ent);
      var cone = q(node, 'shadecone');
      if (cone) {
        var co = on && !na ? (0.10 + 0.25 * p / 100).toFixed(2) : '0';
        if (cone.getAttribute('fill-opacity') !== co) cone.setAttribute('fill-opacity', co);
        var cc = on ? 'lshade-cone on' : 'lshade-cone';
        if (cone.getAttribute('class') !== cc) cone.setAttribute('class', cc);
      }
      var shade = q(node, 'shadeshade');
      if (shade) {
        var sc = on ? 'lshade-shade on' : 'lshade-shade';
        if (shade.getAttribute('class') !== sc) shade.setAttribute('class', sc);
      }
      var bulb = q(node, 'shadebulb');
      if (bulb) {
        var bc = on ? 'lshade-bulb on' : 'lshade-bulb';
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
/* 灯插件「横灯带」（候选 · 2×1）：横向圆角灯带轨道 + 自左向右暖色液位 = 亮度，
 * 左端灯泡字形随开/关着色；图形居下半避让左上角名字带（nlc）。
 * 约束：Chrome 51/60 —— ES5；灰层 stroke-opacity .35；增量更新走 paint 钩子。 */
(function () {
  var HC = window.HC;
  if (!HC) return;
  var api = HC.api;
  var pctOf = HC.gesture.pctOf;
  var entOf = HC.gesture.entOf;
  var BULB = (window.ICONS && window.ICONS.bulb) || '';
  var X = 62, W = 118, Y = 54, H = 16, RX = H / 2; /* 灯带 y54..70 */

  function q(node, role) { return node.querySelector('[data-role="' + role + '"]'); }

  function paintCard(node, st, attrs) {
    var ent = entOf(node);
    var on = st === 'on';
    var na = api.isNa(st);
    var p = na ? 0 : pctOf(attrs, on, ent);
    var lit = on && !na;
    var f = q(node, 'fbar');
    if (f) {
      var fw = (W * p / 100).toFixed(1);
      if (f.getAttribute('width') !== fw) f.setAttribute('width', fw);
    }
    var w = q(node, 'w');
    if (w) {
      var v = lit ? '1' : '0';
      if (w.getAttribute('opacity') !== v) w.setAttribute('opacity', v);
    }
  }

  HC.define({
    id: 'hc.card.light.widebar', name: '横灯带', version: '1.0.0', kind: 'bundled',
    meta: { caps: [], sizes: [[2, 1]] },
    match: function (tile) { return tile.type === 'light'; },
    html: function (tile, st, attrs, size) {
      if (size && !(size.span === 2 && size.rows === 1)) return '';
      if (attrs && (attrs.entity_members || []).length) return '';
      var on = st === 'on';
      var p = pctOf(attrs, on, tile.entity);
      var lit = on && !api.isNa(st);
      return '<div class="lfb nlc" data-act="toggle">' +
        '<div class="lfx-core"><svg class="lfx-svg" viewBox="0 0 200 100">' +
        '<svg x="' + (X - 40) + '" y="' + (Y - 5) + '" width="26" height="26" viewBox="0 0 24 24" aria-hidden="true">' +
        '<path d="' + BULB + '" style="fill:var(--text-4)"/>' +
        '<g data-role="w" opacity="' + (lit ? 1 : 0) + '"><path d="' + BULB + '" style="fill:rgb(var(--lv-warm))"/></g>' +
        '</svg>' +
        '<rect x="' + X + '" y="' + Y + '" width="' + W + '" height="' + H + '" rx="' + RX + '" fill="none" style="stroke:var(--text-4)" stroke-width="3" stroke-opacity="0.35"/>' +
        '<rect data-role="fbar" x="' + X + '" y="' + Y + '" width="' + (W * p / 100).toFixed(1) + '" height="' + H + '" rx="' + RX + '" style="fill:rgb(var(--lv-warm))"/>' +
        '</svg></div></div>';
    },
    paint: paintCard
  });
})();
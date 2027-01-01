/* 灯插件「双涟漪」（候选 · 2×1）：外圈椭圆灰轨 + 内椭圆暖色填充深度 = 亮度，
 * 图形居下半避让左上角名字带（nlc）。约束：Chrome 51/60 —— ES5；增量更新走 paint 钩子。 */
(function () {
  var HC = window.HC;
  if (!HC) return;
  var api = HC.api;
  var pctOf = HC.gesture.pctOf;
  var entOf = HC.gesture.entOf;

  function q(node, role) { return node.querySelector('[data-role="' + role + '"]'); }

  function paintCard(node, st, attrs) {
    var ent = entOf(node);
    var on = st === 'on';
    var na = api.isNa(st);
    var p = na ? 0 : pctOf(attrs, on, ent);
    var lit = on && !na;
    var f = q(node, 'rip');
    if (f) {
      var v = lit ? (0.25 + 0.75 * p / 100).toFixed(2) : '0';
      if (f.getAttribute('fill-opacity') !== v) f.setAttribute('fill-opacity', v);
    }
    var r = q(node, 'ring');
    if (r) {
      var rv = lit ? (0.5 + 0.5 * p / 100).toFixed(2) : '0.35';
      if (r.getAttribute('stroke-opacity') !== rv) r.setAttribute('stroke-opacity', rv);
    }
  }

  HC.define({
    id: 'hc.card.light.wideripple', name: '双涟漪', version: '1.0.0', kind: 'bundled',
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
        '<ellipse data-role="rip" cx="100" cy="62" rx="42" ry="14" style="fill:rgb(var(--lv-warm))" fill-opacity="' + (lit ? (0.25 + 0.75 * p / 100).toFixed(2) : 0) + '"/>' +
        '<ellipse data-role="ring" cx="100" cy="62" rx="70" ry="22" fill="none" style="stroke:rgb(var(--lv-warm))" stroke-width="4" stroke-opacity="' + (lit ? (0.5 + 0.5 * p / 100).toFixed(2) : 0.35) + '"/>' +
        '</svg></div></div>';
    },
    paint: paintCard
  });
})();
/* 灯插件「点阵」（候选）：3×3 圆点阵，点亮点数 = 亮度（行主序），半亮未点=暖色淡透；
 * 关态=全灰点（.35 压暗）；族内基线同光晕环；约束：Chrome 51/60 —— 增量更新走 paint 循环。 */
(function () {
  var HC = window.HC;
  if (!HC) return;
  var api = HC.api;
  var pctOf = HC.gesture.pctOf;
  var entOf = HC.gesture.entOf;
  var XS = [38, 50, 62], YS = [38, 50, 62];
  var GRID = '';
  for (var gi = 0; gi < 9; gi++) {
    GRID += '<circle data-role="d' + gi + '" cx="' + XS[gi % 3] + '" cy="' + YS[Math.floor(gi / 3)] + '" r="4.5"/>';
  }

  function q(node, role) { return node.querySelector('[data-role="' + role + '"]'); }

  function paintCard(node, st, attrs) {
    var ent = entOf(node);
    var on = st === 'on';
    var na = api.isNa(st);
    var p = na ? 0 : pctOf(attrs, on, ent);
    var lit = on && !na;
    var n = lit ? Math.max(1, Math.round(p / 100 * 9)) : 0;
    for (var i = 0; i < 9; i++) {
      var d = q(node, 'd' + i);
      if (!d) continue;
      var v = lit ? (i < n ? '1' : '0.18') : '0';
      if (d.getAttribute('opacity') !== v) d.setAttribute('opacity', v);
    }
  }

  HC.define({
    id: 'hc.card.light.dotmatrix', name: '点阵', version: '1.0.0', kind: 'bundled',
    meta: { caps: [], sizes: [[1, 1]] },
    match: function (tile) { return tile.type === 'light'; },
    html: function (tile, st, attrs, size) {
      if (size && !(size.span === 1 && size.rows === 1)) return '';
      if (attrs && (attrs.entity_members || []).length) return '';
      var on = st === 'on';
      var p = pctOf(attrs, on, tile.entity);
      var lit = on && !api.isNa(st);
      var n = lit ? Math.max(1, Math.round(p / 100 * 9)) : 0;
      var wHtml = '';
      for (var i = 0; i < 9; i++) {
        wHtml += '<circle data-role="d' + i + '" cx="' + XS[i % 3] + '" cy="' + YS[Math.floor(i / 3)] + '" r="4.5" opacity="' + (lit ? (i < n ? '1' : '0.18') : '0') + '" style="fill:rgb(var(--lv-warm))"/>';
      }
      return '<div class="lfb" data-act="toggle">' +
        '<div class="lfx-core"><svg class="lfx-svg" viewBox="0 0 100 100">' +
        '<g style="fill:var(--text-4)" fill-opacity="0.35">' + GRID + '</g>' +
        '<g>' + wHtml + '</g>' +
        '</svg></div></div>';
    },
    paint: paintCard
  });

  HC.gesture.register({
    face: 'ldotm', drag: 'col', paint: paintCard,
    local: function (node, p) { paintCard(node, 'on', { brightness: Math.round(p * 2.55) }); }
  });
})();

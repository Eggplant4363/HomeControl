/* 灯插件「灌光柱」（候选）：竖置圆角柱轨道 + 自底向上暖色液位 = 亮度；关态=灰轨空柱；
 * 族内基线同光晕环；约束：Chrome 51/60 —— 灰层 var(--text-4) + stroke-opacity .35；增量更新走 paint。 */
(function () {
  var HC = window.HC;
  if (!HC) return;
  var api = HC.api;
  var pctOf = HC.gesture.pctOf;
  var entOf = HC.gesture.entOf;
  var TOP = 22, BOT = 78, H = BOT - TOP; /* 柱 y 22..78，中心 50 */
  var W = 20, X = 50 - W / 2, RX = W / 2; /* 柱宽（用户反馈 12 太细加宽），圆角=半径全圆头 */

  function q(node, role) { return node.querySelector('[data-role="' + role + '"]'); }

  function paintCard(node, st, attrs) {
    var ent = entOf(node);
    var on = st === 'on';
    var na = api.isNa(st);
    var p = na ? 0 : pctOf(attrs, on, ent);
    var lit = on && !na;
    var f = q(node, 'fbar');
    if (f) {
      var fy = (BOT - H * p / 100).toFixed(1), fh = (H * p / 100).toFixed(1);
      if (f.getAttribute('y') !== fy) f.setAttribute('y', fy);
      if (f.getAttribute('height') !== fh) f.setAttribute('height', fh);
    }
    var w = q(node, 'w');
    if (w) {
      var v = lit ? '1' : '0';
      if (w.getAttribute('opacity') !== v) w.setAttribute('opacity', v);
    }
  }

  HC.define({
    id: 'hc.card.light.fillbar', name: '灌光柱', version: '1.0.0', kind: 'bundled',
    meta: { caps: [], sizes: [[1, 1]] },
    match: function (tile) { return tile.type === 'light'; },
    html: function (tile, st, attrs, size) {
      if (size && !(size.span === 1 && size.rows === 1)) return '';
      if (attrs && (attrs.entity_members || []).length) return '';
      var on = st === 'on';
      var p = pctOf(attrs, on, tile.entity);
      var lit = on && !api.isNa(st);
      return '<div class="lfb" data-act="toggle">' +
        '<div class="lfx-core"><svg class="lfx-svg" viewBox="0 0 100 100">' +
        '<rect x="' + X + '" y="' + TOP + '" width="' + W + '" height="' + H + '" rx="' + RX + '" fill="none" style="stroke:var(--text-4)" stroke-width="3.5" stroke-opacity="0.35"/>' +
        '<g data-role="w" opacity="' + (lit ? 1 : 0) + '">' +
        '<rect data-role="fbar" x="' + X + '" y="' + (BOT - H * p / 100).toFixed(1) + '" width="' + W + '" height="' + (H * p / 100).toFixed(1) + '" rx="' + RX + '" style="fill:rgb(var(--lv-warm))"/>' +
        '</g>' +
        '</svg></div></div>';
    },
    paint: paintCard
  });

  HC.gesture.register({
    face: 'lfbar', drag: 'col', paint: paintCard,
    local: function (node, p) { paintCard(node, 'on', { brightness: Math.round(p * 2.55) }); }
  });
})();

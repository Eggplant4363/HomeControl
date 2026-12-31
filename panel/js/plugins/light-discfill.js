/* 灯插件「芯盘」（候选）：外圈环轨（族内 r45 基线）+ 内圆盘暖色填充深度 = 亮度；
 * 关态=灰轨+灰盘（.35 压暗）；约束：Chrome 51/60 —— 灰层裸值+压暗；增量更新走 paint。 */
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
    var w = q(node, 'w');
    if (w) {
      var v = (lit ? 0.3 + 0.7 * p / 100 : 0).toFixed(2);
      if (w.getAttribute('fill-opacity') !== v) w.setAttribute('fill-opacity', v);
    }
    var g = q(node, 'g');
    if (g) {
      var gv = lit ? '0' : '1';
      if (g.getAttribute('opacity') !== gv) g.setAttribute('opacity', gv);
    }
  }

  HC.define({
    id: 'hc.card.light.discfill', name: '芯盘', version: '1.0.0', kind: 'bundled',
    meta: { caps: [], sizes: [[1, 1]] },
    match: function (tile) { return tile.type === 'light'; },
    html: function (tile, st, attrs, size) {
      if (size && !(size.span === 1 && size.rows === 1)) return '';
      if (attrs && (attrs.entity_members || []).length) return '';
      var on = st === 'on';
      var p = pctOf(attrs, on, tile.entity);
      var lit = on && !api.isNa(st);
      return '<div class="lfb nlc" data-act="toggle">' +
        '<div class="lfx-core"><svg class="lfx-svg" viewBox="0 0 100 100">' +
        '<circle cx="50" cy="50" r="45" fill="none" style="stroke:var(--text-4)" stroke-width="5" stroke-opacity="0.35"/>' +
        '<circle data-role="g" cx="50" cy="50" r="30" opacity="' + (lit ? 0 : 1) + '" style="fill:var(--text-4)" fill-opacity="0.35"/>' +
        '<circle data-role="w" cx="50" cy="50" r="30" fill-opacity="' + (lit ? 0.3 + 0.7 * p / 100 : 0).toFixed(2) + '" style="fill:rgb(var(--lv-warm))"/>' +
        '</svg></div></div>';
    },
    paint: paintCard
  });

  HC.gesture.register({
    face: 'ldisc', drag: 'ring', ringR: 45, paint: paintCard,
    local: function (node, p) { paintCard(node, 'on', { brightness: Math.round(p * 2.55) }); }
  });
})();

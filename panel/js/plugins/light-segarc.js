/* 灯插件「段环」（候选）：十二段圆弧环（族内 r45 基线），点亮段数 = 亮度（行主序顺时针）；
 * 关态=全灰段（.35 压暗）无暖段；约束：Chrome 51/60 —— 灰层裸值+压暗；增量更新走 paint（dasharray 串）。 */
(function () {
  var HC = window.HC;
  if (!HC) return;
  var api = HC.api;
  var pctOf = HC.gesture.pctOf;
  var entOf = HC.gesture.entOf;
  var R = 45;
  var C = 2 * Math.PI * R;
  var SEG = 12, PER = C / SEG, DASH = 19.5, GAP = PER - DASH;

  function q(node, role) { return node.querySelector('[data-role="' + role + '"]'); }
  function litDash(n) {
    var a = [], i;
    for (i = 0; i < n; i++) { a.push(DASH.toFixed(1)); a.push(GAP.toFixed(2)); }
    a.push(Math.max(0, C - n * PER).toFixed(1));
    return a.join(' ');
  }

  function paintCard(node, st, attrs) {
    var ent = entOf(node);
    var on = st === 'on';
    var na = api.isNa(st);
    var p = na ? 0 : pctOf(attrs, on, ent);
    var lit = on && !na;
    var n = lit ? Math.max(1, Math.round(p / 100 * SEG)) : 0;
    var w = q(node, 'w');
    if (w) {
      var dv = litDash(n);
      if (w.getAttribute('stroke-dasharray') !== dv) w.setAttribute('stroke-dasharray', dv);
      var v = n > 0 ? '1' : '0';
      if (w.getAttribute('opacity') !== v) w.setAttribute('opacity', v);
    }
  }

  HC.define({
    id: 'hc.card.light.segarc', name: '段环', version: '1.0.0', kind: 'bundled',
    meta: { caps: [], sizes: [[1, 1]] },
    match: function (tile) { return tile.type === 'light'; },
    html: function (tile, st, attrs, size) {
      if (size && !(size.span === 1 && size.rows === 1)) return '';
      if (attrs && (attrs.entity_members || []).length) return '';
      var on = st === 'on';
      var p = pctOf(attrs, on, tile.entity);
      var lit = on && !api.isNa(st);
      var n = lit ? Math.max(1, Math.round(p / 100 * SEG)) : 0;
      var track = DASH.toFixed(1) + ' ' + GAP.toFixed(2);
      return '<div class="lfb nlc" data-act="toggle">' +
        '<div class="lfx-core"><svg class="lfx-svg" viewBox="0 0 100 100">' +
        '<circle cx="50" cy="50" r="' + R + '" fill="none" style="stroke:var(--text-4)" stroke-width="5" stroke-opacity="0.35" stroke-dasharray="' + track + '" transform="rotate(-90 50 50)"/>' +
        '<circle data-role="w" cx="50" cy="50" r="' + R + '" fill="none" style="stroke:rgb(var(--lv-warm))" stroke-width="5" stroke-dasharray="' + litDash(n) + '" opacity="' + (n > 0 ? 1 : 0) + '" transform="rotate(-90 50 50)"/>' +
        '</svg></div></div>';
    },
    paint: paintCard
  });

  HC.gesture.register({
    face: 'lseg', drag: 'ring', ringR: R, paint: paintCard,
    local: function (node, p) { paintCard(node, 'on', { brightness: Math.round(p * 2.55) }); }
  });
})();

/* 灯插件「灯座开关」（豆包提案 · 100×100 网格、笔画 3.5）：灯头 d24 + 灯座宽 18 内短线 10；
 * 开=灯头暖色填充，关=灯头和灯座均深灰；整卡可点切换；竖拖调亮度。 */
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
    var v = (on && !na ? 0.35 + 0.65 * p / 100 : 0).toFixed(2);
    var w = q(node, 'w');
    if (w && w.style.opacity !== v) w.style.opacity = v;
  }

  HC.define({
    id: 'hc.card.light.socket', name: '灯座开关', version: '1.0.0', kind: 'bundled',
    meta: { caps: [], sizes: [[1, 1]] },
    match: function (tile) { return tile.type === 'light'; },
    html: function (tile, st, attrs, size) {
      if (size && !(size.span === 1 && size.rows === 1)) return '';
      if (attrs && (attrs.entity_members || []).length) return '';
      var on = st === 'on';
      var p = pctOf(attrs, on, tile.entity);
      var lit = on && !api.isNa(st);
      var v = (lit ? 0.35 + 0.65 * p / 100 : 0).toFixed(2);
      return '<div class="lsocket" data-act="toggle">' +
        '<div class="lfx-core"><svg class="lfx-svg" viewBox="0 0 100 100">' +
        '<circle cx="50" cy="42" r="12" fill="var(--text-4)" fill-opacity="0.35" style="stroke:var(--text-4)" stroke-width="3.5"/>' +
        '<rect x="41" y="54" width="18" height="14" rx="3" fill="none" style="stroke:var(--text-4)" stroke-width="3.5"/>' +
        '<line x1="50" y1="58" x2="50" y2="64" style="stroke:var(--text-4)" stroke-width="3.5"/>' +
        '<g data-role="w" style="opacity:' + v + '">' +
        '<circle cx="50" cy="42" r="12" style="fill:rgb(var(--lv-warm))"/>' +
        '</g></svg></div></div>';
    },
    paint: paintCard
  });

  HC.gesture.register({
    face: 'lsocket', drag: 'col', paint: paintCard,
    local: function (node, p) { paintCard(node, 'on', { brightness: Math.round(p * 2.55) }); }
  });
})();

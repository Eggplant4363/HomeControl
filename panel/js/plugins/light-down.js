/* 灯插件「筒灯侧视」（豆包提案 · 100×100 网格、笔画 3.5）：顶条宽 30 + 灯口宽 22 高 10；
 * 开=灯口暖色填充+淡光锥，关=灰描边深灰填充；整卡可点切换；竖拖调亮度。 */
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
    id: 'hc.card.light.down', name: '筒灯侧视', version: '1.0.0', kind: 'bundled',
    meta: { caps: [], sizes: [[1, 1]] },
    match: function (tile) { return tile.type === 'light'; },
    html: function (tile, st, attrs, size) {
      if (size && !(size.span === 1 && size.rows === 1)) return '';
      if (attrs && (attrs.entity_members || []).length) return '';
      var on = st === 'on';
      var p = pctOf(attrs, on, tile.entity);
      var lit = on && !api.isNa(st);
      var v = (lit ? 0.35 + 0.65 * p / 100 : 0).toFixed(2);
      return '<div class="ldown" data-act="toggle">' +
        '<div class="lfx-core"><svg class="lfx-svg" viewBox="0 0 100 100">' +
        '<rect x="35" y="30" width="30" height="9" rx="4" fill="none" style="stroke:var(--text-4)" stroke-width="3.5"/>' +
        '<rect x="39" y="39" width="22" height="10" fill="var(--text-4)" fill-opacity="0.35"/>' +
        '<g data-role="w" style="opacity:' + v + '">' +
        '<path d="M39 49 L31 70 L69 70 L61 49 Z" style="fill:rgb(var(--lv-warm))" fill-opacity="0.3"/>' +
        '<rect x="39" y="39" width="22" height="10" style="fill:rgb(var(--lv-warm))"/>' +
        '</g></svg></div></div>';
    },
    paint: paintCard
  });

  HC.gesture.register({
    face: 'ldown', drag: 'col', paint: paintCard,
    local: function (node, p) { paintCard(node, 'on', { brightness: Math.round(p * 2.55) }); }
  });
})();

/* 灯插件「吸顶圆灯」（豆包提案 · 100×100 网格、笔画 3.5、外廓 d48）：外圆 + 内圆盘 d26 + 中心短线 10；
 * 开=内圆盘点亮+光晕，关=内圆盘深灰、光晕消失；整卡可点切换；竖拖调亮度。 */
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
    id: 'hc.card.light.ceiling', name: '吸顶圆灯', version: '1.0.0', kind: 'bundled',
    meta: { caps: [], sizes: [[1, 1]] },
    match: function (tile) { return tile.type === 'light'; },
    html: function (tile, st, attrs, size) {
      if (size && !(size.span === 1 && size.rows === 1)) return '';
      if (attrs && (attrs.entity_members || []).length) return '';
      var on = st === 'on';
      var p = pctOf(attrs, on, tile.entity);
      var lit = on && !api.isNa(st);
      var v = (lit ? 0.35 + 0.65 * p / 100 : 0).toFixed(2);
      return '<div class="lceiling" data-act="toggle">' +
        '<div class="lfx-core"><svg class="lfx-svg" viewBox="0 0 100 100">' +
        '<defs><radialGradient id="gceiling">' +
        '<stop offset="0" style="stop-color:rgb(var(--lv-warm))" stop-opacity="0.6"/>' +
        '<stop offset="1" style="stop-color:rgb(var(--lv-warm))" stop-opacity="0"/>' +
        '</radialGradient></defs>' +
        '<circle cx="50" cy="50" r="24" fill="none" style="stroke:var(--text-4)" stroke-width="3.5"/>' +
        '<circle cx="50" cy="50" r="13" fill="var(--text-4)" fill-opacity="0.35"/>' +
        '<g data-role="w" style="opacity:' + v + '">' +
        '<circle cx="50" cy="50" r="30" fill="url(#gceiling)"/>' +
        '<circle cx="50" cy="50" r="13" style="fill:rgb(var(--lv-warm))"/>' +
        '<line x1="45" y1="50" x2="55" y2="50" style="stroke:var(--bg-deep)" stroke-width="3.5"/>' +
        '</g></svg></div></div>';
    },
    paint: paintCard
  });

  HC.gesture.register({
    face: 'lceiling', drag: 'col', paint: paintCard,
    local: function (node, p) { paintCard(node, 'on', { brightness: Math.round(p * 2.55) }); }
  });
})();

/* 灯插件「暖白圆灯」（豆包新一轮 · 设计级色相 tint=暖白）：d48 外圆 + d26 内圆灯面 + 中心短横；
 * 开=色相灯面+一圈光晕，关=深灰；主体垂直居中不下坠（去掉底条堆叠）。
 * 约束：Chrome 51/60 —— 灰层 var(--text-4) 裸值（全色值变量不能套 rgb()）；增量更新走 paint 钩子。 */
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
    id: 'hc.card.light.warmdisc', name: '暖白圆灯', version: '1.0.0', kind: 'bundled',
    tint: '255,214,165',
    meta: { caps: [], sizes: [[1, 1]] },
    match: function (tile) { return tile.type === 'light'; },
    html: function (tile, st, attrs, size) {
      if (size && !(size.span === 1 && size.rows === 1)) return '';
      if (attrs && (attrs.entity_members || []).length) return '';
      var on = st === 'on';
      var p = pctOf(attrs, on, tile.entity);
      var lit = on && !api.isNa(st);
      var v = (lit ? 0.35 + 0.65 * p / 100 : 0).toFixed(2);
      return '<div class="lwdisc" data-act="toggle">' +
        '<div class="lfx-core"><svg class="lfx-svg" viewBox="0 0 100 100">' +
        '<defs><radialGradient id="gwd">' +
        '<stop offset="0" style="stop-color:rgb(var(--lv-warm))" stop-opacity="0.45"/>' +
        '<stop offset="1" style="stop-color:rgb(var(--lv-warm))" stop-opacity="0"/>' +
        '</radialGradient></defs>' +
        '<circle cx="50" cy="50" r="24" fill="none" style="stroke:var(--text-4)" stroke-width="3.5"/>' +
        '<circle cx="50" cy="50" r="13" fill="rgb(var(--text-4))" fill-opacity="0.35"/>' +
        '<g data-role="w" style="opacity:' + v + '">' +
        '<circle cx="50" cy="50" r="30" fill="url(#gwd)"/>' +
        '<circle cx="50" cy="50" r="24" fill="none" style="stroke:rgb(var(--lv-warm))" stroke-width="3.5"/>' +
        '<circle cx="50" cy="50" r="13" style="fill:rgb(var(--lv-warm))"/>' +
        '</g>' +
        '<line x1="45" y1="50" x2="55" y2="50" style="stroke:var(--bg-deep)" stroke-width="3.5"/>' +
        '</svg></div></div>';
    },
    paint: paintCard
  });

  HC.gesture.register({
    face: 'lwdisc', drag: 'col', paint: paintCard,
    local: function (node, p) { paintCard(node, 'on', { brightness: Math.round(p * 2.55) }); }
  });
})();

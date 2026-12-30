/* 灯插件「琥珀吊灯」（豆包新一轮 · tint=琥珀）：d24 灯头 + 宽 18 灯座 + 座内短线 10；
 * 开=灯头点亮+光晕，关=深灰灯头灯座；间距收紧整体上移、重心稳定。
 * 约束：Chrome 51/60 —— 灰层 var(--text-4) 裸值；增量更新走 paint 钩子。 */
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
    id: 'hc.card.light.amberpendant', name: '琥珀吊灯', version: '1.0.0', kind: 'bundled',
    tint: '255,187,102',
    meta: { caps: [], sizes: [[1, 1]] },
    match: function (tile) { return tile.type === 'light'; },
    html: function (tile, st, attrs, size) {
      if (size && !(size.span === 1 && size.rows === 1)) return '';
      if (attrs && (attrs.entity_members || []).length) return '';
      var on = st === 'on';
      var p = pctOf(attrs, on, tile.entity);
      var lit = on && !api.isNa(st);
      var v = (lit ? 0.35 + 0.65 * p / 100 : 0).toFixed(2);
      return '<div class="lampd" data-act="toggle">' +
        '<div class="lfx-core"><svg class="lfx-svg" viewBox="0 0 100 100">' +
        '<defs><radialGradient id="gap">' +
        '<stop offset="0" style="stop-color:rgb(var(--lv-warm))" stop-opacity="0.5"/>' +
        '<stop offset="1" style="stop-color:rgb(var(--lv-warm))" stop-opacity="0"/>' +
        '</radialGradient></defs>' +
        '<circle cx="50" cy="42" r="12" fill="none" style="stroke:var(--text-4)" stroke-width="3.5"/>' +
        '<rect x="41" y="56" width="18" height="10" rx="3" fill="none" style="stroke:var(--text-4)" stroke-width="3.5"/>' +
        '<line x1="45" y1="61" x2="55" y2="61" style="stroke:var(--text-4)" stroke-width="3.5"/>' +
        '<g data-role="w" style="opacity:' + v + '">' +
        '<circle cx="50" cy="42" r="24" fill="url(#gap)"/>' +
        '<circle cx="50" cy="42" r="12" style="fill:rgb(var(--lv-warm))"/>' +
        '<line x1="45" y1="61" x2="55" y2="61" style="stroke:rgb(var(--lv-warm))" stroke-width="3.5"/>' +
        '</g>' +
        '</svg></div></div>';
    },
    paint: paintCard
  });

  HC.gesture.register({
    face: 'lampd', drag: 'col', paint: paintCard,
    local: function (node, p) { paintCard(node, 'on', { brightness: Math.round(p * 2.55) }); }
  });
})();

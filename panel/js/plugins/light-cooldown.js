/* 灯插件「冷白筒灯」（豆包新一轮 · tint=冷白）：宽 30 顶条 + 宽 22 灯口；
 * 开=冷白灯口+光晕，关=统一深灰；底座压缩、整体居中不贴底。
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
    id: 'hc.card.light.cooldown', name: '冷白筒灯', version: '1.0.0', kind: 'bundled',
    tint: '168,214,255',
    meta: { caps: [], sizes: [[1, 1]] },
    match: function (tile) { return tile.type === 'light'; },
    html: function (tile, st, attrs, size) {
      if (size && !(size.span === 1 && size.rows === 1)) return '';
      if (attrs && (attrs.entity_members || []).length) return '';
      var on = st === 'on';
      var p = pctOf(attrs, on, tile.entity);
      var lit = on && !api.isNa(st);
      var v = (lit ? 0.35 + 0.65 * p / 100 : 0).toFixed(2);
      return '<div class="lcdwn" data-act="toggle">' +
        '<div class="lfx-core"><svg class="lfx-svg" viewBox="0 0 100 100">' +
        '<defs><radialGradient id="gcd">' +
        '<stop offset="0" style="stop-color:rgb(var(--lv-warm))" stop-opacity="0.4"/>' +
        '<stop offset="1" style="stop-color:rgb(var(--lv-warm))" stop-opacity="0"/>' +
        '</radialGradient></defs>' +
        '<rect x="35" y="40" width="30" height="8" rx="4" fill="none" style="stroke:var(--text-4)" stroke-width="3.5"/>' +
        '<rect x="39" y="50" width="22" height="10" fill="rgb(var(--text-4))" fill-opacity="0.35"/>' +
        '<g data-role="w" style="opacity:' + v + '">' +
        '<circle cx="50" cy="55" r="24" fill="url(#gcd)"/>' +
        '<rect x="39" y="50" width="22" height="10" style="fill:rgb(var(--lv-warm))"/>' +
        '</g>' +
        '</svg></div></div>';
    },
    paint: paintCard
  });

  HC.gesture.register({
    face: 'lcdwn', drag: 'col', paint: paintCard,
    local: function (node, p) { paintCard(node, 'on', { brightness: Math.round(p * 2.55) }); }
  });
})();

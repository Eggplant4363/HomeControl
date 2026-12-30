/* 灯插件「淡绿线性灯」（豆包新一轮 · tint=淡绿）：吊线 10 + 灯体宽 34 + 发光线长 22；
 * 开=灯体点亮+光晕，关=深灰描边填充；三段整体居中不堆叠到底。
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
    id: 'hc.card.light.greenlinear', name: '淡绿线性灯', version: '1.0.0', kind: 'bundled',
    tint: '140,224,170',
    meta: { caps: [], sizes: [[1, 1]] },
    match: function (tile) { return tile.type === 'light'; },
    html: function (tile, st, attrs, size) {
      if (size && !(size.span === 1 && size.rows === 1)) return '';
      if (attrs && (attrs.entity_members || []).length) return '';
      var on = st === 'on';
      var p = pctOf(attrs, on, tile.entity);
      var lit = on && !api.isNa(st);
      var v = (lit ? 0.35 + 0.65 * p / 100 : 0).toFixed(2);
      return '<div class="lglin" data-act="toggle">' +
        '<div class="lfx-core"><svg class="lfx-svg" viewBox="0 0 100 100">' +
        '<defs><radialGradient id="ggl">' +
        '<stop offset="0" style="stop-color:rgb(var(--lv-warm))" stop-opacity="0.4"/>' +
        '<stop offset="1" style="stop-color:rgb(var(--lv-warm))" stop-opacity="0"/>' +
        '</radialGradient></defs>' +
        '<line x1="50" y1="35" x2="50" y2="45" style="stroke:var(--text-4)" stroke-width="3.5"/>' +
        '<rect x="33" y="45" width="34" height="10" rx="5" fill="rgb(var(--text-4))" fill-opacity="0.35" style="stroke:var(--text-4)" stroke-width="3.5"/>' +
        '<line x1="39" y1="61" x2="61" y2="61" style="stroke:var(--text-4)" stroke-width="3.5"/>' +
        '<g data-role="w" style="opacity:' + v + '">' +
        '<circle cx="50" cy="50" r="26" fill="url(#ggl)"/>' +
        '<rect x="33" y="45" width="34" height="10" rx="5" style="fill:rgb(var(--lv-warm))"/>' +
        '<line x1="39" y1="61" x2="61" y2="61" style="stroke:rgb(var(--lv-warm))" stroke-width="3.5"/>' +
        '</g>' +
        '</svg></div></div>';
    },
    paint: paintCard
  });

  HC.gesture.register({
    face: 'lglin', drag: 'col', paint: paintCard,
    local: function (node, p) { paintCard(node, 'on', { brightness: Math.round(p * 2.55) }); }
  });
})();

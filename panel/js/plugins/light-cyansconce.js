/* 灯插件「淡青壁灯」（豆包新一轮 · tint=淡青）：高 28 安装板 + d30 半圆右凸；
 * 开=淡青半圆+光晕，关=深灰轮廓；左右视觉重量平衡、取消向下光束。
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
    id: 'hc.card.light.cyansconce', name: '淡青壁灯', version: '1.0.0', kind: 'bundled',
    tint: '122,209,209',
    meta: { caps: [], sizes: [[1, 1]] },
    match: function (tile) { return tile.type === 'light'; },
    html: function (tile, st, attrs, size) {
      if (size && !(size.span === 1 && size.rows === 1)) return '';
      if (attrs && (attrs.entity_members || []).length) return '';
      var on = st === 'on';
      var p = pctOf(attrs, on, tile.entity);
      var lit = on && !api.isNa(st);
      var v = (lit ? 0.35 + 0.65 * p / 100 : 0).toFixed(2);
      return '<div class="lcscon" data-act="toggle">' +
        '<div class="lfx-core"><svg class="lfx-svg" viewBox="0 0 100 100">' +
        '<defs><radialGradient id="gcs">' +
        '<stop offset="0" style="stop-color:rgb(var(--lv-warm))" stop-opacity="0.4"/>' +
        '<stop offset="1" style="stop-color:rgb(var(--lv-warm))" stop-opacity="0"/>' +
        '</radialGradient></defs>' +
        '<rect x="38" y="36" width="8" height="28" rx="3" fill="none" style="stroke:var(--text-4)" stroke-width="3.5"/>' +
        '<path d="M46 35 A15 15 0 0 1 46 65 Z" fill="rgb(var(--text-4))" fill-opacity="0.35"/>' +
        '<g data-role="w" style="opacity:' + v + '">' +
        '<circle cx="50" cy="50" r="26" fill="url(#gcs)"/>' +
        '<path d="M46 35 A15 15 0 0 1 46 65 Z" style="fill:rgb(var(--lv-warm));stroke:rgb(var(--lv-warm))" stroke-width="3.5"/>' +
        '</g>' +
        '</svg></div></div>';
    },
    paint: paintCard
  });

  HC.gesture.register({
    face: 'lcscon', drag: 'col', paint: paintCard,
    local: function (node, p) { paintCard(node, 'on', { brightness: Math.round(p * 2.55) }); }
  });
})();

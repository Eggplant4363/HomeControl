/* 灯插件「壁灯半圆」（豆包提案 · 100×100 网格、笔画 3.5）：安装板高 28 + 半圆 d30 右侧凸出；
 * 开=半圆暖色填充，关=深灰无光晕；整卡可点切换；竖拖调亮度。 */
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
    id: 'hc.card.light.sconce', name: '壁灯半圆', version: '1.0.0', kind: 'bundled',
    meta: { caps: [], sizes: [[1, 1]] },
    match: function (tile) { return tile.type === 'light'; },
    html: function (tile, st, attrs, size) {
      if (size && !(size.span === 1 && size.rows === 1)) return '';
      if (attrs && (attrs.entity_members || []).length) return '';
      var on = st === 'on';
      var p = pctOf(attrs, on, tile.entity);
      var lit = on && !api.isNa(st);
      var v = (lit ? 0.35 + 0.65 * p / 100 : 0).toFixed(2);
      return '<div class="lsconce" data-act="toggle">' +
        '<div class="lfx-core"><svg class="lfx-svg" viewBox="0 0 100 100">' +
        '<rect x="36" y="36" width="8" height="28" rx="3" fill="none" style="stroke:var(--text-4)" stroke-width="3.5"/>' +
        '<path d="M44 35 A15 15 0 0 1 44 65 Z" fill="var(--text-4)" fill-opacity="0.35" style="stroke:var(--text-4)" stroke-width="3.5"/>' +
        '<g data-role="w" style="opacity:' + v + '">' +
        '<path d="M44 35 A15 15 0 0 1 44 65 Z" style="fill:rgb(var(--lv-warm));stroke:rgb(var(--lv-warm))" stroke-width="3.5"/>' +
        '</g></svg></div></div>';
    },
    paint: paintCard
  });

  HC.gesture.register({
    face: 'lsconce', drag: 'col', paint: paintCard,
    local: function (node, p) { paintCard(node, 'on', { brightness: Math.round(p * 2.55) }); }
  });
})();

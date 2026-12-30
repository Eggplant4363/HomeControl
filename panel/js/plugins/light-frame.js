/* 灯插件「圆框灯泡」（豆包提案 · 100×100 网格、笔画 3.5、外廓 d48）：灰描边外圆 + 内灯泡；
 * 开=暖色填充+一圈功能性光晕，关=灰描边深灰填充无光晕；整卡可点切换；
 * 拖拽走 hc-gesture 总线（竖拖=调亮度，缩样只本地演示）；非 1×1 与灯组弃权。
 * 约束：Chrome 51/60 —— 不用 flex gap、不用内联元素边框/背景盒，装饰走 SVG。 */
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
    id: 'hc.card.light.frame', name: '圆框灯泡', version: '1.0.0', kind: 'bundled',
    meta: { caps: [], sizes: [[1, 1]] },
    match: function (tile) { return tile.type === 'light'; },
    html: function (tile, st, attrs, size) {
      if (size && !(size.span === 1 && size.rows === 1)) return '';
      if (attrs && (attrs.entity_members || []).length) return '';
      var on = st === 'on';
      var p = pctOf(attrs, on, tile.entity);
      var lit = on && !api.isNa(st);
      var v = (lit ? 0.35 + 0.65 * p / 100 : 0).toFixed(2);
      return '<div class="lframe" data-act="toggle">' +
        '<div class="lfx-core"><svg class="lfx-svg" viewBox="0 0 100 100">' +
        '<defs><radialGradient id="gframe">' +
        '<stop offset="0" style="stop-color:rgb(var(--lv-warm))" stop-opacity="0.7"/>' +
        '<stop offset="1" style="stop-color:rgb(var(--lv-warm))" stop-opacity="0"/>' +
        '</radialGradient></defs>' +
        '<circle cx="50" cy="50" r="24" fill="none" style="stroke:var(--text-4)" stroke-width="3.5"/>' +
        '<circle cx="50" cy="50" r="13" fill="var(--text-4)" fill-opacity="0.35"/>' +
        '<g data-role="w" style="opacity:' + v + '">' +
        '<circle cx="50" cy="50" r="30" fill="url(#gframe)"/>' +
        '<circle cx="50" cy="50" r="24" fill="none" style="stroke:rgb(var(--lv-warm))" stroke-width="3.5"/>' +
        '<circle cx="50" cy="46" r="8" style="fill:rgb(var(--lv-warm))"/>' +
        '<rect x="46" y="52" width="8" height="10" rx="2" style="fill:rgb(var(--lv-warm))"/>' +
        '</g></svg></div></div>';
    },
    paint: paintCard
  });

  HC.gesture.register({
    face: 'lframe', drag: 'col', paint: paintCard,
    local: function (node, p) { paintCard(node, 'on', { brightness: Math.round(p * 2.55) }); }
  });
})();

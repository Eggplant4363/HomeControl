/* 灯插件「光球」（备选卡面 5/5）：1×1 一颗径向渐变柔光球 + 亮核，强度=亮度；
 * 关=只留一圈细轨；整卡可点切换；拖拽走 hc-gesture 总线（竖拖=调亮度，缩样只本地演示）；
 * 非 1×1 与灯组弃权，回落宿主模板。
 * 设计语言（SF Symbols 式）：单线圆头描边、单一暖色重音、光以渐变呈现。
 * 约束：Chrome 51/60 —— 不用 flex gap、不用内联元素边框/背景盒，装饰走 SVG；增量更新走 paint 钩子。 */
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
    var base = on && !na ? 0.35 + 0.65 * p / 100 : 0;
    var halo = q(node, 'orbhalo');
    if (halo) {
      var v = base.toFixed(2);
      if (halo.getAttribute('fill-opacity') !== v) halo.setAttribute('fill-opacity', v);
    }
    var core = q(node, 'orbcore');
    if (core) {
      var cv = Math.min(1, base * 1.1).toFixed(2);
      if (core.getAttribute('fill-opacity') !== cv) core.setAttribute('fill-opacity', cv);
    }
  }

  HC.define({
    id: 'hc.card.light.orb', name: '光球', version: '1.0.0', kind: 'bundled',
    meta: { caps: [], sizes: [[1, 1]] },
    match: function (tile) { return tile.type === 'light'; },
    html: function (tile, st, attrs, size) {
      if (size && !(size.span === 1 && size.rows === 1)) return '';
      if (attrs && (attrs.entity_members || []).length) return '';
      var on = st === 'on';
      var p = pctOf(attrs, on, tile.entity);
      var lit = on && !api.isNa(st);
      var base = lit ? 0.35 + 0.65 * p / 100 : 0;
      return '<div class="lorb" data-act="toggle">' +
        '<div class="lfx-core"><svg class="lfx-svg" viewBox="0 0 100 100">' +
        '<defs><radialGradient id="gorb">' +
        '<stop offset="0" style="stop-color:rgb(var(--lv-warm))" stop-opacity="0.85"/>' +
        '<stop offset="0.55" style="stop-color:rgb(var(--lv-warm))" stop-opacity="0.3"/>' +
        '<stop offset="1" style="stop-color:rgb(var(--lv-warm))" stop-opacity="0"/>' +
        '</radialGradient></defs>' +
        '<circle class="lorb-ring" cx="50" cy="50" r="30"/>' +
        '<circle class="lorb-halo" data-role="orbhalo" fill="url(#gorb)" fill-opacity="' + base.toFixed(2) + '" cx="50" cy="50" r="30"/>' +
        '<circle class="lorb-core" data-role="orbcore" fill-opacity="' + Math.min(1, base * 1.1).toFixed(2) + '" cx="50" cy="50" r="11"/>' +
        '</svg></div></div>';
    },
    paint: paintCard
  });

  /* 统一手势登记：竖拖面 */
  HC.gesture.register({
    face: 'lorb', drag: 'col', paint: paintCard,
    local: function (node, p) { paintCard(node, 'on', { brightness: Math.round(p * 2.55) }); }
  });
})();
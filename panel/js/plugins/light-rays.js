/* 灯插件「流光」（备选卡面 3/5）：1×1 中心圆 + 八向圆头光线，光线透明度=亮度（关=极淡射线）；
 * 整卡可点切换；拖拽走 hc-gesture 总线（竖拖=调亮度，缩样只本地演示）；非 1×1 与灯组弃权，回落宿主模板。
 * 设计语言（SF Symbols 式）：单线圆头描边、单一暖色重音、光以渐变呈现。
 * 约束：Chrome 51/60 —— 不用 flex gap、不用内联元素边框/背景盒，装饰走 SVG；增量更新走 paint 钩子。 */
(function () {
  var HC = window.HC;
  if (!HC) return;
  var api = HC.api;
  var pctOf = HC.gesture.pctOf;
  var entOf = HC.gesture.entOf;

  function q(node, role) { return node.querySelector('[data-role="' + role + '"]'); }
  /* 八向圆头射线：内半径 16、外半径 27，等角度排布（构建一次复用） */
  var RAYS = (function () {
    var s = '';
    for (var i = 0; i < 8; i++) {
      var a = Math.PI / 4 * i;
      var c = Math.cos(a), n = Math.sin(a);
      s += '<line x1="' + (50 + c * 16).toFixed(1) + '" y1="' + (50 + n * 16).toFixed(1) +
        '" x2="' + (50 + c * 27).toFixed(1) + '" y2="' + (50 + n * 27).toFixed(1) + '"/>';
    }
    return s;
  })();

  function paintCard(node, st, attrs) {
    var ent = entOf(node);
    var on = st === 'on';
    var na = api.isNa(st);
    var p = na ? 0 : pctOf(attrs, on, ent);
    var lit = on && !na;
    var g = q(node, 'rayg');
    if (g) {
      var v = lit ? (0.25 + 0.75 * p / 100).toFixed(2) : '0.12';
      if (g.getAttribute('opacity') !== v) g.setAttribute('opacity', v);
    }
    var b = node.querySelector('.lrays-bulb');
    if (b) {
      var bc = lit ? 'lrays-bulb on' : 'lrays-bulb';
      if (b.getAttribute('class') !== bc) b.setAttribute('class', bc);
    }
  }

  HC.define({
    id: 'hc.card.light.rays', name: '流光', version: '1.0.0', kind: 'bundled',
    meta: { caps: [], sizes: [[1, 1]] },
    match: function (tile) { return tile.type === 'light'; },
    html: function (tile, st, attrs, size) {
      if (size && !(size.span === 1 && size.rows === 1)) return '';
      if (attrs && (attrs.entity_members || []).length) return '';
      var on = st === 'on';
      var p = pctOf(attrs, on, tile.entity);
      var lit = on && !api.isNa(st);
      var ro = lit ? (0.25 + 0.75 * p / 100).toFixed(2) : '0.12';
      return '<div class="lrays" data-act="toggle">' +
        '<div class="lfx-core"><svg class="lfx-svg" viewBox="0 0 100 100">' +
        '<g class="lrays-rays" data-role="rayg" opacity="' + ro + '">' + RAYS + '</g>' +
        '<circle class="lrays-bulb' + (lit ? ' on' : '') + '" cx="50" cy="50" r="8"/>' +
        '</svg></div></div>';
    },
    paint: paintCard
  });

  /* 统一手势登记：竖拖面 */
  HC.gesture.register({
    face: 'lrays', drag: 'col', paint: paintCard,
    local: function (node, p) { paintCard(node, 'on', { brightness: Math.round(p * 2.55) }); }
  });
})();
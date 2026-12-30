/* 灯插件「灯罩」（备选卡面 2/5）：1×1 吊灯——单线圆顶灯罩 +  bulb 圆点 + 向下光锥渐变，光锥浓度=亮度；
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

  function paintCard(node, st, attrs) {
    var ent = entOf(node);
    var on = st === 'on';
    var na = api.isNa(st);
    var p = na ? 0 : pctOf(attrs, on, ent);
    var lit = on && !na;
    var cone = q(node, 'shadecone');
    if (cone) {
      var co = lit ? (0.5 + 0.5 * p / 100).toFixed(2) : '0';
      if (cone.getAttribute('fill-opacity') !== co) cone.setAttribute('fill-opacity', co);
    }
    var shade = q(node, 'shadeshade');
    if (shade) {
      var sc = lit ? 'lshade-shade on' : 'lshade-shade';
      if (shade.getAttribute('class') !== sc) shade.setAttribute('class', sc);
    }
    var bulb = q(node, 'shadebulb');
    if (bulb) {
      var bc = lit ? 'lshade-bulb on' : 'lshade-bulb';
      if (bulb.getAttribute('class') !== bc) bulb.setAttribute('class', bc);
    }
  }

  HC.define({
    id: 'hc.card.light.shade', name: '灯罩', version: '1.0.0', kind: 'bundled',
    meta: { caps: [], sizes: [[1, 1]] },
    match: function (tile) { return tile.type === 'light'; },
    html: function (tile, st, attrs, size) {
      if (size && !(size.span === 1 && size.rows === 1)) return '';
      if (attrs && (attrs.entity_members || []).length) return '';
      var on = st === 'on';
      var p = pctOf(attrs, on, tile.entity);
      return '<div class="lshade" data-act="toggle">' +
        '<div class="lfx-core"><svg class="lfx-svg" viewBox="0 0 100 100">' +
        '<defs><linearGradient id="gshade" x1="0" y1="0" x2="0" y2="1">' +
        '<stop offset="0" style="stop-color:rgb(var(--lv-warm))" stop-opacity="0.45"/>' +
        '<stop offset="1" style="stop-color:rgb(var(--lv-warm))" stop-opacity="0"/>' +
        '</linearGradient></defs>' +
        '<line class="lshade-cord" x1="50" y1="8" x2="50" y2="24"/>' +
        '<path class="lshade-cone" data-role="shadecone" fill="url(#gshade)" fill-opacity="0" d="M34 46 L27 84 L73 84 L66 46 Z"/>' +
        '<path class="lshade-shade" data-role="shadeshade" d="M31 46 Q31 24 50 24 Q69 24 69 46"/>' +
        '<circle class="lshade-bulb" data-role="shadebulb" cx="50" cy="52" r="5"/>' +
        '</svg></div></div>';
    },
    paint: paintCard
  });

  /* 统一手势登记：竖拖面；拖拽期以「开 + 合成亮度」重画卡面做本地演示 */
  HC.gesture.register({
    face: 'lshade', drag: 'col', paint: paintCard,
    local: function (node, p) { paintCard(node, 'on', { brightness: Math.round(p * 2.55) }); }
  });
})();
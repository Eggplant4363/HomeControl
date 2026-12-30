/* 灯插件「光柱」（备选卡面 1/5）：1×1 竖向亮度柱——细轨淡槽 + 内嵌暖色渐变柱，柱高=亮度，
 * 柱身可拖（手势走 hc-gesture 总线：竖拖调亮度，本地先画、限流提交、松手补发、拖后短窗防回弹）；
 * 整卡可点切换；非 1×1 与灯组弃权，回落宿主模板。
 * 设计语言（SF Symbols 式）：单线圆头描边、单一暖色重音、光以渐变呈现。
 * 约束：Chrome 51/60 —— 不用 flex gap、不用内联元素边框/背景盒，装饰走 SVG；增量更新走 paint 钩子。 */
(function () {
  var HC = window.HC;
  if (!HC) return;
  var api = HC.api;
  var pctOf = HC.gesture.pctOf;
  var entOf = HC.gesture.entOf;

  function q(node, role) { return node.querySelector('[data-role="' + role + '"]'); }
  /* 触点 y → 柱上百分比由总线按轨道矩形算；拖拽期本地只改柱几何 */
  var TOP = 16, H = 68;
  function fillGeom(rect, p) {
    var h = H * p / 100;
    rect.setAttribute('y', (TOP + H - h).toFixed(1));
    rect.setAttribute('height', h.toFixed(1));
    rect.style.opacity = p > 0 ? '' : '0';
  }

  function paintCard(node, st, attrs) {
    var ent = entOf(node);
    if (HC.gesture.dragging(node)) return;
    var on = st === 'on';
    var na = api.isNa(st);
    if (HC.gesture.held(ent, on)) return;
    var p = na ? 0 : pctOf(attrs, on, ent);
    var fill = q(node, 'lbarfill');
    if (fill) fillGeom(fill, p);
  }

  HC.define({
    id: 'hc.card.light.bar', name: '光柱', version: '1.0.0', kind: 'bundled',
    meta: { caps: [], sizes: [[1, 1]] },
    match: function (tile) { return tile.type === 'light'; },
    html: function (tile, st, attrs, size) {
      if (size && !(size.span === 1 && size.rows === 1)) return '';
      if (attrs && (attrs.entity_members || []).length) return '';
      var on = st === 'on';
      var p = pctOf(attrs, on, tile.entity);
      return '<div class="lbar" data-act="toggle">' +
        '<div class="lfx-core"><svg class="lfx-svg" viewBox="0 0 100 100">' +
        '<defs><linearGradient id="gbar" x1="0" y1="1" x2="0" y2="0">' +
        '<stop offset="0" style="stop-color:rgb(var(--lv-warm))" stop-opacity="0.95"/>' +
        '<stop offset="1" style="stop-color:rgb(var(--lv-warm))" stop-opacity="0.25"/>' +
        '</linearGradient></defs>' +
        '<rect class="lbar-track" x="42" y="14" width="16" height="72" rx="8"/>' +
        '<rect class="lbar-fill" data-role="lbarfill" fill="url(#gbar)" x="45" width="10" rx="5" y="84" height="0"' +
        (p > 0 ? '' : ' style="opacity:0"') + '/>' +
        '</svg></div></div>';
    },
    paint: paintCard
  });

  /* 统一手势登记：竖拖面，轨道矩形做映射基准 */
  HC.gesture.register({
    face: 'lbar', drag: 'col', trackSel: '.lbar-track', paint: paintCard,
    local: function (node, p) {
      var f = q(node, 'lbarfill');
      if (f) fillGeom(f, p);
    }
  });
})();
/* 灯插件「默认」（随包默认卡面 · 兜底脸）：只表达开/关两个状态，无亮度环无百分比；
 * 开=暖色填充灯泡，关=暗灰填充灯泡（fill-opacity .35 压暗，族内关态灰同基线）；
 * 整卡可点切换走宿主 data-act=toggle，不登记手势总线（无拖拽调亮度语义）；
 * 族内几何基线：viewBox 100、光学中心 (50,50)（path 中心 46.5 → translate(0 3.5)）、
 * 根节点 .lfb flex:1 伸张满卡面、svg 84%；1×1 与 2×2 都接（放大卡也落默认脸）。
 * autoPick 同 pref 先注册者赢：本脸在 index.html 里排在光晕环之前 → 灯卡默认脸。
 * 约束：Chrome 51/60 —— ES5；灰层 var(--text-4) 裸值；增量更新走 paint 钩子。 */
(function () {
  var HC = window.HC;
  if (!HC) return;
  var api = HC.api;
  var BULB = 'M38 63 C29.5 57 26.5 46.5 30.5 38 C34.5 29.5 43 25 50 25 C57 25 65.5 29.5 69.5 38 C73.5 46.5 70.5 57 62 63 L62 68 L38 68 Z';

  function q(node, role) { return node.querySelector('[data-role="' + role + '"]'); }

  function paintCard(node, st) {
    var lit = st === 'on' && !api.isNa(st);
    var w = q(node, 'w');
    if (w) {
      var v = lit ? '1' : '0';
      if (w.getAttribute('opacity') !== v) w.setAttribute('opacity', v);
    }
  }

  HC.define({
    id: 'hc.card.light.default', name: '默认', version: '1.0.0', kind: 'bundled',
    meta: { caps: [], sizes: [[1, 1], [2, 2]] },
    match: function (tile) { return tile.type === 'light'; },
    html: function (tile, st, attrs, size) {
      if (attrs && (attrs.entity_members || []).length) return '';
      if (size && !((size.span === 1 && size.rows === 1) || (size.span === 2 && size.rows === 2))) return '';
      var lit = st === 'on' && !api.isNa(st);
      return '<div class="lfb" data-act="toggle">' +
        '<div class="lfx-core"><svg class="lfx-svg" viewBox="0 0 100 100">' +
        '<g transform="translate(0 3.5)">' +
        '<path d="' + BULB + '" style="fill:var(--text-4)" fill-opacity="0.35"/>' +
        '<g data-role="w" opacity="' + (lit ? 1 : 0) + '"><path d="' + BULB + '" style="fill:rgb(var(--lv-warm))"/></g>' +
        '</g>' +
        '</svg></div></div>';
    },
    paint: paintCard
  });
})();

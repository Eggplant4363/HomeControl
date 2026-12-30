/* 灯插件「默认」（随包默认卡面 · 兜底脸）：只表达开/关两个状态，无亮度环无百分比；
 * 版式镜像半高卡 .t-mini（用户验收过的客厅灯设计）：中性圆底 chip + 居中灯泡字形；
 * 字形 = MDI lightbulb（HA 灯域默认图标 mdi:lightbulb 同款 path），开=暖色填充，关=灰；
 * 嵌套 <svg> 元素缩字形（不用 transform，避 Chrome 51 组变换不显坑）；
 * 整卡可点切换走宿主 data-act=toggle，不登记手势总线（无拖拽调亮度语义）；
 * 无环几何 → svg 直接走 MDI 原生 viewBox 24（居中自带，不需 translate 补偿）；
 * 根节点 .lfb flex:1 伸张满卡面；MDI 字形几乎填满 viewBox，svg 走 .ldf 单独
 * 60% 档（84% 族内骨架对满框字形太满），视觉体积对齐族内灯泡约五成卡面；
 * 1×1 与 2×2 都接。
 * autoPick 同 pref 先注册者赢：本脸在 index.html 里排在光晕环之前 → 灯卡默认脸。
 * 约束：Chrome 51/60 —— ES5；灰层 var(--text-4) 裸值；增量更新走 paint 钩子。 */
(function () {
  var HC = window.HC;
  if (!HC) return;
  var api = HC.api;
  /* @mdi/js mdiLightbulb（Apache-2.0），HA 前端灯域默认图标同源 */
  var BULB = 'M12,2A7,7 0 0,0 5,9C5,11.38 6.19,13.47 8,14.74V17A1,1 0 0,0 9,18H15A1,1 0 0,0 16,17V14.74C17.81,13.47 19,11.38 19,9A7,7 0 0,0 12,2M9,21A1,1 0 0,0 10,22H14A1,1 0 0,0 15,21V20H9V21Z';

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
      return '<div class="lfb ldf" data-act="toggle">' +
        '<div class="lfx-core"><svg class="lfx-svg" viewBox="0 0 24 24">' +
        '<circle cx="12" cy="12" r="10" style="fill:rgba(var(--surf),.07)"/>' +
        '<svg x="5.5" y="5.5" width="13" height="13" viewBox="0 0 24 24" aria-hidden="true">' +
        '<path d="' + BULB + '" style="fill:var(--text-4)"/>' +
        '<g data-role="w" opacity="' + (lit ? 1 : 0) + '"><path d="' + BULB + '" style="fill:rgb(var(--lv-warm))"/></g>' +
        '</svg>' +
        '</svg></div></div>';
    },
    paint: paintCard
  });
})();

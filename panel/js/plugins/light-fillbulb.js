/* 灯插件「灌光灯泡」（第三候选 · 与光晕环/环钮族内分工）：单主体灯泡字形 d48，
 * 亮度 = 灯泡自底向上被暖光灌入的液位（clipPath 矩形高度随 p），关态=灰描边空泡（stroke-opacity .35 压暗，
 * 全不透明灰描边在深卡底上像关灯后外圈还在发亮——族内关态灰一律压暗）；
 * 族内几何基线：viewBox 100、光学中心 (50,50)（path 自身中心 46.5 → translate 3.5）、
 * 根节点 flex:1 伸张满卡面（同 .lv1/.lrkn）、svg 84%；无环无钮无百分比，信息只表一件事。
 * 约束：Chrome 51/60 —— clipPath/ES5 兼容；灰层 var(--text-4) 裸值；增量更新走 paint 钩子。 */
(function () {
  var HC = window.HC;
  if (!HC) return;
  var api = HC.api;
  var pctOf = HC.gesture.pctOf;
  var entOf = HC.gesture.entOf;
  var BULB = 'M38 63 C29.5 57 26.5 46.5 30.5 38 C34.5 29.5 43 25 50 25 C57 25 65.5 29.5 69.5 38 C73.5 46.5 70.5 57 62 63 L62 68 L38 68 Z';
  var H = 43; /* 灯泡 y 25..68 的液位满高 */

  function q(node, role) { return node.querySelector('[data-role="' + role + '"]'); }
  function fillY(p) { return (68 - H * p / 100).toFixed(1); }
  function fillH(p) { return (H * p / 100).toFixed(1); }

  function paintCard(node, st, attrs) {
    var ent = entOf(node);
    var on = st === 'on';
    var na = api.isNa(st);
    var p = na ? 0 : pctOf(attrs, on, ent);
    var lit = on && !na;
    var rc = q(node, 'fclip');
    if (rc) {
      var fy = fillY(p), fh = fillH(p);
      if (rc.getAttribute('y') !== fy) rc.setAttribute('y', fy);
      if (rc.getAttribute('height') !== fh) rc.setAttribute('height', fh);
    }
    var w = q(node, 'w');
    if (w) {
      var v = lit ? '1' : '0';
      if (w.getAttribute('opacity') !== v) w.setAttribute('opacity', v);
    }
  }

  HC.define({
    id: 'hc.card.light.fillbulb', name: '灌光灯泡', version: '1.0.0', kind: 'bundled',
    meta: { caps: [], sizes: [[1, 1]] },
    match: function (tile) { return tile.type === 'light'; },
    html: function (tile, st, attrs, size) {
      if (size && !(size.span === 1 && size.rows === 1)) return '';
      if (attrs && (attrs.entity_members || []).length) return '';
      var on = st === 'on';
      var p = pctOf(attrs, on, tile.entity);
      var lit = on && !api.isNa(st);
      var cid = 'fbclip-' + String(tile.entity).replace(/[^A-Za-z0-9_-]/g, '_');
      return '<div class="lfb lfbulb" data-act="toggle">' +
        '<div class="lfx-core"><svg class="lfx-svg" viewBox="0 0 100 100">' +
        '<clipPath id="' + cid + '"><rect data-role="fclip" x="20" y="' + fillY(p) + '" width="60" height="' + fillH(p) + '"/></clipPath>' +
        '<g transform="translate(0 3.5)">' +
        '<path d="' + BULB + '" fill="none" style="stroke:var(--text-4)" stroke-width="3.5" stroke-linejoin="round" stroke-opacity="0.35"/>' +
        '<g data-role="w" opacity="' + (lit ? 1 : 0) + '">' +
        '<path d="' + BULB + '" clip-path="url(#' + cid + ')" style="fill:rgb(var(--lv-warm))"/>' +
        '<path d="' + BULB + '" fill="none" style="stroke:rgb(var(--lv-warm))" stroke-width="3.5" stroke-linejoin="round"/>' +
        '</g>' +
        '</g>' +
        '</svg></div></div>';
    },
    paint: paintCard
  });

  /* 统一手势登记：竖拖面（液位=亮度，无环可转） */
  HC.gesture.register({
    /* 身份类 lfbulb 独立于共享骨架类 .lfb：默认脸/默认半高脸（无手势语义）不再被误认成灌光灯泡 */
    face: 'lfbulb', drag: 'col', paint: paintCard,
    local: function (node, p) { paintCard(node, 'on', { brightness: Math.round(p * 2.55) }); }
  });
})();
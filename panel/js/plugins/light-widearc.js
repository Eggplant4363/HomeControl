/* 灯插件「横弧表」（候选 · 2×1）：上半圆表弧轨道 + 暖色进度弧 = 亮度，弧下小字读数；
 * 图形居下半避让左上角名字带（nlc）。约束：Chrome 51/60 —— ES5；增量更新走 paint 钩子。 */
(function () {
  var HC = window.HC;
  if (!HC) return;
  var api = HC.api;
  var pctOf = HC.gesture.pctOf;
  var entOf = HC.gesture.entOf;
  var C = Math.PI * 58; /* 上半圆弧长（r58，大弧铺满宽卡） */

  function q(node, role) { return node.querySelector('[data-role="' + role + '"]'); }

  function paintCard(node, st, attrs) {
    var ent = entOf(node);
    var on = st === 'on';
    var na = api.isNa(st);
    var p = na ? 0 : pctOf(attrs, on, ent);
    var lit = on && !na;
    var pr = q(node, 'prog');
    if (pr) {
      var dash = (C * p / 100).toFixed(1);
      if (pr.getAttribute('stroke-dasharray') !== dash) pr.setAttribute('stroke-dasharray', dash + ' ' + (C - dash).toFixed(1));
      pr.style.opacity = lit ? '' : '0';
    }
    var t = q(node, 'pct');
    if (t) {
      var v = (lit && p > 0) ? p + '%' : '';
      if (t.textContent !== v) t.textContent = v;
    }
  }

  HC.define({
    id: 'hc.card.light.widearc', name: '横弧表', version: '1.0.0', kind: 'bundled',
    meta: { caps: [], sizes: [[2, 1]] },
    match: function (tile) { return tile.type === 'light'; },
    html: function (tile, st, attrs, size) {
      if (size && !(size.span === 2 && size.rows === 1)) return '';
      if (attrs && (attrs.entity_members || []).length) return '';
      var on = st === 'on';
      var p = pctOf(attrs, on, tile.entity);
      var lit = on && !api.isNa(st);
      var dash = (C * p / 100).toFixed(1);
      return '<div class="lfb" data-act="toggle">' +
        '<div class="lfx-core"><svg class="lfx-svg" viewBox="0 0 200 100">' +
        '<path d="M42 88 A58 58 0 0 1 158 88" fill="none" style="stroke:var(--text-4)" stroke-width="6" stroke-opacity="0.35" stroke-linecap="round"/>' +
        '<path data-role="prog" d="M42 88 A58 58 0 0 1 158 88" fill="none" style="stroke:rgb(var(--lv-warm))" stroke-width="6" stroke-linecap="round" stroke-dasharray="' + dash + ' ' + (C - dash).toFixed(1) + '" opacity="' + (lit ? 1 : 0) + '"/>' +
        '<text data-role="pct" x="100" y="80" text-anchor="middle" style="fill:var(--text-2);font-size:19px;font-weight:500">' + ((lit && p > 0) ? p + '%' : '') + '</text>' +
        '</svg></div></div>';
    },
    paint: paintCard
  });
})();
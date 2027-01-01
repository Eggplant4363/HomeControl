/* 灯插件「双涟漪」（候选 · 2×2 宽横卡）：灰底同心涟漪环 + 暖色覆盖层（开/关与亮度
 * 深浅都走覆盖层 opacity，族内 w 组惯例，不改 fill/stroke 属性）；
 * 图形居下半避让左上名字带。约束：Chrome 51/60 —— ES5；增量更新走 paint。 */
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
    var m = q(node, 'mid');
    if (m) {
      var v = lit ? (0.35 + 0.65 * p / 100).toFixed(2) : '0';
      if (m.getAttribute('opacity') !== v) m.setAttribute('opacity', v);
    }
    var o = q(node, 'out');
    if (o) {
      var ov = lit ? (0.25 + 0.45 * p / 100).toFixed(2) : '0';
      if (o.getAttribute('opacity') !== ov) o.setAttribute('opacity', ov);
    }
    var d = q(node, 'dot');
    if (d) {
      var dv = lit ? (0.5 + 0.5 * p / 100).toFixed(2) : '0';
      if (d.getAttribute('opacity') !== dv) d.setAttribute('opacity', dv);
    }
  }

  /* 灰底环（常驻，关态可见）：同几何画两份——灰一份、暖色覆盖一份 */
  function grayRing(role, rx, ry, op, fill) {
    return '<ellipse data-role="' + role + '" cx="100" cy="56" rx="' + rx + '" ry="' + ry + '" fill="' + fill + '" style="stroke:var(--text-4)" stroke-width="3" stroke-opacity="' + op + '"/>';
  }
  function warmRing(role, rx, ry, op) {
    return '<ellipse data-role="' + role + '" cx="100" cy="56" rx="' + rx + '" ry="' + ry + '" fill="none" style="stroke:rgb(var(--lv-warm))" stroke-width="3" opacity="' + op + '"/>';
  }

  HC.define({
    id: 'hc.card.light.wideripple', name: '双涟漪', version: '1.0.0', kind: 'bundled',
    meta: { caps: [], sizes: [[2, 2]] },
    match: function (tile) { return tile.type === 'light'; },
    html: function (tile, st, attrs, size) {
      if (size && !(size.span === 2 && size.rows === 2)) return '';
      if (attrs && (attrs.entity_members || []).length) return '';
      var on = st === 'on';
      var p = pctOf(attrs, on, tile.entity);
      var lit = on && !api.isNa(st);
      return '<div class="lfb" data-act="toggle">' +
        '<div class="lfx-core"><svg class="lfx-svg" viewBox="0 0 200 100">' +
        grayRing('gout', 80, 30, '0.35', 'none') + grayRing('gmid', 52, 19, '0.35', 'none') +
        '<circle cx="100" cy="56" r="7" fill="var(--text-4)" opacity="0.35"/>' +
        warmRing('out', 80, 30, lit ? (0.25 + 0.45 * p / 100).toFixed(2) : 0) +
        warmRing('mid', 52, 19, lit ? (0.35 + 0.65 * p / 100).toFixed(2) : 0) +
        '<circle data-role="dot" cx="100" cy="56" r="7" style="fill:rgb(var(--lv-warm))" opacity="' + (lit ? (0.5 + 0.5 * p / 100).toFixed(2) : 0) + '"/>' +
        '</svg></div></div>';
    },
    paint: paintCard
  });
})();

/* 灯插件「光芒环」（候选）：扁平灯泡（d48 基线、translate(0 3.5) 光学居中——scale 嵌套 transform 在 Chrome 51 上整组不显，弃用）+ 八向短光芒，光芒透明度随亮度呼吸；
 * 关态=灰泡（.35 压暗）无光芒；族内基线：viewBox 100、光学中心、根 .lfb flex:1、svg 84%；
 * 约束：Chrome 51/60 —— 灰层 var(--text-4) 裸值 + stroke-opacity .35；增量更新走 paint。 */
(function () {
  var HC = window.HC;
  if (!HC) return;
  var api = HC.api;
  var pctOf = HC.gesture.pctOf;
  var entOf = HC.gesture.entOf;
  var BULB = 'M38 63 C29.5 57 26.5 46.5 30.5 38 C34.5 29.5 43 25 50 25 C57 25 65.5 29.5 69.5 38 C73.5 46.5 70.5 57 62 63 L62 68 L38 68 Z';
  /* 八向光芒 r32→41：0/45/…/315°，预拼坐标串（ES5 无模板） */
  var RAYS = '<line x1="82" y1="50" x2="91" y2="50"/><line x1="72.6" y1="72.6" x2="79" y2="79"/>' +
    '<line x1="50" y1="82" x2="50" y2="91"/><line x1="27.4" y1="72.6" x2="21" y2="79"/>' +
    '<line x1="18" y1="50" x2="9" y2="50"/><line x1="27.4" y1="27.4" x2="21" y2="21"/>' +
    '<line x1="50" y1="18" x2="50" y2="9"/><line x1="72.6" y1="27.4" x2="79" y2="21"/>';

  function q(node, role) { return node.querySelector('[data-role="' + role + '"]'); }

  function paintCard(node, st, attrs) {
    var ent = entOf(node);
    var on = st === 'on';
    var na = api.isNa(st);
    var p = na ? 0 : pctOf(attrs, on, ent);
    var lit = on && !na;
    var w = q(node, 'w');
    if (w) {
      var v = lit ? '1' : '0';
      if (w.getAttribute('opacity') !== v) w.setAttribute('opacity', v);
    }
    var r = q(node, 'rays');
    if (r) {
      var rv = (lit ? (0.25 + 0.75 * p / 100).toFixed(2) : '0');
      if (r.getAttribute('opacity') !== rv) r.setAttribute('opacity', rv);
    }
  }

  HC.define({
    id: 'hc.card.light.rays8', name: '光芒环', version: '1.0.0', kind: 'bundled',
    meta: { caps: [], sizes: [[1, 1]] },
    match: function (tile) { return tile.type === 'light'; },
    html: function (tile, st, attrs, size) {
      if (size && !(size.span === 1 && size.rows === 1)) return '';
      if (attrs && (attrs.entity_members || []).length) return '';
      var on = st === 'on';
      var p = pctOf(attrs, on, tile.entity);
      var lit = on && !api.isNa(st);
      return '<div class="lfb nlc" data-act="toggle">' +
        '<div class="lfx-core"><svg class="lfx-svg" viewBox="0 0 100 100">' +
        '<g data-role="g" opacity="' + (lit ? 0 : 1) + '" transform="translate(0 3.5)">' +
        '<path d="' + BULB + '" fill="rgb(var(--text-4))" fill-opacity="0.35"/>' +
        '</g>' +
        '<g data-role="w" opacity="' + (lit ? 1 : 0) + '" transform="translate(0 3.5)">' +
        '<path d="' + BULB + '" style="fill:rgb(var(--lv-warm))"/>' +
        '</g>' +
        '<g data-role="rays" opacity="' + (lit ? (0.25 + 0.75 * p / 100).toFixed(2) : 0) + '" style="stroke:rgb(var(--lv-warm))" stroke-width="3.5" stroke-linecap="round">' + RAYS + '</g>' +
        '</svg></div></div>';
    },
    paint: paintCard
  });

  HC.gesture.register({
    face: 'lrx8', drag: 'col', paint: paintCard,
    local: function (node, p) { paintCard(node, 'on', { brightness: Math.round(p * 2.55) }); }
  });
})();

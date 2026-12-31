/* 灯插件「环钮」（HA Light card 语言 · 深色面板 adaptation）：灰轨圆弧 + 亮度弧 + 环末拖拽圆钮 + 扁平灯泡字形；
 * 信息分层各表一物：弧长=亮度、钮=可拖暗示、灯泡=开关状态色、名字由宿主渲染在卡下；无光晕无脸内百分比。
 * 开=暖填充灯泡+亮度弧+钮，关=灰轨灰泡无钮；整卡可点切换；拖拽走 hc-gesture 总线（环形面 r45）。
 * 族内几何基线=光晕环：viewBox 100、环心 (50,50)、环半径 45、笔画 5、svg 84%（.lfx-svg 同 .lv1-svg）。
 * 约束：Chrome 51/60 —— 灰层 var(--text-4) 裸值；增量更新走 paint 钩子（弧 dasharray + 钮坐标）。 */
(function () {
  var HC = window.HC;
  if (!HC) return;
  var api = HC.api;
  var pctOf = HC.gesture.pctOf;
  var entOf = HC.gesture.entOf;
  var R = 45;   /* 与光晕环同半径（light.js r45），族内圆环基线 */
  var C = 2 * Math.PI * R; /* 282.74 */
  var BULB = 'M38 63 C29.5 57 26.5 46.5 30.5 38 C34.5 29.5 43 25 50 25 C57 25 65.5 29.5 69.5 38 C73.5 46.5 70.5 57 62 63 L62 68 L38 68 Z';

  function q(node, role) { return node.querySelector('[data-role="' + role + '"]'); }
  function knobPos(p) {
    var a = (-90 + 360 * p / 100) * Math.PI / 180;
    return [(50 + R * Math.cos(a)).toFixed(1), (50 + R * Math.sin(a)).toFixed(1)];
  }

  function paintCard(node, st, attrs) {
    var ent = entOf(node);
    var on = st === 'on';
    var na = api.isNa(st);
    var p = na ? 0 : pctOf(attrs, on, ent);
    var lit = on && !na;
    var arc = q(node, 'rkarc');
    if (arc) {
      var dv = (C * p / 100).toFixed(1) + ' ' + C.toFixed(2);
      if (arc.getAttribute('stroke-dasharray') !== dv) arc.setAttribute('stroke-dasharray', dv);
    }
    var knob = q(node, 'rknob');
    if (knob) {
      var xy = knobPos(p);
      var op = lit ? '1' : '0';
      if (knob.getAttribute('opacity') !== op) knob.setAttribute('opacity', op);
      if (knob.getAttribute('cx') !== xy[0]) knob.setAttribute('cx', xy[0]);
      if (knob.getAttribute('cy') !== xy[1]) knob.setAttribute('cy', xy[1]);
    }
    var w = q(node, 'w');
    if (w) {
      var v = (lit ? 1 : 0).toFixed(2);
      if (w.getAttribute('opacity') !== v) w.setAttribute('opacity', v);
    }
    var g = q(node, 'g');
    if (g) {
      var gv = lit ? '0' : '1';
      if (g.getAttribute('opacity') !== gv) g.setAttribute('opacity', gv);
    }
  }

  HC.define({
    id: 'hc.card.light.ringknob', name: '环钮', version: '1.0.0', kind: 'bundled',
    meta: { caps: [], sizes: [[1, 1]] },
    match: function (tile) { return tile.type === 'light'; },
    html: function (tile, st, attrs, size) {
      if (size && !(size.span === 1 && size.rows === 1)) return '';
      if (attrs && (attrs.entity_members || []).length) return '';
      var on = st === 'on';
      var p = pctOf(attrs, on, tile.entity);
      var lit = on && !api.isNa(st);
      var xy = knobPos(p);
      return '<div class="lrkn nlc" data-act="toggle">' +
        '<div class="lfx-core"><svg class="lfx-svg" viewBox="0 0 100 100">' +
        '<circle cx="50" cy="50" r="' + R + '" fill="none" style="stroke:var(--text-4)" stroke-width="5" stroke-opacity="0.35"/>' +
        '<circle data-role="rkarc" cx="50" cy="50" r="' + R + '" fill="none" style="stroke:rgb(var(--lv-warm))" stroke-width="5" stroke-linecap="round" transform="rotate(-90 50 50)" stroke-dasharray="' + (C * p / 100).toFixed(1) + ' ' + C.toFixed(2) + '"/>' +
        '<g data-role="g" opacity="' + (lit ? 0 : 1) + '" transform="translate(50 50) scale(0.8) translate(-50 -46.5)">' +
        '<path d="' + BULB + '" fill="rgb(var(--text-4))" fill-opacity="0.35"/>' +
        '</g>' +
        '<g data-role="w" opacity="' + (lit ? 1 : 0) + '" transform="translate(50 50) scale(0.8) translate(-50 -46.5)">' +
        '<path d="' + BULB + '" style="fill:rgb(var(--lv-warm))"/>' +
        '</g>' +
        '<circle data-role="rknob" cx="' + xy[0] + '" cy="' + xy[1] + '" r="6" opacity="' + (lit ? 1 : 0) + '" style="fill:var(--bg-deep);stroke:rgb(var(--lv-warm))" stroke-width="3"/>' +
        '</svg></div></div>';
    },
    paint: paintCard
  });

  /* 统一手势登记：环形面（外圈 r45）= 转圈拖拽 */
  HC.gesture.register({
    face: 'lrkn', drag: 'ring', ringR: R, paint: paintCard,
    local: function (node, p) { paintCard(node, 'on', { brightness: Math.round(p * 2.55) }); }
  });
})();

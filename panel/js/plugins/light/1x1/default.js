/* 灯插件「默认」（方卡 · 真实比例 1×1）：照开关卡样子——名称锚左上角、
   圆钮居中（整卡可点切换）；圆钮下挂小百分比（val 槽，updateTile 补画）。
   1×1 档 autoPick 用 meta.pref 1 压过光晕环；光晕环/双涟漪仍作手选候选。 */
(function () {
  if (!window.HC) return;
  HC.define({
    id: 'hc.card.light.default', name: '默认', version: '1.0.0', kind: 'bundled',
    meta: { caps: [], sizes: [[1, 2]], pref: 1, shell: 'host' },
    match: function (tile) { return tile.type === 'light'; },
    html: function (tile, st, attrs, size) {
      /* 只管方卡（新编码 1×2）：半高归 defaulthalf、双高/宽卡归光晕环/双涟漪 */
      if (!size || size.span !== 1 || size.rows !== 2) return '';
      return '<div class="t-line" data-role="cardname">' + esc(displayName(tile)) + '</div>' +
        '<div class="t-core t-core-col">' +
          '<div class="t-round" data-role="ico" data-icon="' + esc(iconFor(tile)) + '">' + svg(iconFor(tile)) + '</div>' +
          '<div class="t-pct"><div data-role="val"></div></div>' +
        '</div>';
    }
  });
})();
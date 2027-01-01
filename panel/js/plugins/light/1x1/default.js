/* 灯插件「默认」（方卡 · 真实比例 1×1）：开关卡式样——左两行文字（名称 +
   「开 · 71%」状态），右灯泡胶囊 + 电源圆钮（无环）。1×1 档 autoPick 用
   meta.pref 1 压过光晕环；光晕环/双涟漪仍作手选风格候选。 */
(function () {
  if (!window.HC) return;
  HC.define({
    id: 'hc.card.light.default', name: '默认', version: '1.0.0', kind: 'bundled',
    meta: { caps: [], sizes: [[1, 2]], pref: 1, shell: 'host' },
    match: function (tile) { return tile.type === 'light'; },
    html: function (tile, st, attrs, size) {
      /* 只管方卡（新编码 1×2）：半高归 defaulthalf、双高/宽卡归光晕环/双涟漪 */
      if (!size || size.span !== 1 || size.rows !== 2) return '';
      return '<div class="t-sq">' +
        '<div class="t-strip-info">' +
          '<span class="t-strip-name" data-role="cardname">' + esc(displayName(tile)) + '</span>' +
          '<span class="t-strip-state' + (isNa(st) ? ' muted' : '') + '" data-role="hstate">' + HC.api.stripState(tile, st, attrs) + '</span>' +
        '</div>' +
        '<span class="t-strip-ico" data-role="ico" data-icon="' + esc(iconFor(tile)) + '">' + svg(iconFor(tile)) + '</span>' +
        (S.editing || !powerable(tile) ? '' :
          '<button class="t-power" data-act="toggle" title="开关">' + svg('power') + '</button>') +
        '</div>';
    }
  });
})();
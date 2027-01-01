/* 灯插件「默认」（宽横卡 · 真实比例 2×1）：左图标胶囊 + 名称/百分比两行，
   右一个大圆角拨杆（开=实心染色、关=灰底，整颗可点切换）。用户手绘定案。
   2×2 档 autoPick 用 meta.pref 1 压过双涟漪；灯组弃权回落宿主模板。 */
(function () {
  if (!window.HC) return;
  HC.define({
    id: 'hc.card.light.wide', name: '默认', version: '1.0.0', kind: 'bundled',
    meta: { caps: [], sizes: [[2, 2]], pref: 1, shell: 'host' },
    match: function (tile) { return tile.type === 'light'; },
    html: function (tile, st, attrs, size) {
      /* 只管宽横卡（新编码 2×2）：半高归 defaulthalf、方卡归 1×1 默认 */
      if (!size || size.span !== 2 || size.rows !== 2) return '';
      if (attrs && (attrs.entity_members || []).length) return '';
      return '<div class="t-wide">' +
        '<span class="t-strip-ico" data-role="ico" data-icon="' + esc(iconFor(tile)) + '">' + svg(iconFor(tile)) + '</span>' +
        '<div class="t-wide-info">' +
          '<span class="t-strip-name" data-role="cardname">' + esc(displayName(tile)) + '</span>' +
          '<div class="t-wide-pct"><div data-role="val"></div></div>' +
        '</div>' +
        '<button class="t-sw" data-act="toggle" title="开关"></button>' +
        '</div>';
    }
  });
})();
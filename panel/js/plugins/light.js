/* 灯卡插件：数值（亮度 %）+ 亮度条骨架（条的显隐由 updateTile 按属性决定） */
(function () {
  var HC = window.HC;
  if (!HC) return;
  HC.define({
    id: 'hc.card.light', name: '灯卡', version: '1.1.0', kind: 'bundled',
    match: function (tile) { return tile.type === 'light'; },
    mid: function () {
      return '<div class="t-val" data-role="val"></div>' + HC.api.barHtml();
    },
    val: function (tile, st, attrs) {
      var api = HC.api;
      if (api.isNa(st)) return '离线';
      /* 开/关不写文字：电源钮就是状态；只有亮度这种真数值才显示 */
      if (!api.hasBri(attrs)) return '';
      return (st === 'on' ? api.lightPct(attrs) : 0) + '<span class="u">%</span>';
    }
  });
})();
/* 灯卡插件：数值 + 亮度条骨架（条的显隐由 updateTile 按属性决定） */
(function () {
  var HC = window.HC;
  if (!HC) return;
  HC.define({
    id: 'hc.card.light', name: '灯卡', version: '1.0.0', kind: 'bundled',
    match: function (tile) { return tile.type === 'light'; },
    mid: function () {
      return '<div class="t-val" data-role="val"></div>' + HC.api.barHtml();
    }
  });
})();
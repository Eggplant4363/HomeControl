/* 窗帘卡插件：数值（开合 %）+ 开合按钮 */
(function () {
  var HC = window.HC;
  if (!HC) return;
  HC.define({
    id: 'hc.card.cover', name: '窗帘卡', version: '1.1.0', kind: 'bundled',
    match: function (tile) { return tile.type === 'cover'; },
    mid: function () {
      var svg = HC.api.svg;
      return '<div class="t-val" data-role="val"></div>' +
        '<div class="t-ctl"><button class="t-step" data-act="cover-open">' + svg('up') + '</button>' +
        '<span class="t-set" data-role="set"></span>' +
        '<button class="t-step" data-act="cover-close">' + svg('down') + '</button></div>';
    },
    val: function (tile, st, attrs) {
      var api = HC.api;
      if (st === 'unavailable') return '—';
      if (!api.hasPos(attrs)) return '';
      return Math.round(api.num(attrs.current_position, st === 'closed' ? 0 : 100)) + '<span class="u">%</span>';
    }
  });
})();
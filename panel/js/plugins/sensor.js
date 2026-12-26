/* 传感器卡插件：左数值 + 右迷你曲线（显隐由 updateTile 按 device_class 切） */
(function () {
  var HC = window.HC;
  if (!HC) return;
  HC.define({
    id: 'hc.card.sensor', name: '传感器卡', version: '1.1.0', kind: 'bundled',
    match: function (tile) {
      return tile.type === 'sensor' && !HC.api.isBinary(tile);
    },
    mid: function (tile) {
      var esc = HC.api.esc;
      return '<div class="t-midrow">' +
        '<div class="t-val" data-role="val"></div>' +
        '<div class="t-spark none" data-spark="' + esc(tile.entity) + '"></div>' +
        '</div>';
    },
    val: function (tile, st, attrs) {
      var api = HC.api;
      if (api.isNa(st)) return '—';
      if (st === 'unavailable') return '—';
      return String(st) + (attrs.unit_of_measurement
        ? '<span class="u">' + api.esc(attrs.unit_of_measurement) + '</span>' : '');
    }
  });
})();
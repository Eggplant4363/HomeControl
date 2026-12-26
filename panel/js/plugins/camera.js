/* 摄像头卡插件：缩略图容器（画面由 camBigLoop/快照逻辑填充） */
(function () {
  var HC = window.HC;
  if (!HC) return;
  HC.define({
    id: 'hc.card.camera', name: '摄像头卡', version: '1.1.0', kind: 'bundled',
    match: function (tile) { return tile.type === 'camera'; },
    mid: function (tile) {
      return '<div class="cam-thumb" data-cam="' + HC.api.esc(tile.entity) + '"></div>';
    },
    val: function (tile, st) {
      var api = HC.api;
      if (api.isNa(st)) return '离线';
      return api.CAM[st] || '待机';
    }
  });
})();
/* 传感器插件「默认」+「默认半高」：随包默认卡面（灯的同构形态）。
   尺寸规格 [[2,1],[1,1],[2,2],[1,2]]：首位 2×1 = 默认宽×窄横条；
   1×1 大字读数/宽卡/半高条（副行走读数）模板走 face-core 共享。 */
(function () {
  if (!window.HC || !window.HC.face) return;
  window.HC.face.defineDefault('sensor', [[2, 2], [1, 2], [2, 4], [1, 4]]);
})();

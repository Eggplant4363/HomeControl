/* 窗帘插件「默认」+「默认半高」：随包默认卡面（灯的同构形态）。
   尺寸规格 [[2,1],[1,1],[2,2],[1,2]]：首位 2×1 = 默认宽×窄横条；
   1×1 圆钮/宽卡（读数位走开合百分比）/半高条模板走 face-core 共享。 */
(function () {
  if (!window.HC || !window.HC.face) return;
  window.HC.face.defineDefault('cover', [[2, 2], [1, 2], [2, 4], [1, 4]]);
})();

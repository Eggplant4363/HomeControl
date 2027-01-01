/* 摄像头插件「默认」+「默认半高」：随包默认卡面（灯的同构形态）。
   尺寸规格 [[2,2],[2,1],[1,1],[1,2]]：首位 2×2 = 默认大卡（画面要面）；
   1×1 圆钮/宽卡/半高条模板走 face-core 共享。 */
(function () {
  if (!window.HC || !window.HC.face) return;
  window.HC.face.defineDefault('camera', [[2, 4], [2, 2], [1, 2], [1, 4]]);
})();

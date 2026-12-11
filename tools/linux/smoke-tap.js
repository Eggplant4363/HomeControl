'use strict';
// smoke.sh 专用：经 CDP 点一张「可开关」的卡片（light./switch. 且非离线），
// 替代 smoke.ps1 的固定像素坐标（换分辨率/换方向就点错——REFACTOR §4.E 的待办）。
// 原理：#grid 上的 click 委托（app.js）收到冒泡的 click 就走 toggle → logcat 出现 ACT toggle。
// 用法：node tools/linux/smoke-tap.js [serial]
const path = require('path');
const cdp = require(path.join(__dirname, '..', 'lib', 'cdp.js'));

(async () => {
  const serial = process.argv[2] || process.env.HC_DEVICE || '';
  const { ws } = await cdp.connectWebView({ serial });
  try {
    /* 熄屏防护：面板闲置熄屏后 wake（document 捕获级）会吞掉第一下点击用来唤醒，
       先唤醒并等 400ms 吞噬窗口过去，再点卡片（见 TOOLING.md「真机测试的熄屏坑」） */
    const dim = await cdp.evaluate(ws, '(function(){var d=document.getElementById("dim");return !!(d&&/show/.test(d.className));})()');
    await cdp.evaluate(ws, '(document.dispatchEvent(new MouseEvent("mousedown",{bubbles:false})),1)');
    if (dim) await cdp.sleep(700);
    const clicked = await cdp.evaluate(ws, `(function(){
      var tiles = document.querySelectorAll('#grid .tile[data-entity]:not(.na)');
      for (var i = 0; i < tiles.length; i++) {
        var e = tiles[i].getAttribute('data-entity') || '';
        if (e.indexOf('light.') === 0 || e.indexOf('switch.') === 0) {
          tiles[i].click();
          return e;
        }
      }
      return null;
    })()`);
    if (clicked) { console.log(clicked); process.exit(0); }
    console.error('当前房间里没有可开关的卡片（light./switch.）');
    process.exit(2);
  } finally { cdp.closeAll(ws, null); }
})().catch(e => { console.error(e.message || e); process.exit(1); });
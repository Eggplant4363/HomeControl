/* 示例插件（市场安装回路演示用）：不 match 任何卡面，装了也不改变界面。
   安装：设置 → 插件 → 市场 → 安装；卸载：同页卸载后重载生效。 */
(function () {
  var HC = window.HC;
  if (!HC) return;
  HC.define({
    id: 'hc.card.demo', name: '示例插件', version: '1.0.0', kind: 'plugin',
    match: function () { return false; },
    mid: function () { return ''; }
  });
})();
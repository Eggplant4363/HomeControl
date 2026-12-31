/* hc-builtin：宿主默认脸插件化——半高条 / 1×1 / 宽卡三张默认卡面，
   与第三方插件走同一套选脸（HC.find/autoPick）与渲染（def.html），
   只在 autoPick 里永远垫底（meta.pref: -1），尺寸门走 sizeOk 谓词
   （不声明 meta.sizes，避免污染 defaultCellW 的 declSizes 消费口）。
   渲染走宿主壳（tileHtml 的 builtin 分支，不套插件 .t-surf 外框）；
   增量更新走 updateTile 的 data-role 通用槽位（ico/val/hstate/pbar/sub…），
   因此三张脸不需要 paint 钩子。html 里用到的 iconFor/icoWrap/midHtml/
   tinyRead 等宿主全局在渲染时解析（本文件只在 hc-host.js 之后注册）。 */
'use strict';

HC.define({
  id: 'hc.builtin.half', name: '内置半高条', kind: 'bundled', version: '1.0.0',
  meta: { caps: [], half: true, builtin: true, pref: -1 },
  match: function () { return true; },
  sizeOk: function (s) { return !!(s.half || (s.rows && s.rows < 1)); },
  html: function (tile, st, attrs) {
    /* 半高条 = HA tile 卡横排：图标胶囊（状态色 20% 底）+ 名字/状态两行，
       行高 1 个 unit（≈ HA 的 56px 行高），单行省略号 */
    return '<span class="t-strip-ico" data-role="ico" data-icon="' + esc(iconFor(tile)) + '">' + svg(iconFor(tile)) + '</span>' +
      '<div class="t-strip-info">' +
        '<span class="t-strip-name" data-role="cardname">' + esc(displayName(tile)) + '</span>' +
        '<span class="t-strip-state' + (isNa(st) ? ' muted' : '') + '" data-role="hstate">' + HC.api.stripState(tile, st, attrs) + '</span>' +
      '</div>';
  }
});

HC.define({
  id: 'hc.builtin.tiny', name: '内置 1×1', kind: 'bundled', version: '1.0.0',
  meta: { caps: [], builtin: true, pref: -1 },
  match: function () { return true; },
  sizeOk: function (s) { return (s.span || 1) === 1 && (s.rows || 1) === 1; },
  html: function (tile, st, attrs) {
    /* 1×1 只有两种读法（照用户手绘）：
       控制类 = 一个圆钮放在正中（图标就是可以按的东西），下面一行「状态 · 名称」；
       传感类 = 大字读数 + 单位放在正中，下面一行只有名称。 */
    var tplOv = (editState().templates || {})[tile.entity];
    var readTiny = tplOv ? (tplOv === 'read') :
      (isNumberSensor(tile, attrs) || binarySensor(tile) || tile.type === 'climate' || tile.type === 'weather' ||
       tile.type === 'select' || tile.type === 'number' || tile.type === 'media' || tile.type === 'tracker');
    var line = '<div class="t-line' + (readTiny ? ' t-line-c' : '') + '" data-role="cardname">' + esc(displayName(tile)) + '</div>';
    return readTiny
      ? '<div class="t-core"><div class="t-big' + (isNa(st) ? ' muted' : '') + '" data-role="val">' + tinyRead(tile, st, attrs) + '</div></div>' + line
      : '<div class="t-core"><div class="t-round" data-role="ico" data-icon="' + esc(iconFor(tile)) + '">' + svg(iconFor(tile)) + '</div></div>' + line;
  }
});

HC.define({
  id: 'hc.builtin.wide', name: '内置宽卡', kind: 'bundled', version: '1.0.0',
  meta: { caps: [], builtin: true, pref: -1 },
  match: function () { return true; },
  sizeOk: function (s) {
    return !((s.rows && s.rows < 1) || ((s.span || 1) === 1 && (s.rows || 1) === 1));
  },
  html: function (tile, st, attrs, size) {
    /* HA 参考版式：表卡（meter）图标素色靠右上、名称居左；控制类照米家左图标右电源钮 */
    var mode = iconMode(tile);
    return '<div class="tile-head">' +
      (mode === 'meter'
        ? '<div class="t-id"><div class="t-name" data-role="cardname">' + esc(displayName(tile)) + '</div>' +
          '<div class="t-sub" data-role="sub"></div></div>' + icoWrap(tile, mode, S.editing)
        : icoWrap(tile, mode, S.editing) +
          '<div class="t-id"><div class="t-name" data-role="cardname">' + esc(displayName(tile)) + '</div>' +
          '<div class="t-sub" data-role="sub"></div></div>' +
          (S.editing || !powerable(tile)
            ? ''
            : '<button class="t-power" data-act="toggle" title="开关">' + svg('power') + '</button>')) +
      '</div>' +
      '<div class="tile-mid">' + midHtml(tile, { span: size.span, rows: size.rows }) + '</div>';
  }
});

/* face-core：随包默认脸的共享模板（panel/js/plugins/ 内的插件基建，不注册 def）。
   开关/传感器/空调/窗帘/摄像头共用同一套「1×1 圆钮/大字读数 + 宽卡 + 半高条」
   模板——模板只分尺寸、不分类型（类型差异在 match 与 meta.sizes 首位默认尺寸）。
   每个类型插件文件只调一次 HC.face.defineDefault(type, sizes)，注册 default + half
   两张 def；尺寸门由 meta.sizes + autoPick 的 half 门槛承担，html 按 size 派发。
   模板用到的 iconFor/icoWrap/midHtml/tinyRead/isNumberSensor 等宿主全局在渲染时
   解析（本文件只在 hc-host.js 与 app.js 之后加载，调用时宿主已就绪）。
   增量更新走 updateTile 的 data-role 通用槽位（ico/val/hstate/sub…），不需要 paint。 */
(function () {
  var HC = window.HC;
  if (!HC) return;

  /* 1×1 只有两种读法（照用户手绘）：名称锚左上角，核心区占满剩余空间居中——
     控制类 = 一个圆钮（图标就是可以按的东西）；传感类 = 大字读数 + 单位。 */
  function tinyHtml(tile, st, attrs) {
    var tplOv = (editState().templates || {})[tile.entity];
    var readTiny = tplOv ? (tplOv === 'read') :
      (isNumberSensor(tile, attrs) || binarySensor(tile) || tile.type === 'climate' || tile.type === 'weather' ||
       tile.type === 'select' || tile.type === 'number' || tile.type === 'media' || tile.type === 'tracker');
    var line = '<div class="t-line' + (readTiny ? ' t-line-c' : '') + '" data-role="cardname">' + esc(displayName(tile)) + '</div>';
    return line + (readTiny
      ? '<div class="t-core"><div class="t-big' + (isNa(st) ? ' muted' : '') + '" data-role="val">' + tinyRead(tile, st, attrs) + '</div></div>'
      : '<div class="t-core"><div class="t-round" data-role="ico" data-icon="' + esc(iconFor(tile)) + '">' + svg(iconFor(tile)) + '</div></div>');
  }

  /* 宽卡：HA 参考版式——文字（名称/状态）一律锚左上角，图标靠右上；
     控制类在图标后挂电源钮（图标 + 电源钮靠右成组，文字不受影响） */
  function wideHtml(tile, st, attrs, size) {
    var mode = iconMode(tile);
    return '<div class="tile-head">' +
      '<div class="t-id"><div class="t-name" data-role="cardname">' + esc(displayName(tile)) + '</div>' +
        '<div class="t-sub" data-role="sub"></div></div>' +
      icoWrap(tile, mode, S.editing) +
      (mode === 'meter' || S.editing || !powerable(tile)
        ? ''
        : '<button class="t-power" data-act="toggle" title="开关">' + svg('power') + '</button>') +
      '</div>' +
      '<div class="tile-mid">' + midHtml(tile, { span: size.span, rows: size.rows }) + '</div>';
  }

  /* 半高条 = HA tile 卡横排：文字（名字/状态两行）锚左上角，图标胶囊靠右，
     行高 1 个 unit（≈ HA 的 56px 行高），单行省略号 */
  function stripHtml(tile, st, attrs) {
    return '<div class="t-strip-info">' +
        '<span class="t-strip-name" data-role="cardname">' + esc(displayName(tile)) + '</span>' +
        '<span class="t-strip-state' + (isNa(st) ? ' muted' : '') + '" data-role="hstate">' + HC.api.stripState(tile, st, attrs) + '</span>' +
      '</div>' +
      '<span class="t-strip-ico" data-role="ico" data-icon="' + esc(iconFor(tile)) + '">' + svg(iconFor(tile)) + '</span>';
  }

  /* 给一个类型注册默认脸：非半高一张（meta.sizes 首位 = 默认尺寸）、半高一张（meta.half）。
     meta.shell: 'host'：结构化脸（名称在卡内、依赖 .tile 尺寸类的内边距），走宿主壳；
     全幅图形脸（灯插件）不声明，走插件 .t-surf ext 壳 + 外标签。 */
  function defineDefault(type, sizes) {
    HC.define({
      id: 'hc.card.' + type + '.default', name: '默认', version: '1.0.0', kind: 'bundled',
      meta: { caps: [], sizes: sizes, shell: 'host' },
      match: function (tile) { return tile.type === type; },
      html: function (tile, st, attrs, size) {
        if (!size || size.rows === 1) return '';   /* 半高（新编码 1）归 half def */
        if (size.span === 1 && size.rows === 2) return tinyHtml(tile, st, attrs);
        return wideHtml(tile, st, attrs, size);
      }
    });
    HC.define({
      id: 'hc.card.' + type + '.half', name: '默认半高', version: '1.0.0', kind: 'bundled',
      meta: { caps: [], half: true, sizes: [[1, 1]], shell: 'host' },
      match: function (tile) { return tile.type === type; },
      html: function (tile, st, attrs, size) {
        if (!size || !(size.half || size.rows === 1)) return '';
        return stripHtml(tile, st, attrs);
      }
    });
  }

  HC.face = { defineDefault: defineDefault };
})();

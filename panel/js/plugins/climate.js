/* 空调卡插件：HA 参考迷你开口弧环（knob+圆心模式字）+ 数值/±；双温控或无温区退裸值 */
(function () {
  var HC = window.HC;
  if (!HC) return;
  HC.define({
    id: 'hc.card.climate', name: '空调卡', version: '1.1.0', kind: 'bundled',
    match: function (tile) { return tile.type === 'climate'; },
    mid: function (tile) {
      var api = HC.api;
      var cat = api.caps(tile.entity);
      if (api.dual(tile.entity) || (!cat.single && !cat.range)) {
        return '<div class="t-val" data-role="val"></div><div class="t-ctl"></div>';
      }
      return '<div class="t-midrow t-midarc">' +
        '<svg class="t-arc" viewBox="0 0 100 100"><path class="t-arc-track" d="M23.1 76.9 A38 38 0 1 1 76.9 76.9"></path>' +
        '<path class="t-arc-val" data-role="carcv" d=""></path>' +
        '<circle class="t-arc-knob" data-role="cark" cx="50" cy="12" r="6"></circle>' +
        '<text class="t-arc-mode" data-role="carcm" x="50" y="55" text-anchor="middle"></text></svg>' +
        '<div class="t-midcol"><div class="t-val" data-role="val"></div>' +
        '<div class="t-ctl"><button class="t-step" data-act="temp-">' + api.svg('minus') + '</button>' +
        '<span class="t-set" data-role="set"></span>' +
        '<button class="t-step" data-act="temp+">' + api.svg('plus') + '</button></div></div></div>';
    },
    val: function (tile, st, attrs) {
      var api = HC.api;
      if (api.isNa(st)) return '离线';
      if (st === 'off') return '';
      var dt = api.dual(tile.entity);
      if (dt) return api.fmtTemp(dt.low) + '–' + api.fmtTemp(dt.high) + '<span class="u">°C</span>';
      var caps = api.caps(tile.entity);
      if (!caps.single) return api.HVAC[st] || st;
      return api.fmtTemp(attrs.temperature) + '<span class="u">°C</span>';
    }
  });
})();
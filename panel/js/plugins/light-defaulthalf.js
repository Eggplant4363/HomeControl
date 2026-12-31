/* 灯插件「默认半高」（随包默认半高脸 · HA tile 卡横排）：胶囊图标 + 名字/状态两行，
 * 镜像宿主半高模板版式：胶囊底 + 居中灯泡字形；
 * 字形 = MDI lightbulb（HA 灯域默认图标 mdi:lightbulb 同款 path），开=暖色填充、关=灰；
 * 嵌套 <svg> 元素缩字形（不用 transform，避 Chrome 51 组变换不显坑）；
 * 整卡可点切换走宿主 data-act=toggle，不登记手势总线（无拖拽调亮度语义）；
 * 名字自排卡内（data-role=cardname 内槽赢，宿主 ext 壳不再挂外标签防双名）；
 * meta.half 门槛：autoPick 半高行只认本脸、非半高不认 → 两档各赢各的。
 * 约束：Chrome 51/60 —— ES5；灰层 var(--text-4) 裸值；增量更新走 paint 钩子。 */
(function () {
  var HC = window.HC;
  if (!HC) return;
  var api = HC.api;
  /* @mdi/js mdiLightbulb（Apache-2.0），HA 前端灯域默认图标同源 */
  var BULB = 'M12,2A7,7 0 0,0 5,9C5,11.38 6.19,13.47 8,14.74V17A1,1 0 0,0 9,18H15A1,1 0 0,0 16,17V14.74C17.81,13.47 19,11.38 19,9A7,7 0 0,0 12,2M9,21A1,1 0 0,0 10,22H14A1,1 0 0,0 15,21V20H9V21Z';

  function q(node, role) { return node.querySelector('[data-role="' + role + '"]'); }

  function stripTxt(st, attrs) {
    var lit = st === 'on' && !api.isNa(st);
    if (!lit) return '关';
    return '开' + (attrs && attrs.brightness != null ? ' · ' + Math.round(attrs.brightness / 255 * 100) + '%' : '');
  }

  function paintCard(node, st, attrs) {
    var lit = st === 'on' && !api.isNa(st);
    var w = q(node, 'w');
    if (w) {
      var v = lit ? '1' : '0';
      if (w.getAttribute('opacity') !== v) w.setAttribute('opacity', v);
    }
    var hs = q(node, 'hstate');
    if (hs) {
      var t = stripTxt(st, attrs);
      if (hs.textContent !== t) hs.textContent = t;
    }
  }

  HC.define({
    id: 'hc.card.light.defaulthalf', name: '默认半高', version: '1.0.0', kind: 'bundled',
    meta: { caps: [], half: true },
    match: function (tile) { return tile.type === 'light'; },
    html: function (tile, st, attrs, size) {
      if (!size || !size.half) return '';
      var lit = st === 'on' && !api.isNa(st);
      return '<div class="lfb ldfh" data-act="toggle">' +
        '<span class="ldfh-ico"><svg class="lfx-svg" viewBox="0 0 24 24">' +
        '<circle cx="12" cy="12" r="10" style="fill:rgba(var(--surf),.07)"/>' +
        '<svg x="5.5" y="5.5" width="13" height="13" viewBox="0 0 24 24" aria-hidden="true">' +
        '<path d="' + BULB + '" style="fill:var(--text-4)"/>' +
        '<g data-role="w" opacity="' + (lit ? 1 : 0) + '"><path d="' + BULB + '" style="fill:rgb(var(--lv-warm))"/></g>' +
        '</svg>' +
        '</svg></span>' +
        '<div class="ldfh-info">' +
        '<span class="t-hname" data-role="cardname">' + api.esc(tile.name || tile.entity || '') + '</span>' +
        '<span class="ldfh-state" data-role="hstate">' + stripTxt(st, attrs) + '</span>' +
        '</div></div>';
    },
    paint: paintCard
  });
})();
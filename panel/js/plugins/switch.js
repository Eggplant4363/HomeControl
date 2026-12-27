/* 开关卡插件族：一种开关卡 = 一个注册插件（风格候选）。
 * 目前一种卡面：弹性开关 stretch（Lucian #013 移植）——滑块拉伸回弹、内部符号叉变勾、可拖动。
 * 约束：Chrome 51/60 —— 不用 flex gap、不用 pointer events（touch+mouse 双绑）；
 * 增量更新走 paint 钩子，值没变不写 DOM。 */
(function () {
  var HC = window.HC;
  if (!HC) return;
  var api = HC.api;

  function on(st) { return st === 'on'; }
  function head(tile) {
    return '<div class="tile-head lv-head">' +
      '<div class="t-id"><div class="t-name" data-role="cardname"></div>' +
      '<div class="t-sub" data-role="sub"></div></div>' +
      '<button class="t-power" data-act="toggle" title="开关">' + api.svg('power') + '</button>' +
      '</div>';
  }

  /* ---------- 1 弹性开关（Lucian #013 移植） ---------- */
  function stretchSvg() {
    return '<span class="lv-st" data-role="lvst"><span class="lv-st-k">' +
      '<svg viewBox="0 0 24 24">' +
      '<path class="lv-st-x" d="M7.5 7.5l9 9M16.5 7.5l-9 9"/>' +
      '<path class="lv-st-v" d="M5.5 12.5l4.5 4.5 8.5-9"/>' +
      '</svg></span></span>';
  }
  /* 拖动绑定：老内核 touch+mouse 双绑；拖过阈值才切状态，否则回弹 */
  function stretchBind(node) {
    var tr = node.querySelector('.lv-st');
    if (!tr || tr.__hc) return;
    tr.__hc = 1;
    var ent = node.getAttribute('data-entity');
    var knob = tr.querySelector('.lv-st-k');
    var drag = null;
    function down(x) { drag = { x: x, moved: false, dx: 0 }; }
    function move(x, ev) {
      if (!drag) return;
      var dx = x - drag.x;
      if (Math.abs(dx) > 4) drag.moved = true;
      if (drag.moved && ev && ev.preventDefault) ev.preventDefault();
      drag.dx = dx;
      var lim = on(node.__stStretch) ? 46 : 46;
      knob.style.transform = 'translateX(' + Math.max(-14, Math.min(lim, dx * 0.6)).toFixed(1) + 'px)';
    }
    function up() {
      if (!drag) return;
      var d = drag; drag = null;
      knob.style.transform = '';
      if (!d.moved || Math.abs(d.dx) > 18) {
        api.callService('switch', 'toggle', { entity_id: ent });
      }
    }
    tr.addEventListener('touchstart', function (e) { down(e.touches[0].clientX); }, false);
    tr.addEventListener('touchmove', function (e) { move(e.touches[0].clientX, e); }, false);
    tr.addEventListener('touchend', up, false);
    tr.addEventListener('mousedown', function (e) {
      down(e.clientX); e.preventDefault();
      function mm(ev) { move(ev.clientX, ev); }
      function mu() {
        document.removeEventListener('mousemove', mm, false);
        document.removeEventListener('mouseup', mu, false);
        up();
      }
      document.addEventListener('mousemove', mm, false);
      document.addEventListener('mouseup', mu, false);
    }, false);
  }
  function stretchPaint(node, st) {
    var tr = node.querySelector('.lv-st');
    if (!tr) return;
    /* mini 类要保留：paint 重写 className 时别把迷你轨道冲掉 */
    var cls = 'lv-st' + (tr.getAttribute('data-mini') ? ' mini' : '') + (on(st) ? ' on' : '');
    /* 状态翻转：先加 st 类触发拉伸，170ms 后撤掉回弹 */
    if (node.__stStretch !== st) {
      node.__stStretch = st;
      tr.className = cls + ' st';
      clearTimeout(node.__stT);
      node.__stT = setTimeout(function () {
        if (node.__stStretch === st) tr.className = cls;
      }, 170);
    } else if (tr.className.indexOf(' st') < 0 && tr.className !== cls) {
      tr.className = cls;
    }
    stretchBind(node);
  }

  HC.define({
    id: 'hc.card.switch.stretch', name: '开关卡·弹性', version: '1.0.0', kind: 'bundled',
    meta: { sizes: ['1x1', '2x1', '2x2'] },
    match: function (tile) { return tile.type === 'switch'; },
    html: function (tile, st, attrs, o) {
      if (o.half) return '';
      if (o.tiny) {
        return '<div class="t-core lv-core">' +
          '<span class="lv-st mini" data-mini="1"><span class="lv-st-k">' +
          '<svg viewBox="0 0 24 24"><path class="lv-st-x" d="M7.5 7.5l9 9M16.5 7.5l-9 9"/><path class="lv-st-v" d="M5.5 12.5l4.5 4.5 8.5-9"/></svg>' +
          '</span></span></div><div class="t-line" data-role="cardname"></div>';
      }
      return head(tile) + '<div class="tile-mid"><div class="lv-wrap">' + stretchSvg() + '</div></div>';
    },
    paint: stretchPaint
  });
})();
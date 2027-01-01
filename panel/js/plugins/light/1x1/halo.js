/* 灯卡插件（0.7.178 重新设计）：方卡「光晕亮度环」（新编码 1×2，兼 2×4 双高）——环是亮度计（无亮度的灯开=满环），
 * 中心灯泡字形 + 光晕随亮度呼吸，整卡可点切换（开关态靠环色与灯泡，不放角标）；
 * 环带可拖：按住环画圈即调亮度（手势走 hc-gesture 总线：本地先画、限流提交、松手补发、拖后短窗防回弹）；
 * 非声明尺寸（1×2 / 2×4）与灯组弃权，回落宿主模板。
 * 约束：Chrome 51/60 —— 不用 flex gap、不用内联元素边框/背景盒，装饰走 SVG；增量更新走 paint 钩子。 */
(function () {
  var HC = window.HC;
  if (!HC) return;
  var api = HC.api;
  var BULB = (window.ICONS && window.ICONS.bulb) || '';
  var C = 2 * Math.PI * 45;   /* 环周长（viewBox 100，半径 45） */
  var pctOf = HC.gesture.pctOf;
  var entOf = HC.gesture.entOf;

  function q(node, role) { return node.querySelector('[data-role="' + role + '"]'); }
  /* 拖拽期本地画：环弧 dash + 读数（不发命令路径之外的任何事） */
  function localDrag(node, p) {
    var prog = q(node, 'lv1prog');
    if (prog) {
      var dash = C * p / 100;
      prog.setAttribute('stroke-dasharray', dash.toFixed(1) + ' ' + (C - dash).toFixed(1));
      prog.style.opacity = '';
    }
    var txt = q(node, 'lv1pct');
    if (txt) txt.textContent = p + '%';
  }

  function paintCard(node, st, attrs) {
    var ent = entOf(node);
    /* 拖拽期与拖后窗口：本地手感优先，HA 回包不覆盖（paint 的 node 是 .tile 根） */
    if (HC.gesture.dragging(node)) return;
    var on = st === 'on';
    var na = api.isNa(st);
    /* 防回弹窗口只挡「过渡灯爬坡的中间亮度值」；关/离线是确定态，窗口内到达也必须
       立刻画并清窗口——否则刚调完百分比再关灯，off 推送被吞掉，卡面停在旧开态 */
    if (HC.gesture.held(ent, on)) return;
    var p = na ? 0 : pctOf(attrs, on, ent);
    var dash = C * p / 100;
    var prog = q(node, 'lv1prog');
    if (prog) {
      var s = dash.toFixed(1) + ' ' + (C - dash).toFixed(1);
      if (prog.getAttribute('stroke-dasharray') !== s) prog.setAttribute('stroke-dasharray', s);
      var po = p > 0 ? '' : '0';
      if ((prog.style.opacity || '') !== po) prog.style.opacity = po;
    }
    /* 三环同心伪渐变：中心亮边缘淡，避免硬边圆盘 */
    var base = on && !na ? 0.10 + 0.22 * p / 100 : 0;
    var gr = [['lv1g1', 0.45], ['lv1g2', 0.7], ['lv1g3', 1]];
    for (var gi = 0; gi < gr.length; gi++) {
      var g = q(node, gr[gi][0]);
      if (g) {
        var go = (base * gr[gi][1]).toFixed(2);
        if (g.getAttribute('fill-opacity') !== go) g.setAttribute('fill-opacity', go);
      }
    }
    var bulb = q(node, 'lv1bulb');
    if (bulb) {
      var bc = on ? 'lv1-bulb on' : 'lv1-bulb';
      if (bulb.getAttribute('class') !== bc) bulb.setAttribute('class', bc);
    }
    var txt = q(node, 'lv1pct');
    if (txt) {
      /* 关 = 不写读数（环轨常显读「没有亮度」，字形居中）；开但无真读数不硬写数 */
      var t = na ? '离线' : (on && (attrs.brightness != null || HC.gesture.lastPct[ent]) ? p + '%' : '');
      if ((txt.textContent || '') !== t) txt.textContent = t;
      /* 插件自己的设置：字号 / 字重（宿主 HC.cfg 合并默认值） */
      if (window.HC && window.HC.cfg) {
        var cfg = window.HC.cfg('hc.card.light.halo', ent);
        var fs = cfg.fs ? +cfg.fs : 0;
        if (fs) txt.style.fontSize = fs + 'px';
        if (cfg.fw) txt.style.fontWeight = cfg.fw;
      }
    }
  }
  HC.define({
    id: 'hc.card.light.halo', name: '光晕环', version: '2.0.0', kind: 'bundled',
    meta: { caps: [], sizes: [[1, 2], [2, 4]],
      /* 插件自定的设置项：宿主只给面板，值存 hc.pcfg，paint 里自己应用 */
      settings: [
        { k: 'fs', n: '百分比字号', o: [[11, '小'], [13, '中'], [15, '大']], d: 13 },
        { k: 'fw', n: '字重', o: [['400', '细'], ['700', '粗']], d: '700' }
      ] },
    match: function (tile) { return tile.type === 'light'; },
    html: function (tile, st, attrs, size) {
      /* 等比放大：1×2 与 2×4（缩放档）都接，SVG 随盒子等比缩放；其余尺寸/灯组落宿主 */
      if (size && !((size.span === 1 && size.rows === 2) || (size.span === 2 && size.rows === 4))) return '';
      if (attrs && (attrs.entity_members || []).length) return '';  /* 灯组等专用大卡 */
      var on = st === 'on';
      var p = pctOf(attrs, on, tile.entity);
      var dash = C * p / 100;
      /* dash=0 时 round 线帽会在起点画一个圆点：环为 0 就整条隐藏。
         必须写真正的内联 style——原来拼在引号外的 ';opacity:0' 是坏语法，
         解析器只当成垃圾属性，新环要等 paint 补救才隐形，重建时序差一帧
         就露出 0% 圆点（进/出编辑模式时用户看到的亮点） */
      var pv = p > 0 ? '' : ' style="opacity:0"';
      return '<div class="lv1 nlc" data-act="toggle">' +
        '<div class="lv1-core"><svg class="lv1-svg" viewBox="0 0 100 100">' +
        '<circle class="lv1-ring" data-role="lv1trk" cx="50" cy="50" r="45"/>' +
        '<circle class="lv1-prog" data-role="lv1prog" cx="50" cy="50" r="45" transform="rotate(-90 50 50)"' +
        ' stroke-dasharray="' + dash.toFixed(1) + ' ' + (C - dash).toFixed(1) + '"' + pv + '/>' +
        '<circle class="lv1-glow" data-role="lv1g3" cx="50" cy="50" r="10" fill-opacity="0"/>' +
        '<circle class="lv1-glow" data-role="lv1g2" cx="50" cy="50" r="17" fill-opacity="0"/>' +
        '<circle class="lv1-glow" data-role="lv1g1" cx="50" cy="50" r="24" fill-opacity="0"/>' +
        /* 字形中心对准环心（path y 3.6..21.2 → 中心 12.4，translate y = 50-12.4）：关时无读数也居中 */
        '<g class="lv1-bulb' + (on ? ' on' : '') + '" data-role="lv1bulb" transform="translate(38,37.6)">' + BULB + '</g>' +
        '<text class="lv1-pct" data-role="lv1pct" x="50" y="86" text-anchor="middle"></text>' +
        '</svg></div></div>';
    },
    paint: paintCard
  });

  /* 统一手势登记：环形面 = 转圈拖拽（环带 r45）；缩样点按演示走总线 click 通道 */
  HC.gesture.register({ face: 'lv1', drag: 'ring', ringR: 45, local: localDrag, paint: paintCard });
})();

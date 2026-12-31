/* hc-host：从 app.js 纯搬迁（行为不变）——HC 插件宿主注册表 + 选脸 + HC.api。
   CAM_STATE/HVAC 常量提前到此：HC.api 字面量在加载时就读它们，必须先定义。 */
'use strict';

  /* 插件宿主：卡面渲染委托给注册的卡片插件（随包 panel/js/plugins/*.js + 市场安装存
     localStorage hc.pluginStore）。核心只提供注册表与 HC.api（HA 式接口）。 */
  var HC = window.HC = window.HC || {};
  HC.defs = HC.defs || [];
  HC.__pvPid = HC.__pvPid || {};   /* 市场/已安装预览：entity → 强制绑定的 def id，绕过自动竞争 */
  HC.define = function (d) {
    if (!d || !d.id) return;
    d.kind = d.kind || 'plugin';
    for (var i = 0; i < HC.defs.length; i++) if (HC.defs[i].id === d.id) { HC.defs[i] = d; return; }
    HC.defs.push(d);
  };
  /* 实体能力集合：插件 meta.caps 靠它竞争「自动卡面」，风格弹层也靠它过滤候选 */
  function entityCaps(id) {
    var a = attrsOf(id), modes = a.supported_color_modes || [];
    var i, color = false;
    for (i = 0; i < modes.length; i++) if (modes[i] === 'rgb' || modes[i] === 'xy' || modes[i] === 'hs') color = true;
    return {
      bri: hasBrightness(a),
      ct: a.color_temp != null || modes.indexOf('color_temp') >= 0,
      color: color,
      effect: (a.effect_list || []).length > 0,
      members: (a.entity_members || []).length > 0
    };
  }
  /* 尺寸键：与插件 meta.sizes 声明同一套（'1x1' / '2x1' / '2x2'）；'half' 是列表行，不按尺寸过滤 */
  function sizeKey(size) {
    if (!size) return '';
    /* 半高行：size.half 标志或 rows<1 都算（find 调用只传 span/rows） */
    if (size.half || (size.rows && size.rows < 1)) return 'half';
    return (size.span || 1) + 'x' + (size.rows || 1);
  }
  /* 能力硬过滤：meta.caps 是这张脸要用的能力，缺任一非 bri 能力就画不了，直接出局。
     bri 豁免——没亮度的灯（灯组/开关型）也允许光晕/光带这类脸，跟风格弹层一个口径。 */
  function capsFit(d, caps) {
    if (!d.meta || !d.meta.caps) return true;
    for (var i = 0; i < d.meta.caps.length; i++) {
      if (d.meta.caps[i] !== 'bri' && !caps[d.meta.caps[i]]) return false;
    }
    return true;
  }
  /* 尺寸硬过滤：meta.sizes 声明适配尺寸，不匹配就出局（不再靠扣分让不适配的脸硬赢）。
     没声明 = 任意尺寸都行；half 是列表行，变体用 html 弃权，不参与尺寸过滤。
     规格规范是数组 [[span,rows],...]；兼容老插件的字符串形式 '2x1'。 */
  function sizeFit(d, sKey) {
    if (!sKey || sKey === 'half') return true;
    if (!d.meta || !d.meta.sizes) return true;
    for (var i = 0; i < d.meta.sizes.length; i++) {
      var sc = d.meta.sizes[i];
      var k = typeof sc === 'string' ? sc : num(sc[0], 1) + 'x' + num(sc[1], 1);
      if (k === sKey) return true;
    }
    return false;
  }
  /* 自动选脸（不含用户手选）：先能力+尺寸硬过滤，再按 meta.pref 降序，同分先注册者赢。
     meta.fallback 的默认卡面只在没有任何变体适配时兜底。拆出来给风格弹层显示「当前自动」。 */
  HC.autoPick = function (tile, size) {
    var caps = entityCaps(tile.entity);
    var sKey = sizeKey(size);
    var best = null, bestPref = -1e9, fallback = null;
    for (var i = 0; i < HC.defs.length; i++) {
      var d = HC.defs[i];
      if (!d.match || !d.match(tile)) continue;
      if (d.meta && d.meta.fallback) { fallback = d; continue; }
      /* 半高行只认声明 meta.half 的脸；非半高不认——两档各赢各的，不靠 html 弃权碰运气 */
      var halfD = d.meta && d.meta.half;
      if (sKey === 'half' ? !halfD : !!halfD) continue;
      /* 内置默认脸用 sizeOk 谓词按尺寸门（不声明 meta.sizes，避免污染 defaultCellW 的 declSizes）；
         不传 size 时（defaultCellW 探测）放行，与 sizeFit 的空键口径一致 */
      if (d.sizeOk && size && !d.sizeOk(size)) continue;
      if (!capsFit(d, caps) || !sizeFit(d, sKey)) continue;
      var pf = (d.meta && d.meta.pref) || 0;
      if (pf > bestPref) { bestPref = pf; best = d; }   /* 严格大于：同 pref 先注册者赢 */
    }
    return best || fallback;
  };
  HC.find = function (tile, size) {
    /* 预览强制绑定 / 用户手选的卡风格优先（编辑态→风格）；没选时能力驱动自动选脸 */
    var e = editState();
    var pid = (HC.__pvPid && tile && HC.__pvPid[tile.entity]) || (e.pid && tile && e.pid[tile.entity]);
    if (pid) {
      for (var j = 0; j < HC.defs.length; j++) if (HC.defs[j].id === pid) return HC.defs[j];
      /* 手选的插件已被删除/卸载：清掉失效 pid，回落默认插件包（autoPick 首注册=「默认」脸） */
      if (e && e.pid && e.pid[tile.entity] === pid) { delete e.pid[tile.entity]; writeEdit(e); }
    }
    return HC.autoPick(tile, size) || HC.all(tile)[0] || null;
  };
  /* 命中这张卡的全部插件（换风格的候选列表）——内置默认脸不算可选手选风格 */
  HC.all = function (tile) {
    var out = [];
    for (var i = 0; i < HC.defs.length; i++) {
      var d = HC.defs[i];
      if (d.meta && d.meta.builtin) continue;
      if (d.match && d.match(tile)) out.push(d);
    }
    return out;
  };
  HC.api = {
    esc: function (t) { return esc(t); },
    svg: function (n) { return svg(n); },
    toast: function (m) { toast(m); },
    barHtml: function () { return barHtml(); },
    fmtTemp: function (t) { return fmtTemp(t); },
    /* 插件钩子按实体 id 调用：这里负责把 id 换成 attrs 再问能力（原来直接把 id 当 attrs 传，
       字符串上取不到 supported_features/temperature，空调卡永远走兜底分支、弧环画不出来） */
    caps: function (id) { return climateTempCaps(attrsOf(id)); },
    dual: function (id) { return dualTarget(attrsOf(id)); },
    isBinary: function (t) { return binarySensor(t); },
    isNa: function (st) { return isNa(st); },
    hasBri: function (a) { return hasBrightness(a); },
    lightPct: function (a) { return lightPct(a); },
    hasPos: function (a) { return hasPosition(a); },
    num: function (v, d) { return num(v, d); },
    CAM: CAM_STATE, HVAC: HVAC,
    /* HA tile 卡副行（半高条两行文字的第二行）：宿主半高模板与灯半高插件共用一份，
       不各写一套。数值类先走 valHtml 读数（subText 对温度只回「温度传感器」这种废话），
       灯走「开 · 亮度%」（有 effect 模式名优先），其余走 subText（状态词 + 多久之前），
       开关补「开/关」，窗帘走 COVER_STATE，兜底 on/off 词 */
    stripState: function (tile, st, attrs) {
      if (isNa(st)) return '离线';
      if (isNumberSensor(tile, attrs) && !binarySensor(tile)) return valHtml(tile, st, attrs) || '';
      if (tile.type === 'light') {
        if (st !== 'on') return '关';
        if (attrs.effect) return String(attrs.effect);
        return '开' + (attrs.brightness != null ? ' · ' + lightPct(attrs) + '%' : '');
      }
      var s = subText(tile, st, attrs);
      if (s) return s;
      if (binarySensor(tile) || tile.type === 'select' || tile.type === 'number') {
        return valHtml(tile, st, attrs) || '';
      }
      if (tile.type === 'switch') return st === 'on' ? '开' : '关';
      if (tile.type === 'cover') return COVER_STATE[st] || st;
      return st === 'on' ? '开' : st === 'off' ? '关' : st;
    },
    stateOf: function (id) { return stateOf(id); },
    attrsOf: function (id) { return attrsOf(id); },
    callService: function (dm, sv, dt) { return callService(dm, sv, dt); },
    store: { get: function (k) { return storeRaw(k); }, set: function (k, v) { storeWrite(k, v); } },
    prefs: function () { return prefs(); },
    log: function (m) { actLog(m); }
  };

  /* camera 实体的 state 是 idle/streaming/recording，不是 on/off */
  var CAM_STATE = { idle: '待机', streaming: '传输中', recording: '录制中', unavailable: '离线' };

  var HVAC = { off: '已关闭', cool: '制冷', heat: '制热', heat_cool: '冷暖', auto: '自动', dry: '除湿', fan_only: '送风', unavailable: '不可用' };

/* 中控屏主逻辑 —— 目标环境 Chromium 57：不使用可选链、不使用 flex gap */
(function () {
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
    if (size.half) return 'half';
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
    }
    return HC.autoPick(tile, size) || HC.all(tile)[0] || null;
  };
  /* 命中这张卡的全部插件（换风格的候选列表） */
  HC.all = function (tile) {
    var out = [];
    for (var i = 0; i < HC.defs.length; i++) {
      var d = HC.defs[i];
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
    stateOf: function (id) { return stateOf(id); },
    attrsOf: function (id) { return attrsOf(id); },
    callService: function (dm, sv, dt) { return callService(dm, sv, dt); },
    store: { get: function (k) { return storeRaw(k); }, set: function (k, v) { storeWrite(k, v); } },
    prefs: function () { return prefs(); },
    log: function (m) { actLog(m); }
  };
  /* 索引源按序尝试：raw 在国内平板网络常不通，jsDelivr 兜底可达 */
  /* 索引源按序尝试：jsDelivr 在平板快（@main 缓存对新条目有滞后，发版后稍等即追平）；
     随包本地兜底（离线至少看到随包列表）；raw 最后（其他网络可用，平板上失败慢） */
  var MKT_INDEXES = [
    'https://cdn.jsdelivr.net/gh/Eggplant4363/HomeControl@main/panel/plugins/index.json',
    'plugins/index.json',
    'https://raw.githubusercontent.com/Eggplant4363/HomeControl/main/panel/plugins/index.json'
  ];
  function fetchText(url, ok, err) {
    var x = new XMLHttpRequest();
    x.open('GET', url, true);
    x.onreadystatechange = function () {
      if (x.readyState !== 4) return;
      if (x.status >= 200 && x.status < 300) ok(x.responseText);
      else if (err) err();
    };
    x.send(null);
  }
  function loadStorePlugins() {
    var st = null;
    try { st = JSON.parse(storeRaw('pluginStore') || 'null'); } catch (e) { }
    if (!st) return;
    for (var id in st) {
      try { (new Function(st[id].code))(); } catch (e) { actLog('plugin load fail ' + id); }
    }
  }
  /* 已安装/市场共用预览渲染：随包插件钩子就在 defs 里，直接给 cap */
  function pickType(d) {
    var ts = ['light', 'climate', 'cover', 'sensor', 'camera', 'switch'];
    for (var i = 0; i < ts.length; i++) {
      var pv = MKT_SAMPLE[ts[i]];
      var tile = { type: ts[i], entity: '__mkt_pv__', name: pv.name, dev: '', dev_id: '', area: '', areaName: '', unit: '', dc: pv.attrs.device_class || '' };
      try { if (d.match && d.match(tile)) return ts[i]; } catch (e) { }
    }
    return 'light';
  }
  function pluginsSectionHtml() {
    mktPvCleanup();   /* 上一轮预览临时注册的 def 先清掉，避免反复累积 */
    /* 插件页：只列已安装插件（市场以后再显示）；
       第一层类型 tab、第二层尺寸 tab 都从已安装收集，条目第一行设备名、第二行尺寸 */
    var mktT = S.mktType || '';
    var types = [];
    ['light', 'climate', 'cover', 'sensor', 'camera', 'switch'].forEach(function (t) {
      var hit = false;
      HC.defs.forEach(function (d) { try { if (pickType(d) === t) hit = true; } catch (e) { } });
      if (hit) types.push(t);
    });
    var h = '<div class="cfg-row">';
    h += '<button class="chip' + (!mktT ? ' active' : '') + '" data-act="mkt-type:">全部</button>';
    types.forEach(function (t) {
      h += '<button class="chip' + (mktT === t ? ' active' : '') + '" data-act="mkt-type:' + esc(t) + '">' + esc(typeLabel(t)) + '</button>';
    });
    h += '</div>';
    /* 第二层：尺寸 tab（'span:rows' 键），从类型过滤后的已安装声明收集 */
    var sizeSet = [];
    function collectSizes(sizes) {
      (sizes || []).forEach(function (sc) {
        var k = num(sc[0], 1) + ':' + num(sc[1], 1);
        if (sizeSet.indexOf(k) < 0) sizeSet.push(k);
      });
    }
    HC.defs.forEach(function (d) {
      if (mktT && pickType(d) !== mktT) return;
      collectSizes(declSizes(d));
    });
    sizeSet.sort(function (a, b) {
      var pa = a.split(':'), pb = b.split(':');
      return num(pa[0], 1) - num(pb[0], 1) || num(pa[1], 1) - num(pb[1], 1);
    });
    var mktSz = S.mktSize && sizeSet.indexOf(S.mktSize) >= 0 ? S.mktSize : '';
    if (sizeSet.length) {
      h += '<div class="cfg-row" style="margin-top:8px">';
      h += '<button class="chip' + (!mktSz ? ' active' : '') + '" data-act="mkt-size:">全部尺寸</button>';
      sizeSet.forEach(function (k) {
        var p = k.split(':');
        h += '<button class="chip' + (mktSz === k ? ' active' : '') + '" data-act="mkt-size:' + esc(k) + '">' +
          p[0] + '×' + (num(p[1], 1) < 1 ? '½' : p[1]) + '</button>';
      });
      h += '</div>';
    }
    /* 尺寸过滤：没声明 = 任意尺寸，选中尺寸也支持，恒过；声明了就得包含 */
    function sizePass(sizes) {
      if (!mktSz) return true;
      if (!sizes || !sizes.length) return true;
      for (var i = 0; i < sizes.length; i++) {
        if (num(sizes[i][0], 1) + ':' + num(sizes[i][1], 1) === mktSz) return true;
      }
      return false;
    }
    var entries = [];
    HC.defs.forEach(function (d) {
      var t = pickType(d);
      if (mktT && t !== mktT) return;
      if (!sizePass(declSizes(d))) return;
      entries.push(d);
    });
    h += '<div class="set-sec">已安装卡片</div><div class="mkt-grid">';
    entries.forEach(function (d) {
      /* 瀑布流条目宽度跟声明尺寸走：1×1 小格、2× 宽格，排不下的空白自然留白 */
      var dsz = declSizes(d) || [[1, 1]];
      var cwpx = 120 * Math.min(num(dsz[0][0], 1), 4) + 20;
      /* 条目缩样 = 桌面同款真卡面（mktPreviewHtml）：插入后 mktPreviewPaint 补几何/数值，
         paint 钩子顺手绑环拖拽，预览像桌面卡一样能按能拖 */
      h += '<div class="mkt-card" style="width:' + cwpx + 'px;max-width:100%">' +
        mktPreviewHtml({ id: d.id, types: [pickType(d)], sizes: declSizes(d) || [[1, 1]], preview: null }, d) +
        '<div class="mkt-foot"><span class="mkt-name">' + esc(sizeTxt([dsz[0]]) + ' ' + (d.name || d.id)) + '</span>' +
        (d.kind === 'bundled' ? '' : '<button class="btn" data-act="mkt-del" data-val="' + esc(d.id) + '">卸载</button>') +
        '</div></div>';
    });
    h += '</div>';
    /* 插件市场整节先不显示（用户拍板：这一页只列已安装，市场以后再放出来；
       索引拉取 mktFetch 与安装/卸载动作保留，恢复时把这段渲染加回即可） */
    return h;
  }
  /* 设备类型 → 中文名（插件页第一行）；尺寸规格 → '2×1、2×2'（第二行） */
  var TYPE_LABEL = { light: '灯', switch: '开关', sensor: '传感器', climate: '空调', cover: '窗帘', camera: '摄像头' };
  function typeLabel(t) { return TYPE_LABEL[t] || t; }
  /* 插件设置：插件自declares meta.settings（k/名称/选项/默认值），宿主只给通
  用弹层与 localStorage 存储；设置按卡片独立：HC.cfg(pid, cardKey) 合并默认值返回，
  存储键 = pid（旧版全局，做各卡兜底）/ pid|cardKey（按卡） */
  function pcfgAll() {
    try { return JSON.parse(localStorage.getItem('hc.pcfg') || '{}') || {}; } catch (e) { return {}; }
  }
  function pcfgDef(pid) {
    for (var i = 0; i < HC.defs.length; i++) {
      var d = HC.defs[i];
      if (d.id === pid && d.meta && d.meta.settings) return d.meta.settings;
    }
    return [];
  }
  HC.cfg = function (pid, card) {
    var all = pcfgAll();
    var o = {};
    /* 旧版插件级全局设置做各卡兜底基线：改按卡存储后原有设置不突然消失 */
    var leg = all[pid];
    if (leg) for (var lk in leg) o[lk] = leg[lk];
    if (card) {
      var pe = all[pid + '|' + card];
      if (pe) for (var pk in pe) o[pk] = pe[pk];
    }
    pcfgDef(pid).forEach(function (s) { if (o[s.k] === undefined) o[s.k] = s.d; });
    return o;
  };
  /* 插件查编辑态的权威入口：setEditMode 不重绘网格，DOM 类会滞后于状态 */
  HC.isEditing = function () { return !!S.editing; };
  HC.setCfg = function (pid, card, k, v) {
    var all = pcfgAll();
    var key = card ? pid + '|' + card : pid;
    all[key] = all[key] || {};
    all[key][k] = v;
    localStorage.setItem('hc.pcfg', JSON.stringify(all));
  };
  function declSettings(d) { return (d && d.meta && d.meta.settings) || null; }

  function sizeTxt(sizes) {
    if (!sizes || !sizes.length) return '任意尺寸';
    return sizes.map(function (sc) { return sc[0] + '×' + (sc[1] < 1 ? '½' : sc[1]); }).join('、');
  }
  /* 市场预览的假实体样本：让插件钩子有 attrs/st 可渲染（不碰真实状态） */
  var MKT_SAMPLE = {
    light: { name: '预览灯', st: 'on', attrs: { brightness: 180, supported_color_modes: ['brightness', 'color_temp'], color_temp: 350 } },
    climate: { name: '预览空调', st: 'heat', attrs: { current_temperature: 24.5, temperature: 22, fan_mode: 'auto', hvac_modes: ['off', 'heat', 'cool'] } },
    cover: { name: '预览窗帘', st: 'open', attrs: { current_position: 62, supported_features: 112 } },
    sensor: { name: '预览传感器', st: '23.5', attrs: { temperature: 23.5, humidity: 51, device_class: 'temperature' } },
    camera: { name: '预览摄像头', st: 'streaming', attrs: {} },
    switch: { name: '预览开关', st: 'on', attrs: {} }
  };
  /* 预览 = 真卡面缩样：用样本实体 + 插件钩子跑真实 tileHtml，插入后 mktPreviewPaint
     把几何变量缩到预览框、updateTile 补画动态部分（亮度条/弧环/大数值）。
     老版只跑静态钩子：亮度条恒空、空调弧环恒占位，看不出装好之后的样子。
     兜底链：真卡面渲染失败 → 索引 preview 图 → 类型形状占位 */
  function mktPvCleanup() {
    HC.__pvPid = {};
    for (var i = HC.defs.length - 1; i >= 0; i--) {
      if (HC.defs[i].__mktPv) HC.defs.splice(i, 1);
    }
  }
  function mktPreviewHtml(pg, cap0) {
    var t = (pg.types && pg.types[0]) || 'light';
    var sz = (pg.sizes && pg.sizes[0]) || [1, 1];
    var cls = 'mkt-pv' + (sz[0] > 1 ? ' wide' : '') + (sz[1] > 1 ? ' tall' : '');
    var code = S.mktCode && S.mktCode[pg.id];
    var cap = cap0 || null;
    if (!cap && code) {
      try {
        (new Function('window', code))({ HC: { api: HC.api, define: function (d) { cap = d; } } });
      } catch (e) { }
    }
    var inner = '';
    var ent = '__mkt_pv_' + pg.id;
    var pv = MKT_SAMPLE[t] || MKT_SAMPLE.light;
    try {
      S.states[ent] = { entity_id: ent, state: pv.st, attributes: pv.attrs };
      var tile = { type: t, entity: ent, name: pv.name, dev: '', dev_id: '', area: '', areaName: '', unit: '', dc: pv.attrs.device_class || '' };
      var item = { tile: tile, room: '', name: pv.name, pv: pv };
      S.mktPv = S.mktPv || {};
      S.mktPv[ent] = item;
      if (cap0) {
        /* 随包插件预览：强制绑定到目标 def，绕过自动竞争——否则每个灯变体的预览
           都会长成自动选中的那张脸（样本灯是 1×1 带色温 → 永远光晕），看不出差别 */
        HC.__pvPid[ent] = cap0.id;
      }
      if (cap && cap0 == null) {
        /* 市场插件：临时注册 def（只命中本预览实体，不会抢真实卡片），HC.find/sizes 走它的钩子 */
        HC.defs.push({
          id: pg.id + ':pv', name: pg.name, version: pg.version, __mktPv: true,
          match: function (tl) { return tl.entity === ent && (!cap.match || cap.match(tl)); },
          sizes: cap.sizes, html: cap.html, mid: cap.mid, val: cap.val
        });
      }
      var wasEd = S.editing; S.editing = false;
      inner = tileHtml(item);
      S.editing = wasEd;
    } catch (e) { inner = ''; }
    if (!inner) {
      inner = pg.preview
        ? '<img class="mkt-pv-img" src="' + esc(pg.preview) + '" alt="">'
        : '<div class="mkt-pv-ph">' + svg(iconFor({ type: t })) + '<span>' + esc(t) + '</span></div>';
      /* 兜底没有 .tile，补画钩子不会显形它：直接带显形样式出去 */
      return '<div class="' + cls + '" style="visibility:visible">' + inner + '</div>';
    }
    return '<div class="' + cls + '">' + inner + '</div>';
  }
  /* 预览卡面插入后补画：几何变量直接搬 #grid 的那份（拖拽 ghost 同款做法），
     卡片按桌面网格的自然尺寸渲染，再整体等比缩到预览框里——观感和桌面卡片完全一致，
     只是缩小版。最后 updateTile 补数值/亮度条/弧环。每个节点只画一次。 */
  function mktPreviewPaint() {
    var items = S.mktPv || {};
    var boxes = document.querySelectorAll('.mkt-pv .tile');
    for (var i = 0; i < boxes.length; i++) {
      var node = boxes[i];
      if (node.__pv) continue;
      node.__pv = 1;
      var item = items[node.getAttribute('data-entity')];
      if (!item) continue;
      /* 全量状态推送会把假实体样本冲掉（S.states 整体替换）：补画前重新注入一份 */
      if (item.pv) S.states[item.tile.entity] = { entity_id: item.tile.entity, state: item.pv.st, attributes: item.pv.attrs };
      var box = node.parentNode;
      var cn = node.className;
      var sm = /span-(\d+)/.exec(cn), span = sm ? +sm[1] : 1;
      var rm = /rows-(\d+)/.exec(cn), rows = rm ? +rm[1] : 1;
      var half = cn.indexOf('half') >= 0;
      /* 桌面几何：#grid 上的变量原样搬过来（预览框在网格外继承不到） */
      var gvars = ['--fsz', '--fsz-t', '--fsz-n', '--fsz-v', '--fsz-s', '--cellw', '--cellh', '--unit', '--k'];
      var cellw = 200, unit = 120;
      for (var gi = 0; gi < gvars.length; gi++) {
        var gv = el.grid && el.grid.style.getPropertyValue(gvars[gi]);
        if (gv) node.style.setProperty(gvars[gi], gv);
      }
      cellw = parseFloat((el.grid && el.grid.style.getPropertyValue('--cellw')) || '') || cellw;
      unit = parseFloat((el.grid && el.grid.style.getPropertyValue('--unit')) || '') || unit;
      var cw = cellw * span;
      /* 高度下限：桌面 unit 很小时（小屏/列数多）卡片内容塞不下「头+读数+条」，
         读数会顶上去和图标重叠——预览按至少 128 的行高排版，保证观感正确 */
      var unitP = Math.max(unit, 128);
      var ch = half ? 64 : unitP * (rows > 1 ? rows : 1);
      /* 等比缩进预览框：只按宽度缩；1×1 预览基准 120px，span 按比例放大、不占满半列——
         插件按声明尺寸的真实相对大小显示，瀑布流里留白自然错落 */
      var maxW = box.clientWidth || 220;
      var pv1 = 120;
      var s = Math.min(maxW / cw, pv1 / (cellw || 1));
      node.style.width = cw + 'px';
      node.style.height = ch + 'px';
      /* .mkt-pv 是 flex 容器：缩样默认 flex-shrink 会被压到框内容宽，再 scale 就成竖长方形 */
      node.style.maxWidth = 'none';
      node.style.flexShrink = '0';
      box.style.padding = '0';   /* 框宽已含余量，去 padding 让布局宽 cw 放得下，四边留白自然均分 */
      node.style.transformOrigin = '50% 50%';
      node.style.transform = 'scale(' + s.toFixed(3) + ')';
      box.style.width = Math.round(cw * s) + 18 + 'px';   /* 预览框贴住缩样：1×1 就是小方格，不占满半列 */
      box.style.height = Math.round(ch * s) + 18 + 'px';   /* +18 = 上下 padding 8×2 + 边框 1×2 */
      box.style.visibility = 'visible';   /* 补画完成才显形：消除插入到补画之间那一帧的错误尺寸 */
      updateTile(node, item);
      /* 预览样本标记：光晕插件认得它，支持单击开/关演示 */
      var lv1n = node.querySelector ? node.querySelector('.lv1') : null;
      if (lv1n) { lv1n.__pvSample = 1; lv1n.__pvOn = true; }
      if (box) box.__pvSample = 1;   /* 整框可点：插件页点预览任意位置都切换 */
    }
  }
  function mktInstalled(id) {
    for (var i = 0; i < HC.defs.length; i++) if (HC.defs[i].id === id) return true;
    return false;
  }
  function mktCodeFetch(pg) {
    S.mktCode = S.mktCode || {};
    if (S.mktCode[pg.id]) return;
    var urls = [pg.url];
    if (urls[0].indexOf('raw.githubusercontent.com') > -1) {
      urls.push(urls[0].replace('https://raw.githubusercontent.com/Eggplant4363/HomeControl/main/', 'https://cdn.jsdelivr.net/gh/Eggplant4363/HomeControl@main/'));
    }
    var rerender = function () {
      if (settingsTab() === 'plugins') {
        var th = settingsHost();
        if (th) th.innerHTML = panelSheetHtml();
      }
    };
    var tryAt = function (i) {
      if (i >= urls.length) return;
      fetchText(urls[i], function (code) {
        S.mktCode[pg.id] = code;
        rerender();
      }, function () { tryAt(i + 1); });
    };
    tryAt(0);
  }
  function mktFetch() {
    S.mktRemote = null;
    S.mktErr = false;
    var rerender = function () {
      if (settingsTab() === 'plugins') {
        var th = settingsHost();
        if (th) th.innerHTML = panelSheetHtml();
      }
    };
    var tryAt = function (i) {
      if (i >= MKT_INDEXES.length) { S.mktRemote = []; S.mktErr = true; rerender(); return; }
      fetchText(MKT_INDEXES[i], function (txt) {
        var j = null;
        try { j = JSON.parse(txt); } catch (e) { }
        S.mktRemote = (j && j.plugins) || []; S.mktErr = false;
        rerender();
        (j && j.plugins || []).forEach(function (pg) { mktCodeFetch(pg); });
      }, function () { tryAt(i + 1); });
    };
    tryAt(0);
  }
  function mktDelete(id) {
    var st = null;
    try { st = JSON.parse(storeRaw('pluginStore') || 'null'); } catch (e) { }
    if (!st || !st[id]) return;
    delete st[id];
    storeWrite('pluginStore', JSON.stringify(st));
    toast('已卸载 ' + id + '，重载面板生效');
    if (window.HCStore && window.HCStore.reloadPanel) setTimeout(function () { window.HCStore.reloadPanel(); }, 600);
    else setTimeout(function () { location.reload(); }, 600);
  }
  function mktInstall(id) {
    var list = S.mktRemote || [], pg = null;
    for (var i = 0; i < list.length; i++) if (list[i].id === id) pg = list[i];
    if (!pg) return;
    var urls = [];
    urls.push(pg.url);
    if (urls[0].indexOf('raw.githubusercontent.com') > -1) {
      urls.push(urls[0].replace('https://raw.githubusercontent.com/Eggplant4363/HomeControl/main/', 'https://cdn.jsdelivr.net/gh/Eggplant4363/HomeControl@main/'));
    }
    var tryAt2 = function (i) {
      if (i >= urls.length) { toast('下载失败'); return; }
      toast('下载插件中…');
      fetchText(urls[i], function (code) {
        install(code);
      }, function () { tryAt2(i + 1); });
    };
    var install = function (code) {
      var st = null;
      try { st = JSON.parse(storeRaw('pluginStore') || 'null'); } catch (e) { }
      if (!st) st = {};
      st[pg.id] = { name: pg.name, version: pg.version, code: code };
      storeWrite('pluginStore', JSON.stringify(st));
      try { (new Function(code))(); } catch (e) { toast('插件脚本出错'); return; }
      toast('已安装 ' + pg.name);
      var th = settingsHost();
      if (th) th.innerHTML = panelSheetHtml();
    };
    tryAt2(0);
  }

  var cfg = window.PANEL_CONFIG;
  var ICONS = window.ICONS;
  var BOOT_T0 = Date.now();  /* 启动耗时：脚本开始 → 首屏渲染完 */
  /* camera 实体的 state 是 idle/streaming/recording，不是 on/off */
  var CAM_STATE = { idle: '待机', streaming: '传输中', recording: '录制中', unavailable: '离线' };

  var el = {};
  var toastTimer = null;
  /* 防烧屏：确定性轮换 13×13 偏移（±6 格），maxShift=2 时覆盖 ±12px、单步 2px。
   * 旧 7×7/±6px 范围太小，静态内容仍长期压在同一片像素上，实测仍有残影；
   * 扩大到 ±12px 后同一像素的受压比例约减半，遍历一圈 169 格 ≈ 2.8 小时。 */
  var BURN_IN_OFFSETS = (function () {
    var a = [], R = 6;
    for (var y = -R; y <= R; y++) for (var x = -R; x <= R; x++) a.push([x, y]);
    return a;
  })();
  var S = { lastErr: '', lastProbe: null,
    states: {},
    room: cfg.defaultRoom || cfg.rooms[0].id,
    items: [],
    tileEls: [],
    sig: '',
    backend: null,
    sheetItem: null,
    sheetEntity: null,
    dragging: false,
    lpTimer: null,
    lpFired: false,
    pctDrag: null,
    pctFired: false,
    drag: null,
    dragFired: false,
    dimOn: false,
    dimTimer: null,
    shiftTimer: null,
    shiftIndex: 0,
    refreshAt: 0,
    /* 自动亮度：briAutoReal = 上一次评估出的规则签名（''=无规则）；briMin = 上次泵过的分钟；
       briGraceUntil = 唤醒宽限期截止时刻（ms 时间戳）：宽限期内自动调暗规则不压亮度 */
    briAutoReal: null,
    briMin: '',
    briGraceUntil: 0,
    status: { connected: false, text: '连接中…' },
    real: false,
    names: null,
    editing: false,
    editBarEl: null,
    edit: null,
    sheetShow: null,
    tileSelItem: null,
    /* 编辑态的批量选择：bulk = 多选模式开着，bulkSel = {实体:1} */
    bulk: false,
    bulkSel: {},
    layoutReady: true,
    layoutBuilding: false
  };

  var HVAC = { off: '已关闭', cool: '制冷', heat: '制热', heat_cool: '冷暖', auto: '自动', dry: '除湿', fan_only: '送风', unavailable: '不可用' };
  var FAN_NAME = { auto: '自动', low: '低', medium: '中', high: '高', middle: '中', silent: '静音' };
  var COVER_STATE = { open: '已打开', closed: '已关闭', opening: '打开中…', closing: '关闭中…' };
  var MEDIA_STATE = { playing: '播放中', paused: '已暂停', buffering: '缓冲中', idle: '待机', off: '关', on: '开', unavailable: '离线' };
  var WEATHER = {
    sunny: ['晴', 'sun'], 'clear-night': ['晴', 'moon'], partlycloudy: ['多云', 'cloud'],
    cloudy: ['阴', 'cloud'], rainy: ['雨', 'rain'], pouring: ['大雨', 'rain'],
    lightning: ['雷雨', 'rain'], 'lightning-rainy': ['雷雨', 'rain'], snowy: ['雪', 'rain'],
    fog: ['雾', 'cloud'], windy: ['大风', 'cloud'], 'windy-variant': ['大风', 'cloud']
  };
  var WD = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

  /* ---------------- 工具 ---------------- */
    function $(id) { return document.getElementById(id); }
    function esc(s) {
      return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
        return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
      });
    }
    /* 图标字符串按名字缓存：一次重绘要拼几十次同样的壳，老 WebView 上拼接比查表贵 */
    var svgCache = {};
    function svg(name) {
      var key = name || 'gear';
      var s = svgCache[key];
      if (!s) {
        var d = ICONS[key] || ICONS.gear;
        s = svgCache[key] = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' + d + '</svg>';
      }
      return s;
    }
    function num(v, d) { var n = parseFloat(v); return isNaN(n) ? d : n; }
    function pad(n) { return n < 10 ? '0' + n : '' + n; }
    function stateOf(id) { var e = S.states[id]; return e ? e.state : 'unavailable'; }
    function attrsOf(id) { var e = S.states[id]; return e && e.attributes ? e.attributes : {}; }
    /* ---- 能力判断：真实 HA 里同一类实体支持的属性差异很大，按 supported_* 属性决定 UI ---- */
    function supportedModes(attrs) {
      var m = attrs.supported_color_modes;
      if (m && m.length) return m.join(',');
      return '';
    }
    function hasBrightness(attrs) {
      var s = supportedModes(attrs);
      if (s) return s.indexOf('onoff') < 0;
      return attrs.brightness != null || attrs.color_mode != null;
    }
    function hasColorTemp(attrs) {
      var s = supportedModes(attrs);
      if (s) return s.indexOf('color_temp') > -1;
      return attrs.min_mireds != null && attrs.max_mireds != null;
    }
    /* ---- 彩色灯：rgb/hs/xy 模式才显示取色，preset 走 light.turn_on + rgb_color ---- */
    var COLOR_PRESETS = [
      { name: '红', rgb: [255, 56, 56] },
      { name: '橙', rgb: [255, 156, 56] },
      { name: '琥珀', rgb: [255, 255, 56] },
      { name: '黄', rgb: [156, 255, 56] },
      { name: '黄绿', rgb: [56, 255, 56] },
      { name: '绿', rgb: [56, 255, 156] },
      { name: '青绿', rgb: [56, 255, 255] },
      { name: '青', rgb: [56, 156, 255] },
      { name: '天蓝', rgb: [56, 56, 255] },
      { name: '蓝', rgb: [156, 56, 255] },
      { name: '靛蓝', rgb: [255, 56, 255] },
      { name: '紫', rgb: [255, 56, 156] },
      { name: '红浅', rgb: [255, 166, 166] },
      { name: '橙浅', rgb: [255, 210, 166] },
      { name: '琥珀浅', rgb: [255, 255, 166] },
      { name: '黄浅', rgb: [210, 255, 166] },
      { name: '黄绿浅', rgb: [166, 255, 166] },
      { name: '绿浅', rgb: [166, 255, 210] },
      { name: '青绿浅', rgb: [166, 255, 255] },
      { name: '青浅', rgb: [166, 210, 255] },
      { name: '天蓝浅', rgb: [166, 166, 255] },
      { name: '蓝浅', rgb: [210, 166, 255] },
      { name: '靛蓝浅', rgb: [255, 166, 255] },
      { name: '紫浅', rgb: [255, 166, 210] },
      { name: '暖白', rgb: [255, 214, 170] },
      { name: '正白', rgb: [255, 244, 229] },
      { name: '石墨', rgb: [120, 124, 132] }
    ];
  
    function colorModes(attrs) {
      var s = supportedModes(attrs);
      if (!s) return '';
      return s;
    }
  
      function hasColor(attrs) {
    var m = colorModes(attrs);
    if (m) return m.indexOf('hs') > -1 || m.indexOf('rgb') > -1 || m.indexOf('xy') > -1;
    return attrs.hs_color != null || attrs.rgb_color != null;
  }

  function rgbCss(rgb) {
    if (!rgb || rgb.length < 3) return '';
    var out = [];
    for (var i = 0; i < 3; i++) {
      var v = num(rgb[i], 0);
      v = Math.max(0, Math.min(255, Math.round(v)));
      out.push(v);
    }
    return out.join(',');
  }

  function curRgb(attrs) {
    if (attrs.rgb_color) return attrs.rgb_color;
    var hs = attrs.hs_color;
    if (hs && hs.length >= 2) return hsvToRgb(num(hs[0], 0), num(hs[1], 0) / 100, num(attrs.brightness, 255) / 255);
    return null;
  }

  function hsvToRgb(h, s, v) {
    h = ((num(h, 0) % 360) + 360) % 360;
    var c = v * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = v - c;
    var r = 0, g = 0, b = 0;
    if (h < 60) { r = c; g = x; } else if (h < 120) { r = x; g = c; }
    else if (h < 180) { g = c; b = x; } else if (h < 240) { g = x; b = c; }
    else if (h < 300) { r = x; b = c; } else { r = c; b = x; }
    return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)];
  }

  /* 灯效果行：实体支持 effect_list 时列出，当前效果高亮 */
  function effectRow(attrs) {
    var list = attrs.effect_list || [];
    if (!list.length) return '';
    var html = '';
    list.forEach(function (e) {
      html += '<button class="opt' + (attrs.effect === e ? ' on' : '') + '" data-act="effect:' + esc(e) + '">' +
        esc(String(e)) + '</button>';
    });
    return '<div class="ctl-label">效果</div><div class="opts">' + html + '</div>';
  }

  function swRow(attrs) {
    var cur = curRgb(attrs), curCss = cur ? rgbCss(cur) : '';
    var html = '';
    COLOR_PRESETS.forEach(function (p) {
      var css = rgbCss(p.rgb);
      html += '<button class="sw' + (css === curCss ? ' on' : '') + '" data-act="color:' + css + '" title="' + p.name + '" ' +
        'style="background:rgb(' + css + ')"></button>';
    });
    return '<div class="ctl-label">颜色 <b data-role="s-color">' + (curCss ? '自定义' : '未设置') + '</b></div>' +
      '<div class="sw-row">' + html + '</div>';
  }

  function setColor(id, rgbStr) {
    var parts = String(rgbStr || '').split(',');
    if (parts.length < 3) return;
    var rgb = [num(parts[0], 0), num(parts[1], 0), num(parts[2], 0)];
    var attrs = attrsOf(id);
    var data = { entity_id: id, rgb_color: rgb };
    if (attrs.brightness == null) data.brightness = 255;
    actLog('color ' + rgbStr);
    patch(id, 'on', { rgb_color: rgb, hs_color: rgbToHs(rgb) });
    callService('light', 'turn_on', data).then(refreshSheet, function () { toast('设置颜色失败'); });
  }

  function rgbToHs(rgb) {
    var r = num(rgb[0], 0) / 255, g = num(rgb[1], 0) / 255, b = num(rgb[2], 0) / 255;
    var max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
    var h = 0;
    if (d > 0) {
      if (max === r) h = 60 * (((g - b) / d) % 6);
      else if (max === g) h = 60 * ((b - r) / d + 2);
      else h = 60 * ((r - g) / d + 4);
    }
    if (h < 0) h += 360;
    var s = max === 0 ? 0 : d / max * 100;
    return [Math.round(h * 10) / 10, Math.round(s * 10) / 10];
  }

  function tempStep(attrs) {
    var s = num(attrs.target_temp_step, 0.5);
    return s > 0 ? s : 0.5;
  }
  /** climate 的目标温度能力：supported_features 位 1=TARGET_TEMPERATURE，位 2=TARGET_TEMPERATURE_RANGE
   *  没有这些位的空调（如新风、只能开关/换模式的盘管）不该出现温度控件 */
  function climateTempCaps(attrs) {
    var f = attrs.supported_features;
    if (f == null) {
      return {
        single: attrs.temperature != null,
        range: attrs.target_temp_low != null || attrs.target_temp_high != null
      };
    }
    var n = num(f, 0);
    return {
      single: (n & 1) === 1,
      range: (n & 2) === 2 || attrs.target_temp_low != null || attrs.target_temp_high != null
    };
  }

  /** heat_cool 双设定点：HA 用 target_temp_low / target_temp_high */
  function dualTarget(attrs) {
    var caps = climateTempCaps(attrs);
    if (!caps.range) return null;
    var lo = attrs.target_temp_low, hi = attrs.target_temp_high;
    if (lo == null && hi == null) return null;
    return { low: num(lo, 20), high: num(hi, 26) };
  }

  function hasPosition(attrs) {
    var sf = attrs.supported_features;
    if (sf == null) return attrs.current_position != null;
    return (sf & 4) === 4; /* CoverEntityFeature.SET_POSITION */
  }

  function fmtTemp(v) {
    var n = Math.round(num(v, 0) * 2) / 2;
    return n % 1 === 0 ? String(n) : n.toFixed(1);
  }
  /** 状态最后变化的相对时间：门磁/人体感应要说出「多久之前」。 */
  function relSince(id) {
    var e = S.states && S.states[id];
    if (!e || !e.last_changed) return '';
    var t = Date.parse(e.last_changed);
    if (isNaN(t)) return '';
    var s = Math.round((Date.now() - t) / 1000);
    if (s < 0) s = 0;
    if (s < 60) return '刚刚';
    if (s < 3600) return Math.floor(s / 60) + ' 分钟前';
    if (s < 86400) return Math.floor(s / 3600) + ' 小时前';
    return Math.floor(s / 86400) + ' 天前';
  }
  function lightPct(attrs) { return Math.max(1, Math.round(num(attrs.brightness, 255) / 255 * 100)); }

  /* ---------------- 卡片百分比进度条 ----------------
     有些器件天生带一个 0–100 的量（灯的亮度、以后的音量/开合度），卡片上把它画成
     一条进度条，手指直接拖就能改。pctMeta() 是唯一的能力判断入口：有百分比才出条，
     也顺便告诉调用方该往哪个 HA 服务写回。 */
  function pctMeta(tile, attrs) {
    if (!tile) return null;
    var a = attrs || {};
    if (tile.type === 'light' && hasBrightness(a)) {
      return { pct: lightPct(a), domain: 'light', service: 'turn_on', key: 'brightness_pct' };
    }
    return null;
  }
  /** 手指横坐标 → 1..100。贴边就取整到边上；0 不给（0% 等于关灯，会误关）。 */
  function pctFromX(x, left, width) {
    var w = num(width, 0);
    if (!(w > 0)) return null;
    var p = Math.round((num(x, 0) - num(left, 0)) / w * 100);
    if (p < 1) p = 1;
    if (p > 100) p = 100;
    return p;
  }

  /* Chromium 57 的 SVGElement.matches 不可靠（点 svg 图标时 closest 会失效），
     这里用 class 字符串 / getAttribute 手工向上查找。 */
  function hasClass(n, cls) {
    var c = n.getAttribute ? n.getAttribute('class') : null;
    return !!c && (' ' + c + ' ').indexOf(' ' + cls + ' ') > -1;
  }
  function closest(node, cls, attr) {
    while (node && node !== document) {
      if (node.nodeType === 1) {
        if (cls && hasClass(node, cls)) return node;
        if (attr && node.getAttribute && node.getAttribute(attr) != null) return node;
      }
      node = node.parentNode;
    }
    return null;
  }

  function findItem(id) {
    for (var i = 0; i < S.items.length; i++) if (S.items[i].tile.entity === id) return S.items[i];
    return null;
  }
  /* 轻提示；带 action 时右侧出现一个可点的动作（用于「撤销」） */
  var toastUndo = null;
  function toast(text, actText, actFn) {
    el.toast.innerHTML = '';
    var span = document.createElement('span');
    span.textContent = text;
    el.toast.appendChild(span);
    toastUndo = null;
    if (actText) {
      var act = document.createElement('b');
      act.className = 'toast-act';
      act.setAttribute('data-act', 'toast-undo');
      act.textContent = actText;
      el.toast.appendChild(act);
      toastUndo = actFn || null;
    }
    el.toast.className = actText ? 'toast show act' : 'toast show';

    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      el.toast.className = 'toast';
      toastUndo = null;
    }, actText ? Math.max(2, num(prefs().undo, 5)) * 1000 : 2200);
  }

  /* ---------------- 语义 ---------------- */
  /** 设备掉线时 HA 给 unavailable / unknown；不能当成「关」来显示 */
  function isNa(st) { return st === 'unavailable' || st === 'unknown'; }
  /** automation 实体：卡片上的「开/关」其实是「启用/禁用」，点一下也不该是开关语义 */
  function isAuto(tile) { return String(tile.entity || '').indexOf('automation.') === 0; }
  function isOn(tile) {
    var st = stateOf(tile.entity), attrs = attrsOf(tile.entity);
    if (tile.type === 'light' || tile.type === 'switch') return st === 'on';
    if (tile.type === 'climate') return st !== 'off' && st !== 'unavailable';
    if (tile.type === 'cover') return st !== 'closed' && st !== 'unavailable' && num(attrs.current_position, st === 'open' ? 100 : 0) > 0;
    var dc = attrs.device_class;
    if (dc === 'motion' || dc === 'occupancy' || dc === 'smoke' || dc === 'gas') return st === 'on';
    return false;
  }

  function accentFor(tile) {
    var st = stateOf(tile.entity), attrs = attrsOf(tile.entity);
    if (tile.type === 'camera') return '104,190,255';
    if (tile.type === 'light') {
      var rgb = curRgb(attrs);
      if (st === 'on' && rgb && hasColor(attrs)) return rgbCss(rgb);
      return '255,177,64';
    }
    if (tile.type === 'switch') return '86,142,247';
    if (tile.type === 'cover') return '158,140,255';
    if (tile.type === 'media') return '255,110,150';
    if (tile.type === 'tracker') return st === 'home' ? '126,217,87' : '148,158,175';
    if (tile.type === 'climate') {
      if (st === 'heat') return '255,138,101';
      if (st === 'dry') return '120,214,178';
      if (st === 'fan_only') return '150,170,255';
      return '86,199,240';
    }
    var dc = attrs.device_class;
    if (dc === 'temperature') return '255,138,101';
    if (dc === 'humidity') return '79,195,247';
    if (dc === 'motion' || dc === 'occupancy') return '126,217,87';
    if (dc === 'smoke' || dc === 'gas') return '255,96,96';
    return '126,214,255';
  }

  function iconFor(tile) {
    if (tile.entity === '__alarm__') return 'bell';
    /* 用户自定义图标优先（hc.icons：实体 → 图标键）；选了不存在的键就回落到自动识别 */
    var ov = S.icons && S.icons[tile.entity];
    if (ov && ICONS[ov]) return ov;
    var dc = attrsOf(tile.entity).device_class;
    if (tile.type === 'camera') return 'cam';
    if (tile.type === 'light') return 'bulb';
    if (tile.type === 'switch') return 'plug';
    if (tile.type === 'climate') return 'snow';
    if (tile.type === 'cover') return 'curtain';
    if (tile.type === 'media') return 'music';
    if (tile.type === 'tracker') return 'person';
    if (tile.type === 'lock') return 'door';
    if (tile.type === 'button') return 'play';
    if (tile.type === 'number' || tile.type === 'select' || tile.type === 'text') return 'list';
    if (dc === 'temperature') return 'thermo';
    if (dc === 'humidity' || dc === 'moisture') return 'drop';
    if (dc === 'battery') return 'battery';
    if (dc === 'power' || dc === 'current' || dc === 'voltage') return 'bolt';
    if (dc === 'pressure' || dc === 'weight') return 'gauge';
    if (dc === 'illuminance') return 'sun';
    if (dc === 'door') return 'door';
    if (dc === 'window') return 'window';
    if (dc === 'motion' || dc === 'occupancy') return 'motion';
    if (dc === 'smoke' || dc === 'gas' || dc === 'carbon_monoxide') return 'smoke';
    return 'thermo';
  }

  /** 图标块的画法按组件类型分（照 HomeKit / Google Home）：
      meter=仪表（读数 + 块底一根细刻度）、power=动作（方块即电源键）、
      frame=画面（摄像头，画面自己当主角）、scene=一条指令、idle=未布局的占位 */
  function iconMode(tile) {
    if (tile.type === 'camera') return 'frame';
    if (tile.type === 'light' || tile.type === 'switch' || tile.type === 'fan') return 'power';
    if (tile.type === 'scene' || tile.type === 'script') return 'scene';
    if (tile.type === 'sensor' || tile.type === 'binary_sensor' || tile.type === 'climate' || tile.type === 'cover' || tile.type === 'tracker') return 'meter';
    if (tile.type === 'button' || tile.type === 'lock') return 'power';
    if (tile.type === 'media') return 'meter';
    if (tile.type === 'number' || tile.type === 'select' || tile.type === 'text') return 'meter';
    return 'idle';
  }

  /** 块底刻度表示读数深浅：百分比类按 0..100，温度按 5..40°C，照度按 0..1000 lx。
      没有可信区间就返回 NaN（不画刻度，而不是画一根误导人的条）。 */
  function meterLevel(tile, st, attrs) {
    var dc = attrs.device_class, u = attrs.unit_of_measurement || '';
    if (tile.type === 'cover') {
      var p = num(attrs.current_position, st === 'closed' ? 0 : 100);
      return Math.max(0, Math.min(1, p / 100));
    }
    var v = num(st, NaN);
    if (isNaN(v)) return NaN;
    if (dc === 'battery' || dc === 'humidity' || dc === 'moisture' || u === '%') return Math.max(0, Math.min(1, v / 100));
    if (dc === 'temperature') return Math.max(0, Math.min(1, (v - 5) / 35));
    if (tile.type === 'climate') return Math.max(0, Math.min(1, (num(attrs.current_temperature, v) - 5) / 35));
    if (dc === 'illuminance') return Math.max(0, Math.min(1, v / 1000));
    if (dc === 'power') return Math.max(0, Math.min(1, v / 2000));
    return NaN;
  }

  function binarySensor(tile) {
    var dc = attrsOf(tile.entity).device_class;
    return dc === 'motion' || dc === 'occupancy' || dc === 'smoke' || dc === 'gas' ||
      dc === 'door' || dc === 'window' || dc === 'moisture';
  }

  function valHtml(tile, st, attrs) {
    /* 23 闹钟卡：大字就是闹铃时间 */
    if (tile.entity === '__alarm__') {
      var pa = prefs();
      return pa.alarmOn ? timeText(num(pa.alarmTime, 420)) : '已关闭';
    }
    /* 24 天气预报卡：当前温度 */
    if (tile.entity === '__wx__') {
      var ws0 = (window.HCWeather && window.HCWeather.status()) || {};
      return ws0.t == null ? '—' : ws0.t + '<span class="u">°</span>';
    }
    /* 离线：读数位置留一个「—」，状态词由卡片下方 meta 里的「离线」负责，
       否则大数字位置会出现一个跟 meta 重复的「离线」。摄像头除外，它用占位画面。 */
    if (isNa(st) && tile.type !== 'camera') return '—';
    if (tile.type === 'camera') {
      if (isNa(st)) return '离线';
      return CAM_STATE[st] || '待机';
    }
    if (tile.type === 'light') {
      if (isNa(st)) return '离线';
      /* 开/关不写文字：电源钮就是状态；只有亮度这种真数值才显示。
         关灯时也写 0%：亮度条本来就停在最左，数字位空着会让人以为没这个信息。 */
      if (!hasBrightness(attrs)) return '';
      return (st === 'on' ? lightPct(attrs) : 0) + '<span class="u">%</span>';
    }
    if (tile.type === 'switch') {
      if (isNa(st)) return '离线';
      if (isAuto(tile)) return st === 'on' ? '启用' : '禁用';
      /* 同上：开着且有功率才显示数值 */
      return st === 'on' && attrs.power != null ? Math.round(num(attrs.power, 0)) + '<span class="u">W</span>' : '';
    }
    if (tile.type === 'climate') {
      if (isNa(st)) return '离线';
      if (st === 'off') return '';
      var dt = dualTarget(attrs);
      if (dt) return fmtTemp(dt.low) + '–' + fmtTemp(dt.high) + '<span class="u">°C</span>';
      var caps = climateTempCaps(attrs);
      if (!caps.single) return HVAC[st] || st;
      return fmtTemp(attrs.temperature) + '<span class="u">°C</span>';
    }
    if (tile.type === 'cover') {
      if (st === 'unavailable') return '—';
      if (!hasPosition(attrs)) return '';
      return Math.round(num(attrs.current_position, st === 'closed' ? 0 : 100)) + '<span class="u">%</span>';
    }
    if (tile.type === 'button') return '';
    if (tile.type === 'lock') {
      if (isNa(st)) return '—';
      return st === 'locked' ? '已锁' : (st === 'unlocking' || st === 'locking' ? '动作中' : '未锁');
    }
    if (tile.type === 'media') {
      if (isNa(st)) return '离线';
      return MEDIA_STATE[st] || st;
    }
    if (tile.type === 'number' || tile.type === 'select' || tile.type === 'text') {
      if (isNa(st)) return '—';
      var uv = (attrs && attrs.unit_of_measurement) || '';
      return esc(String(st)) + (uv ? '<span class="u">' + esc(uv) + '</span>' : '');
    }
    if (st === 'unavailable') return '—';
    if (binarySensor(tile)) {
      var dc = attrs.device_class;
      if (dc === 'motion' || dc === 'occupancy') return st === 'on' ? '有人' : '无人';
      if (dc === 'smoke' || dc === 'gas') return st === 'on' ? '报警' : '正常';
      if (dc === 'moisture') return st === 'on' ? '漏水' : '干燥';
      if (dc === 'door' || dc === 'window') return st === 'on' ? '开着' : '关着';
      return st === 'on' ? '触发' : '正常';
    }
    if (tile.type === 'tracker') return st === 'home' ? '在家' : (st === 'not_home' ? '离家' : String(st));
    if (String(tile.entity).split('.')[0] === 'binary_sensor') return st === 'on' ? '开' : '关';
    return String(st) + (attrs.unit_of_measurement ? '<span class="u">' + esc(attrs.unit_of_measurement) + '</span>' : '');
  }

  /** 选择卡卡面挡位圆点：≤6 选项直接在卡上画圆点，点哪个切哪个（长按仍开弹层） */
  function selDotsHtml(tile, st, attrs) {
    if (tile.type !== 'select' || isNa(st)) return null;
    var opts = (attrs && attrs.options) || [];
    if (!opts.length || opts.length > 6) return null;
    /* 卡面挡位小圆环：SVG 扇区（老 WebView 画不出内联盒子但能画 SVG），
       当前挡实心高亮，点扇区直切；字形方案太丑弃用 */
    var cur = String(st), n = opts.length, step = 360 / n;
    var pad = Math.min(6, step * 0.15);
    var out = '<svg viewBox="0 0 100 100" class="ringMini">';
    for (var i = 0; i < n; i++) {
      var a0 = (i * step + pad - 90) * Math.PI / 180;
      var a1 = ((i + 1) * step - pad - 90) * Math.PI / 180;
      var large = (a1 - a0) > Math.PI ? 1 : 0;
      var d = 'M' + (50 + 46 * Math.cos(a0)).toFixed(1) + ' ' + (50 + 46 * Math.sin(a0)).toFixed(1) +
        ' A46 46 0 ' + large + ' 1 ' + (50 + 46 * Math.cos(a1)).toFixed(1) + ' ' + (50 + 46 * Math.sin(a1)).toFixed(1) +
        ' L' + (50 + 28 * Math.cos(a1)).toFixed(1) + ' ' + (50 + 28 * Math.sin(a1)).toFixed(1) +
        ' A28 28 0 ' + large + ' 0 ' + (50 + 28 * Math.cos(a0)).toFixed(1) + ' ' + (50 + 28 * Math.sin(a0)).toFixed(1) + ' Z';
      out += '<path class="mseg' + (String(opts[i]) === cur ? ' on' : '') + '" d="' + d + '" data-act="sel:' + esc(opts[i]) + '"></path>';
    }
    return out + '</svg>';
  }

  /** 小卡读数：选择卡的当前选项可能很长（「有线和无线开关」），截断免得撑破排版 */
  function tinyRead(tile, st, attrs) {
    if (tile.type === 'select' && !isNa(st)) {
      var s = String(st);
      if (s.length > 5) return esc(s.slice(0, 5)) + '…';
    }
    return valHtml(tile, st, attrs);
  }

  function valClass(tile, st) {
    if (tile.type === 'light' || tile.type === 'switch') return st === 'on' ? 't-val lit' : 't-val muted';
    if (tile.type === 'media') return st === 'playing' || st === 'on' ? 't-val lit' : 't-val muted';
    if (tile.type === 'tracker') return st === 'home' ? 't-val small lit' : 't-val small muted';
    if (tile.type === 'climate') return st === 'off' ? 't-val muted' : 't-val lit';
    if (tile.type === 'cover') return 't-val small';
    if (binarySensor(tile)) return st === 'on' ? 't-val small lit' : 't-val small muted';
    /* 温湿度越界：读数标红（17 阈值告警） */
    if (thresholdWarn(tile, st, attrsOf(tile.entity))) return 't-val warn';
    return 't-val';
  }

  /* 同设备配对（25 能耗统计）：按 HA 设备注册表的 dev_id 找同设备的兄弟实体，
     取指定 device_class 的那颗（功率↔电量互相补全副行） */
  function pairedDev(tile, dcWanted) {
    var did = tile.dev_id;
    if (!did) return null;
    var list = S.allTiles || [];
    for (var i = 0; i < list.length; i++) {
      var t = list[i];
      if (!t || t.entity === tile.entity || t.dev_id !== did) continue;
      if (String(t.entity).split('.')[0] !== 'sensor') continue;
      var e = S.states[t.entity];
      var a = (e && e.attributes) || {};
      if (a.device_class === dcWanted) return e;
    }
    return null;
  }

  /* 阈值告警：温湿度超出舒适区就标红并写状态词（17 项，无配置 UI 的启发式版） */
  function thresholdWarn(tile, st, attrs) {
    if (isNa(st)) return '';
    var dc = attrs.device_class;
    var v = parseFloat(st);
    if (isNaN(v)) return '';
    if (dc === 'temperature') {
      if (v < 16) return '偏冷';
      if (v > 28) return '偏热';
    }
    if (dc === 'humidity') {
      if (v < 30) return '干燥';
      if (v > 70) return '潮湿';
    }
    return '';
  }

  function subText(tile, st, attrs) {
    /* 23 闹钟卡 */
    if (tile.entity === '__alarm__') return prefs().alarmOn ? '每天重复 · 点按改时间' : '点按开启并设时间';
    /* 24 天气预报卡：天况 + 地点 */
    if (tile.entity === '__wx__') {
      var ws1 = (window.HCWeather && window.HCWeather.status()) || {};
      return (ws1.text || '') + (ws1.place ? ' · ' + ws1.place : '');
    }
    if (isNa(st)) return '离线';
    if (isAuto(tile)) return '点按触发';
    if (tile.type === 'camera') return '摄像头 · ' + (CAM_STATE[st] || st);
    /* 灯的模式名（夜灯/流光…）写在名字下面；没有模式就留空，条本身就是状态 */
    if (tile.type === 'light') return st === 'on' && attrs.effect ? String(attrs.effect) : '';
    if (tile.type === 'switch') {
      if (st !== 'on') return st === 'unavailable' ? '离线' : '';
      /* 照米家：开着的开关在名字下面写一个「开」；有功率就写功率 */
      return attrs.power != null ? '功率 ' + Math.round(num(attrs.power, 0)) + ' W' : '开';
    }
    if (tile.type === 'climate') {
      if (st === 'off') return '';
      var cur = attrs.current_temperature;
      var info = (HVAC[st] || st);
      if (attrs.fan_mode) {
        var fname = String(FAN_NAME[attrs.fan_mode] || attrs.fan_mode);
        /* 实体风速名自带「风」字（如「低风」）就不再加「风速」前缀 */
        info += (fname.indexOf('风') >= 0 ? ' · ' : ' · 风速') + fname;
      }
      if (attrs.swing_mode && attrs.swing_mode !== 'off') info += ' · 摆风';
      if (cur != null) info += ' · 室温 ' + num(cur, 0).toFixed(1) + '°';
      return info;
    }
    if (tile.type === 'cover') {
      return (COVER_STATE[st] || st) + (attrs.current_position != null ? ' · ' + Math.round(num(attrs.current_position, 0)) + '%' : '');
    }
    if (tile.type === 'media') return attrs.media_title ? String(attrs.media_title) : '';
    /* 人员追踪：在家/离家 + 多久之前（和门磁/人体同一读法） */
    if (tile.type === 'tracker') {
      var tw = st === 'home' ? '已在家' : '离家';
      var ts = relSince(tile.entity);
      return ts ? tw + ' · ' + ts : tw;
    }
    var dc = attrs.device_class;
    /* 门磁/人体这类二元传感器：状态词 + 多久之前变的 */
    if (binarySensor(tile)) {
      var bword;
      if (dc === 'motion' || dc === 'occupancy') bword = st === 'on' ? '有人' : '无人';
      else if (dc === 'door' || dc === 'window') bword = st === 'on' ? '开着' : '关着';
      else if (dc === 'moisture') bword = st === 'on' ? '漏水' : '干燥';
      else bword = st === 'on' ? '触发' : '正常';
      var since = relSince(tile.entity);
      return since ? bword + ' · ' + since : bword;
    }
    /* 温湿度：越界时把告警词顶掉「温度传感器」这种废话（17） */
    if (dc === 'temperature' || dc === 'humidity') {
      var tw = thresholdWarn(tile, st, attrs);
      if (tw) return tw;
      return dc === 'temperature' ? '温度传感器' : '湿度传感器';
    }
    /* 能耗统计（25）：功率卡带同设备累计电量，电量卡带实时功率 */
    if (dc === 'power') {
      var pe = pairedDev(tile, 'energy');
      if (pe && !isNa(pe.state)) return '累计 ' + num(pe.state, 0).toFixed(1) + ' kWh';
    }
    if (dc === 'energy') {
      var pp = pairedDev(tile, 'power');
      if (pp && !isNa(pp.state)) return '实时 ' + Math.round(num(pp.state, 0)) + ' W';
    }
    if (dc === 'motion' || dc === 'occupancy') return '人体感应';
    if (dc === 'smoke') return '烟雾报警';
    if (dc === 'moisture') return '水浸感应';
    return '传感器';
  }

  /* ---------------- 卡片 ---------------- */
  /* 百分比进度条骨架：t-fill 是裁剪层（把填充裁成轨道圆角，满格也不露直角），
     i = 已填充部分，b = 拖动钮。位置都读 CSS 变量 --pct，
     JS 只改一个值（setBarPct），比同时改 width/left 两处省一次样式计算。 */
  function barHtml() {
    return '<div class="t-bar" data-role="pbar" data-pct="0">' +
      '<span class="t-fill"><i data-role="bar"></i></span><b class="t-knob"></b></div>';
  }

  /** 进度条画到某个百分比。拖动中每帧都会调用，值没变就不写 DOM。
   *  圆钮中心在 [r, w-r] 之间移动（r = 钮半径），拉到 0% / 100% 时钮的外沿
   *  正好贴住轨道两端；填充右端就是钮中心，圆头由白色圆钮自己充。
   *  用像素算而不是纯 CSS 百分比：百分比会让 100% 时钮有一半探出轨道。 */
  function setBarPct(bar, pct) {
    if (!bar) return;
    var p = num(pct, 0);
    if (p < 0) p = 0;
    if (p > 100) p = 100;
    var w = bar.clientWidth || 0;
    var same = bar.getAttribute('data-pct') === String(p) && bar.getAttribute('data-bw') === String(w);
    if (same) return;
    bar.setAttribute('data-pct', String(p));
    bar.setAttribute('data-bw', String(w));
    bar.style.setProperty('--pct', p + '%');
    var knob = bar.querySelector('.t-knob');
    var fill = bar.querySelector('.t-fill i');
    if (knob && fill && w > 6) {
      var r = (knob.offsetWidth || 22) / 2;
      var x = r + (w - 2 * r) * p / 100;
      knob.style.left = x + 'px';
      fill.style.width = x + 'px';
    } else {
      if (knob) knob.style.left = '';
      if (fill) fill.style.width = '';
    }
  }

  /* 图标块：两态同一套画法（编辑态只是不再能直接点开灯，外观不变） */
  function icoWrap(tile, mode, editing) {
    return '<div class="t-ico-wrap"' + (!editing && mode === 'power' && powerable(tile) ? ' data-act="toggle"' : '') + '>' +
      '<div class="t-icon" data-role="ico" data-icon="' + esc(iconFor(tile)) + '">' + svg(iconFor(tile)) +
      (mode === 'meter' ? '<i><b></b></i>' : '') + '</div></div>';
  }

  /* 卡面迷你弧环几何：270° 开口，frac 定 knob 角 */
  function arcGeom(frac) {
    var a0 = 135, a1 = 405;
    var av = a0 + (a1 - a0) * frac;
    function pol(deg, r) {
      return [(50 + r * Math.cos(deg * Math.PI / 180)).toFixed(1),
        (50 + r * Math.sin(deg * Math.PI / 180)).toFixed(1)];
    }
    var p0 = pol(a0, 38), pv = pol(av, 38);
    return {
      d: 'M' + p0[0] + ' ' + p0[1] + ' A38 38 0 ' + ((av - a0) > 180 ? 1 : 0) + ' 1 ' + pv[0] + ' ' + pv[1],
      cx: pv[0], cy: pv[1]
    };
  }

  function paintArcCard(node, tile, st, attrs) {
    var tgt = num(attrs.temperature, NaN);
    var lo = num(attrs.min_temp, 16), hi = num(attrs.max_temp, 32);
    var frac = isNaN(tgt) ? 0 : Math.max(0, Math.min(1, (tgt - lo) / Math.max(0.5, hi - lo)));
    var g = arcGeom(frac);
    var v = tileChild(node, '[data-role="carcv"]');
    if (v) { v.setAttribute('d', g.d); v.style.display = frac > 0.005 ? '' : 'none'; }
    var k = tileChild(node, '[data-role="cark"]');
    if (k) { k.setAttribute('cx', g.cx); k.setAttribute('cy', g.cy); }
    var m = tileChild(node, '[data-role="carcm"]');
    if (m) m.textContent = (st === 'off' || st === 'unavailable') ? '关' : (HVAC[st] || st);
  }

  function midHtml(tile, size) {
    /* 23 闹钟卡：一行说明 */
    if (tile.entity === '__alarm__') {
      return '<div class="t-val" data-role="val"></div><div class="cfg-desc" style="padding:10px 2px">到点在本面板弹提醒；设置页可开关/改时间</div>';
    }
    /* 24 天气预报卡：三天逐日行 */
    if (tile.entity === '__wx__') {
      var wxs = (window.HCWeather && window.HCWeather.status()) || {};
      var wdays = (window.HCWeather && window.HCWeather.days()) || [];
      var dh = '';
      var WN = ['今天', '明天', '后天'];
      wdays.slice(0, 3).forEach(function (d, i) {
        dh += '<div class="wx-day"><span>' + (WN[i] || '') + '</span>' + svg(d.icon || 'cloud') +
          '<b>' + (d.lo == null ? '-' : d.lo) + '°/' + (d.hi == null ? '-' : d.hi) + '°</b></div>';
      });
      return '<div class="wx-days">' + (dh || '<div class="cfg-desc">暂无预报数据</div>') + '</div>';
    }
    /* 卡面委托给卡片插件（随包 js/plugins/*.js 或市场安装的）；没注册退回裸数值 */
    var d = HC.find(tile, size);
    if (d && d.mid) return d.mid(tile, attrsOf(tile.entity));
    return '<div class="t-val" data-role="val"></div>';
  }

  /* 摄像头快照：HA 的 camera 实体带 entity_picture（已签名的 /api/camera_proxy/...），
     没有就自己拼 http base + /api/camera_proxy/<id>?token=<长期令牌>。
     注意：<img> 不能带 Authorization 头，所以必须用 URL 里的令牌。 */
  /* HA 的 http 基址与令牌：改配置会重载面板，所以算一次就够（原来每块摄像头卡片每 8 秒
     都重读一遍 localStorage + normalizeToken + encodeURIComponent） */
  var camAuth = null;
  function camAuthOf() {
    if (!camAuth) {
      var ha = S.ha || readHaFile() || {};
      camAuth = {
        base: haHttpBase(ha.url || (cfg.ha && cfg.ha.url) || ''),
        token: encodeURIComponent(normalizeToken(ha.token || (cfg.ha && cfg.ha.token) || ''))
      };
    }
    return camAuth;
  }

  function camSrc(id) {
    var attrs = attrsOf(id);
    var a = camAuthOf();
    var pic = attrs && attrs.entity_picture;
    if (pic) {
      pic = String(pic);
      if (pic.indexOf('http') === 0 || pic.indexOf('data:') === 0) return pic;
      return a.base + pic;
    }
    if (!a.base) return '';
    return a.base + '/api/camera_proxy/' + encodeURIComponent(id) + '?token=' + a.token;
  }

  /* 实时画面：go2rtc（或任意 MJPEG 源）。
     Chromium 57 不能跑 WebRTC/HLS，但能直接 <img> 播 multipart/x-mixed-replace 的 MJPEG。
     源地址在 panel/js/config.js 的 camStream 里按实体配；没配就走快照。 */
  function camLiveUrl(id) {
    var m = (cfg && cfg.camStream) || {};
    if (m[id]) return String(m[id]);
    var attrs = attrsOf(id) || {};
    if (attrs.mjpeg_url) return String(attrs.mjpeg_url);
    return '';
  }

  function camStamp(src) {
    if (!src) return '';
    if (src.indexOf('data:') === 0) return src;   /* 内联图片不能再加查询串 */
    return src + (src.indexOf('?') >= 0 ? '&' : '?') + 't=' + (new Date().getTime());
  }

  /* 卡片缩略图：8 秒刷新一次（只在真实模式下有后端可拉） */
  /* 缩略图节点缓存：每 8 秒一次的 camPaint 不再 querySelectorAll 扫网格；
     网格重建（renderGrid 换 sig）时置空重建 */
  var camNodes = null;
  function camPaint() {
    if (!el.grid || !el.grid.querySelectorAll) return;
    /* 暗屏遮罩态下缩略图看不见：整夜每 8 秒下载 + 解码全是白做（这台板子稳态最大的网络开销） */
    if (S.dimOn) return;
    /* 设置页/弹层打开时网格整块 visibility:hidden，刷新缩略图只会白下载、白解码 */
    if (document.body && document.body.className.indexOf('sheet-open') > -1) return;
    if (!camNodes) camNodes = el.grid.querySelectorAll('.cam-thumb');
    var nodes = camNodes;
    for (var i = 0; i < nodes.length; i++) {
      var box = nodes[i];
      var id = box.getAttribute('data-cam');
      var node = box.getElementsByTagName('img')[0];
      if (!node) {
        node = document.createElement('img');
        node.className = 'cam-img';
        node.alt = '';
        node.onerror = function () { this.parentNode.className = 'cam-thumb dead'; };
        node.onload = function () { this.parentNode.className = 'cam-thumb'; };
        box.appendChild(node);
      }
      var live = camLiveUrl(id);
      if (live) {
        box.className = 'cam-thumb live';
        if (node.getAttribute('data-live') !== live) {
          node.setAttribute('data-live', live);
          node.src = live;                 /* MJPEG 不需要破缓存时间戳 */
        }
      } else {
        box.className = 'cam-thumb';
        node.removeAttribute('data-live');
        var src = camStamp(camSrc(id));
        if (src) node.src = src;
      }
    }
  }

  /* 卡片右侧迷你历史曲线：每张卡只拉一次（5 分钟内复用缓存），
     走 backend.restHistory（真机是 /api/history/period，模拟器造正弦波）。
     用 innerHTML 拼 <svg> 而不是 SVG DOM API —— 这台 WebView 的 SVGElement
     没有 matches/classList，走属性判断最稳。 */
  var SPARK_HOURS = 6;          /* 卡片里只关心最近 6 小时 */
  var SPARK_TTL = 5 * 60 * 1000;
  var SPARK_W = 96;
  var SPARK_H = 34;
  var SPARK_PAD = 3;

  function sparkSvg(list) {
    var r = historyPoints(list, SPARK_W, SPARK_H, SPARK_PAD);
    if (!r.points) return '';
    var base = SPARK_H - SPARK_PAD;
    var x0 = SPARK_PAD;
    var x1 = SPARK_W - SPARK_PAD;
    return '<svg class="t-spark-svg" viewBox="0 0 ' + SPARK_W + ' ' + SPARK_H + '" preserveAspectRatio="none">' +
      '<polygon class="t-spark-area" points="' + r.points + ' ' + x1 + ',' + base + ' ' + x0 + ',' + base + '"/>' +
      '<polyline class="t-spark-line" points="' + r.points + '"/>' +
      '</svg>';
  }

  function sparkPaint() {
    if (!el.grid || !el.grid.querySelectorAll) return;
    /* 暗屏时曲线看不见，历史请求整夜白发 */
    if (S.dimOn) return;
    /* 同上：隐藏网格时不必每 20 秒给每张卡发一次历史请求 */
    if (document.body && document.body.className.indexOf('sheet-open') > -1) return;
    S.sparkCache = S.sparkCache || {};
    S.sparkBusy = S.sparkBusy || {};
    /* 一轮最多发两条历史请求：一次 20 张卡并发打满桥的线程池，老板子上会卡 UI */
    var inflight = 0;
    for (var bk in S.sparkBusy) if (S.sparkBusy[bk]) inflight++;
    var nodes = el.grid.querySelectorAll('.t-spark');
    for (var i = 0; i < nodes.length; i++) {
      var box = nodes[i];
      var id = box.getAttribute('data-spark');
      if (!id) continue;
      /* 隐藏的（非数值型/不可用）不拉历史，省得给每张卡都发一次请求 */
      if (box.className && box.className.indexOf('none') >= 0) continue;
      var now = new Date().getTime();
      var hh = (S.sparkHours && S.sparkHours[id]) || SPARK_HOURS;
      var c = S.sparkCache[id];
      if (c && c.hours === hh && now - c.at < SPARK_TTL) {
        if (box.getAttribute('data-h') !== c.html) {
          box.setAttribute('data-h', c.html);
          box.innerHTML = c.html;
          box.className = c.html ? 't-spark' : 't-spark none';
        }
        continue;
      }
      if (S.sparkBusy[id]) continue;
      if (!S.backend || !S.backend.restHistory) continue;
      if (inflight >= 2) continue;      /* 本轮并发上限，剩下的下一轮（20 秒后）再拉 */
      inflight++;
      S.sparkBusy[id] = 1;
      (function (sid, hours) {
        S.backend.restHistory(sid, hours, function (list) {
          var html = sparkSvg(list);
          S.sparkCache[sid] = { at: new Date().getTime(), html: html, hours: hours };
          S.sparkBusy[sid] = 0;
          sparkDraw(sid, html);
        }, function () {
          S.sparkBusy[sid] = 0;
          S.sparkCache[sid] = { at: new Date().getTime(), html: '', hours: hours };
          sparkDraw(sid, '');
        });
      })(id, hh);
    }
  }

  /* 回调到达时按 id 直接找节点：旧实现每次都 querySelectorAll 扫一遍网格再比属性。
     节点表由 sparkPaint/renderGrid 重建（网格重建后旧节点没了，下次再扫一次）。 */
  var sparkNodes = null;
  function sparkDraw(id, html) {
    if (!sparkNodes) {
      sparkNodes = {};
      if (el.grid && el.grid.querySelectorAll) {
        var nodes = el.grid.querySelectorAll('.t-spark');
        for (var i = 0; i < nodes.length; i++) {
          var sid = nodes[i].getAttribute('data-spark');
          if (sid) sparkNodes[sid] = nodes[i];
        }
      }
    }
    var box = sparkNodes[id];
    if (!box || !box.parentNode) { sparkNodes = null; return; }
    if (box.getAttribute('data-h') === html) return;
    box.setAttribute('data-h', html);
    box.innerHTML = html;
    box.className = html ? 't-spark' : 't-spark none';
  }

  function camPaintBig() {
    var img = el.sheetInner && el.sheetInner.querySelector ? el.sheetInner.querySelector('.cam-big') : null;
    if (!img) return;
    var id = S.sheetEntity;
    if (!id) return;
    img.src = camStamp(camSrc(id));
  }

  function camBigLoop(on) {
    clearInterval(S.camBigTimer);
    S.camBigTimer = null;
    if (on) S.camBigTimer = setInterval(camPaintBig, 1200);
  }

  /** 卡片类名：tileHtml 与 updateTile 共用同一套拼法（原来两处各写一遍，改一处就会漏另一处） */
  function tileClass(tile, o) {
    var span = o.span, rows = o.rows;
    var tiny = span === 1 && rows === 1;
    var half = rows < 1;
    var cls = 'tile type-' + tile.type + ' mode-' + iconMode(tile) + (o.na ? ' na' : '') +
      (tiny ? ' tiny' : '') + (half ? ' half' : '') +
      (o.notAdded ? ' not-added' : '') + (o.on ? ' on' : '') +
      (span > 1 ? ' span-' + span : '') + (rows > 1 ? ' rows-' + rows : '');
    if (o.selected) cls += ' selected';
    if (o.picked) cls += ' picked';
    /* 空调模式语义 class：制冷/制热/除湿/送风各一种色，状态推送重排时自动跟随 */
    if (tile.type === 'climate') {
      var mst = stateOf(tile.entity);
      if (mst && mst !== 'unavailable' && mst !== 'unknown') cls += ' climate-' + mst;
    }
    return cls;
  }

  function tileHtml(item) {
    var tile = item.tile;
    var span = cardSpan(tile.entity, num(prefs().cols, 4), tile);
    /* 行跨度不再是编辑态专属：默认尺寸也会让摄像头/温湿度计占两行 */
    var rows = cellRows(tile);
    var notAdded = S.editing && !cardVisible(tile.entity);
    /* 批量选择时不做拉伸：整张卡都要能点（否则 88px 的拉伸角区把小球卡吃掉大半） */
    var grabbable = S.editing && !notAdded && !S.bulk;
    var mode = iconMode(tile);
    /* 1×1 用哪套模板只跟尺寸有关，跟编辑态无关：进编辑只多一圈虚线框（不再显示「1× · 半高」
       角标——拉伸角本来就把卡片实时改大小，尺寸弹层也有当前尺寸，角标只是噪音），
       图标/圆钮必须和平时一模一样，否则看起来像两套 UI */
    var tiny = span === 1 && rows === 1;
    /* 半高卡（1×½）：一行只放得下「图标 + 名称」（读数卡再加一个值），像一条列表项 */
    var half = rows < 1;
    var cls = tileClass(tile, { span: span, rows: rows, na: isNa(stateOf(tile.entity)), notAdded: notAdded });
    var grip = grabbable ? '<div class="t-grip" data-grip="' + esc(tile.entity) + '"></div>' : '';
    /* 编辑态工具条只剩「+ 添加」（没加入的卡）；已加入的卡不再挂任何东西 */
    var tools = S.editing && notAdded
      ? '<div class="t-tools">' +
          '<button class="t-tool t-add" data-act="card-add">+ 添加</button>' +
        '</div>'
      : '';
    /* 整卡钩子：插件返回整个卡体（小米式卡片：作者自由排样式），
       核心只包外框（尺寸类、data-entity、编辑工具、拖把手） */
    var defH = HC.find(tile, { span: span, rows: rows });
    /* 插件整卡钩子可以弃权（半高列表行这类宿主模板）：返回空就落回宿主默认排版 */
    var bodyH = defH && defH.html
      ? defH.html(tile, stateOf(tile.entity), attrsOf(tile.entity),
        { span: span, rows: rows, tiny: tiny, half: half, editing: !!S.editing })
      : '';
    if (bodyH) {
      /* 手机桌面式归一：卡面只放图形，名字由宿主统一渲染在卡片外下方（插件不再自排名字） */
      return '<div class="' + cls + ' ext" data-entity="' + esc(tile.entity) + '"' +
        (span > 1 ? ' data-span="' + span + '"' : '') + (rows > 1 ? ' data-rows="' + rows + '"' : '') + '>' +
        '<div class="t-surf">' + bodyH + '</div>' +
        '<div class="t-label" data-role="cardname">' + esc(displayName(tile)) + '</div>' +
        tools + grip + '</div>';
    }
    /* 半高卡：图标 + 名称，读数卡再带一个值（够不着圆钮/大字的排版） */
    if (half) {
      var stH = stateOf(tile.entity), attrsH = attrsOf(tile.entity);
      /* 半高卡右侧的小读数：真数值（传感器/温湿度/空调）以及灯亮度、开关功率。
         灯和开关的 valHtml 在「开着且真有数值」时才吐内容，所以关着时右边是空的，不占位 */
      var readHalf = isNumberSensor(tile, attrsH) || binarySensor(tile) ||
        tile.type === 'light' || tile.type === 'switch' ||
        tile.type === 'climate' || tile.type === 'weather' ||
        tile.type === 'select' || tile.type === 'number' || tile.type === 'media' || tile.type === 'tracker';
      var valHalf = readHalf
        ? '<span class="t-hval' + (isNa(stH) ? ' muted' : '') + '" data-role="hval">' + tinyRead(tile, stH, attrsH) + '</span>'
        : '';
      return '<div class="' + cls + '" data-entity="' + esc(tile.entity) + '">' +
        '<span class="t-mini" data-role="ico" data-icon="' + esc(iconFor(tile)) + '">' + svg(iconFor(tile)) + '</span>' +
        '<span class="t-hname" data-role="cardname">' + esc(displayName(tile)) + '</span>' +
        valHalf + tools + grip + '</div>';
    }
    /* 1×1 只有两种读法（照用户手绘）：
       控制类 = 一个圆钮放在正中（图标就是可以按的东西），下面一行「状态 · 名称」；
       传感类 = 大字读数 + 单位放在正中，下面一行只有名称。 */
    if (tiny) {
      var stT = stateOf(tile.entity), attrsT = attrsOf(tile.entity);
      /* 读数和控制是两种卡：能读出可信数字的（传感器/空调/天气）用大字读数卡，
         其余（灯、开关、窗帘、摄像头、场景）用控制卡——圆钮就是可以按的东西。 */
      /* 选择/数字/音箱也是「读数卡」：当前挡位/数值/播放状态就是它的状态，圆钮颜色表达不了 */
      var tplOv = (editState().templates || {})[tile.entity];
      var readTiny = tplOv ? (tplOv === 'read') :
        (isNumberSensor(tile, attrsT) || binarySensor(tile) || tile.type === 'climate' || tile.type === 'weather' ||
        tile.type === 'select' || tile.type === 'number' || tile.type === 'media' || tile.type === 'tracker');
      /* 控制卡只写名称：圆钮的颜色就是状态，不需要再写一个「开」 */
      var line = '<div class="t-line' + (readTiny ? ' t-line-c' : '') + '" data-role="cardname">' + esc(displayName(tile)) + '</div>';
      var core = readTiny
        ? '<div class="t-core"><div class="t-big' + (isNa(stT) ? ' muted' : '') + '" data-role="val">' + tinyRead(tile, stT, attrsT) + '</div></div>' + line
        : '<div class="t-core"><div class="t-round" data-role="ico" data-icon="' + esc(iconFor(tile)) + '">' + svg(iconFor(tile)) + '</div></div>' + line;
      return '<div class="' + cls + '" data-entity="' + esc(tile.entity) + '">' + core + tools + grip + '</div>';
    }
    return '<div class="' + cls + '" data-entity="' + esc(tile.entity) + '"' +
      (span > 1 ? ' data-span="' + span + '"' : '') + (rows > 1 ? ' data-rows="' + rows + '"' : '') + '>' +
      /* HA 参考版式：表卡（meter）图标素色靠右上、名称居左；控制类照米家左图标右电源钮 */
      '<div class="tile-head">' +
      (mode === 'meter'
        ? '<div class="t-id"><div class="t-name">' + esc(displayName(tile)) + '</div>' +
          '<div class="t-sub" data-role="sub"></div></div>' + icoWrap(tile, mode, S.editing)
        : icoWrap(tile, mode, S.editing) +
          '<div class="t-id"><div class="t-name">' + esc(displayName(tile)) + '</div>' +
          '<div class="t-sub" data-role="sub"></div></div>' +
          (S.editing || !powerable(tile)
            ? ''
            : '<button class="t-power" data-act="toggle" title="开关">' + svg('power') + '</button>')) +
      '</div>' +
      tools +
      '<div class="tile-mid">' + midHtml(tile, { span: span, rows: rows }) + '</div>' +
      grip +
      '</div>';
  }

  /* 每张卡的子节点引用缓存：状态推送每秒多次，updateTile 每次要查 8 个 data-role，
     查一次缓存到 node.__c，之后直接命中。renderGrid 重建 innerHTML 会换新节点，缓存随之重建。 */
  function tileChild(node, sel) {
    var c = node.__c || (node.__c = {});
    var v = c[sel];
    if (v === undefined) v = c[sel] = node.querySelector(sel);
    return v;
  }

  /** 图标与刻度：只在真的变了才写 DOM（每 6 秒一次的状态推送不该反复重建节点） */
  function paintTileIcon(ico, tile, st, attrs, tiny, half) {
    var icoName = iconFor(tile);
    if (ico.getAttribute('data-icon') !== icoName) {
      ico.setAttribute('data-icon', icoName);
      /* 仪表模式的块底有一根细刻度，重建字形时要一起补回来（1×1 圆钮和半高条里没有刻度） */
      ico.innerHTML = svg(icoName) + (iconMode(tile) === 'meter' && !tiny && !half ? '<i><b></b></i>' : '');
    }
    /* 刻度表示读数深浅：只在数值真的动了才写 style，不每推送都写 */
    var lvl = (tiny || half) ? NaN : meterLevel(tile, st, attrs);
    var lvStr = isNaN(lvl) ? '0%' : Math.round(lvl * 100) + '%';
    if (ico.getAttribute('data-lvl') !== lvStr) {
      ico.setAttribute('data-lvl', lvStr);
      ico.style.setProperty('--lvl', lvStr);
    }
    /* 没有可信区间（门磁、人体感应、PM2.5 这类）就把刻度整根藏掉：
       一根空槽会让人以为读数坏了 */
    var meterBar = ico.querySelector('i');
    var md = isNaN(lvl) ? 'none' : '';
    if (meterBar && meterBar.style.display !== md) meterBar.style.display = md;
  }

  /** 读数节点（大字 val / 半高 hval）：只在类名或内容真的变了才写 DOM */
  function paintReadout(el, cls, html) {
    if (el.className !== cls) el.className = cls;
    if (el.innerHTML !== html) {
      el.innerHTML = html;
      /* 读数变了弹一下：传感器/亮度推送时让人看见数字动了 */
      el.classList.remove('pop');
      void el.offsetWidth;
      el.classList.add('pop');
      (function (n) { setTimeout(function () { n.classList.remove('pop'); }, 280); })(el);
    }
  }

  /** 百分比进度条：关着就画到 0（但条还在，点一下就能把灯调亮）。
      正在被手指拖的那一条不跟服务器回包走，否则拖到一半会被拉回去。
      不支持调光的灯（onoff）把条藏掉——骨架是渲染时就画好的，所以这里只切显隐。 */
  function paintTileBar(pbar, tile, st, attrs) {
    var pm = pctMeta(tile, attrs);
    if (!pm) {
      if (pbar.style.display !== 'none') pbar.style.display = 'none';
      return;
    }
    if (pbar.style.display === 'none') pbar.style.display = '';
    /* 拖动中：按实体判断（DOM 可能已被重建）
       刚松手 1.2s 内：HA 会把 brightness 的过渡中间值一条条推回来，
       照画就会出现「松手后自己往回弹」，所以给一个静默窗口。
       但关灯不算「中间值」——灯都关了，条必须立刻画到 0。 */
    var dragNow = S.pctDrag && S.pctDrag.entity === tile.entity;
    var holding = S.pctHold && S.pctHold.entity === tile.entity && Date.now() < S.pctHold.until;
    /* 0.7.109：HA 已经到目标（差 ≤3%）就提前放行，不等窗口走完 */
    if (holding && S.pctHold.target != null && Math.abs(pm.pct - S.pctHold.target) <= 3) holding = false;
    if (!dragNow && (st !== 'on' || !holding)) setBarPct(pbar, st === 'on' ? pm.pct : 0);
  }

  /** 传感器曲线：只有数值型传感器才显示，第一次露出来时立刻补画 */
  function paintTileSpark(spk, tile, st, attrs) {
    var wantSpark = isNumberSensor(tile, attrs) && !isNa(st);
    var scls = wantSpark ? 't-spark' : 't-spark none';
    if (spk.className !== scls) spk.className = scls;
    if (wantSpark && !spk.getAttribute('data-h')) setTimeout(sparkPaint, 30);
  }

  /** 名称下面那行「房间 · 状态」；单房间视图里 item.room 为空，就只留状态 */
  function paintTileSub(sub, tile, st, attrs, room) {
    var stxt = subText(tile, st, attrs);
    /* 传感器那种「人体感应 | 人体感应」和名称重复的写法直接省掉 */
    if (stxt && stxt === displayName(tile)) stxt = '';
    var meta = room ? (stxt ? room + ' · ' + stxt : room) : stxt;
    if (sub.textContent !== meta) sub.textContent = meta;
  }

  /** 设定行：空调报室温，窗帘报开合位置，其余不写 */
  function paintTileSet(set, tile, attrs) {
    if (tile.type === 'climate') {
      var cur = num(attrs.current_temperature, NaN);
      set.textContent = isNaN(cur) ? '设定温度' : '室温 ' + cur.toFixed(1) + '°';
    } else if (tile.type === 'cover') {
      set.textContent = hasPosition(attrs) ? '位置 ' + Math.round(num(attrs.current_position, 0)) + '%' : '';
    }
  }

  /** 卡片名称：手动改过的名字优先，没有才用实体自带的 */
  function paintTileName(cn, tile, item, attrs) {
    var nm = manualName(tile) || item.name || attrs.friendly_name || tile.entity.split('.')[1];
    if (cn.textContent !== nm) cn.textContent = nm;
    if (cn.getAttribute('title') !== nm) cn.setAttribute('title', nm);
  }

  function updateTile(node, item) {
    if (!node) return;
    var tile = item.tile, st = stateOf(tile.entity), attrs = attrsOf(tile.entity);
    /* 保留 span-N（卡片宽度）与 selected（编辑态选中），否则每次状态推送都会把宽度/选中抹掉 */
    /* updateTile 每次状态推送都跑一次：尺寸直接用手里的 tile 算，不再按实体反查 */
    var sp = cardSpan(tile.entity, num(prefs().cols, 4), tile);
    var rw = cellRows(tile);
    var tiny = sp === 1 && rw === 1;
    var half = rw < 1;
    var tcls = tileClass(tile, {
      span: sp, rows: rw, na: isNa(st), on: isOn(tile),
      selected: S.tileSel === node && node.className.indexOf('selected') >= 0,
      /* 批量选择也存着：状态包一来就会重写 className，不补回来勾选就没了 */
      picked: !!(S.bulk && S.bulkSel[tile.entity]),
    });
    /* 开关弹跳动画类：状态推送重写 className 时保留，否则动画会被抹掉 */
    if (node.classList.contains('just-toggled')) tcls += ' just-toggled';
    if (node.classList.contains('sensor-pop')) tcls += ' sensor-pop';
    /* 整卡钩子的透明外框类同样要保留，否则第一次状态推送就把 ext 抹掉 */
    if (node.classList.contains('ext')) tcls += ' ext';
    if (node.className !== tcls) {
      /* 开关状态翻转：弹一下图标，让人看见「我按的这个变了」 */
      var wasOn = node.className.indexOf(' on') >= 0;
      var isOnNow = tcls.indexOf(' on') >= 0;
      node.className = tcls;
      if (wasOn !== isOnNow) {
        node.classList.add('just-toggled');
        (function (n) { setTimeout(function () { n.classList.remove('just-toggled'); }, 350); })(node);
        var pw = tileChild(node, '.t-power');
        if (pw) { pw.classList.add('pulse'); (function (p) { setTimeout(function () { p.classList.remove('pulse'); }, 450); })(pw); }
      }
    }
    /* 二元传感器（门磁/人体/漏水）状态翻转：整卡轻弹一下（isOn 不含 door/window，
       所以开关那套 just-toggled 不覆盖，单独一套反馈） */
    if (binarySensor(tile) && !isNa(st)) {
      var prevSt = node.getAttribute('data-st');
      if (prevSt !== null && prevSt !== st) {
        node.classList.add('sensor-pop');
        (function (n) { setTimeout(function () { n.classList.remove('sensor-pop'); }, 350); })(node);
      }
      node.setAttribute('data-st', st);
    }
    var raw3 = accentFor(tile);
    var tacc = themeAcc(raw3);
    if (node.getAttribute('data-accent') !== tacc) {
      node.setAttribute('data-accent', tacc);
      node.style.setProperty('--accent', tacc);
      node.style.setProperty('--acc-c', accContainer(raw3));
      node.style.setProperty('--acc-line', accLine(raw3));
    }

    /* 图标与数值只在真的变了才写 DOM：每 6 秒一次的状态推送不该反复重建节点 */
    var ico = tileChild(node, '[data-role="ico"]');
    if (ico) paintTileIcon(ico, tile, st, attrs, tiny, half);

    var val = tileChild(node, '[data-role="val"]');
    if (val) {
      /* 1×1 传感卡用大字读数（t-big），宽卡还是原来的 t-val；
         数值渲染可被卡片插件的 val 钩子接管（插件化二期） */
      var dots = selDotsHtml(tile, st, attrs);
      if (dots) paintReadout(val, 't-dots', dots);
      else {
        var dv = HC.find(tile, { span: sp, rows: rw });
        var vh = (dv && dv.val) ? dv.val(tile, st, attrs) : valHtml(tile, st, attrs);
        paintReadout(val, tiny ? 't-big' + (isNa(st) ? ' muted' : '') : valClass(tile, st), vh);
      }
    }

    /* 半高卡右侧的小读数 */
    var hval = tileChild(node, '[data-role="hval"]');
    if (hval) {
      var dvH = HC.find(tile, { span: sp, rows: rw });
      paintReadout(hval, 't-hval' + (isNa(st) ? ' muted' : ''),
        dvH && dvH.val ? dvH.val(tile, st, attrs) : valHtml(tile, st, attrs));
    }

    var pbar = tileChild(node, '[data-role="pbar"]');
    if (pbar) paintTileBar(pbar, tile, st, attrs);

    /* HA 参考：空调卡面弧环随状态推送重画（值弧 d + knob 位置 + 圆心模式字） */
    var carc = tileChild(node, '[data-role="carcv"]');
    if (carc) paintArcCard(node, tile, st, attrs);

    /* 传感器曲线：只有数值型传感器才显示，第一次露出来时立刻补画 */
    var spk = tileChild(node, '.t-spark');
    if (spk) {
      var wantSpark = isNumberSensor(tile, attrs) && !isNa(st);
      var scls = wantSpark ? 't-spark' : 't-spark none';
      if (spk.className !== scls) spk.className = scls;
      if (wantSpark && !spk.getAttribute('data-h')) setTimeout(sparkPaint, 30);
    }

    var sub = tileChild(node, '[data-role="sub"]');
    if (sub) {
      var stxt = subText(tile, st, attrs);
      /* 名称下面那行是「房间 · 状态」；单房间视图里 item.room 为空，就只留状态。
         传感器那种「人体感应 | 人体感应」和名称重复的写法直接省掉。 */
      if (stxt && stxt === displayName(tile)) stxt = '';
      var meta = item.room ? (stxt ? item.room + ' · ' + stxt : item.room) : stxt;
      if (sub.textContent !== meta) sub.textContent = meta;
    }

    /* 1×1 卡片下方只有名称：状态由圆钮的颜色负责，不再写状态词 */
    var cn = tileChild(node, '[data-role="cardname"]');
    if (cn) {
      var cnname = displayName(tile);
      if (cn.textContent !== cnname) cn.textContent = cnname;
    }

    var set = tileChild(node, '[data-role="set"]');
    if (set) {
      if (tile.type === 'climate') {
        var cur = num(attrs.current_temperature, NaN);
        set.textContent = isNaN(cur) ? '设定温度' : '室温 ' + cur.toFixed(1) + '°';
      } else if (tile.type === 'cover') {
        set.textContent = hasPosition(attrs) ? '位置 ' + Math.round(num(attrs.current_position, 0)) + '%' : '';
      }
    }

    /* 插件增量更新钩子：卡面自定义节点（变体 SVG 等）随状态推送更新 */
    var dvP = HC.find(tile, { span: sp, rows: rw });
    if (dvP && dvP.paint) {
      dvP.paint(node, st, attrs, { span: sp, rows: rw, tiny: tiny, half: half });
    }
  }

  /* ---------------- 列表渲染 ---------------- */
  /* 记住上次看的房间：每天凌晨静默重载后不该跳回「全部」 */
  function savedRoom() {
    try { return localStorage.getItem('hc.room') || ''; } catch (e) { return ''; }
  }
  function saveRoom(id) {
    try { localStorage.setItem('hc.room', id); } catch (e) { }
  }

  /* 记住最后看的页面：应用被杀掉/重启后回到同一页（主页面还是设置页、设置页里哪个标签）。
     每次切换就立刻写盘，进程被临时杀掉也不丢最后一次状态 */
  function lastPageRead() {
    try { return JSON.parse(localStorage.getItem('hc.lastPage') || 'null') || null; } catch (e) { return null; }
  }
  function lastPageWrite(view, tab) {
    try { localStorage.setItem('hc.lastPage', JSON.stringify({ view: view || 'main', tab: tab || '' })); } catch (e) { }
  }

  /* 所有「用户配置」的读写都收口到 store.js（window.HCStore）：
     面板里改的东西要能一键存成文件、同步进 HA 账户，所以不再直接碰 localStorage */
  function storeRaw(key) { try { return (window.HCStore ? window.HCStore.get(key) : '') || ''; } catch (e) { return ''; } }
  function storeWrite(key, raw) { try { if (window.HCStore) window.HCStore.set(key, raw); } catch (e) { } }
  function storeJSON(key, def) { try { return window.HCStore ? window.HCStore.getJSON(key, def) : def; } catch (e) { return def; } }

  /* ---- 房间可见性：墙上只看常用的几个房间，其余在设置里关掉 ---- */
  var HIDDEN_KEY = 'hc.hidden';
  /* 缓存：这两个函数在每次状态推送里会被调很多次，localStorage 读+JSON.parse 不必每次都做 */
  var hiddenRaw = null, hiddenList = null;

  function hiddenRooms() {
    try {
      var raw = storeRaw('hidden');
      if (raw === hiddenRaw && hiddenList) return hiddenList;
      var arr = raw ? JSON.parse(raw) : [];
      hiddenRaw = raw;
      hiddenList = Array.isArray(arr) ? arr : [];
      return hiddenList;
    } catch (e) { return []; }
  }

  function saveHidden(list) {
    hiddenRaw = null;
    hiddenList = null;
    storeWrite('hidden', JSON.stringify(list || []));
  }

  /* ---------------- 面板设置（显示/交互/屏幕） ---------------- */
  var PREFS_KEY = 'hc.prefs';
  var PREF_DEF = { cols: 4, allCards: false, size: 'md', labelFs: 0, pctFs: 13, sensors: true, offline: false, tap: 'toggle', undo: 5, autoDim: true, bright: 100, dimBri: 35, briSensor: false, night: true, burn: true, theme: 'dark', battGuard: false, battSoft: false, battSwitch: '', battLow: 40, battHigh: 80, awayScreen: true, awayOff: 5000, entRefresh: 15, lyricSize: 36, autoBriNight: false, nightBriStart: 1320, nightBriEnd: 420, nightBri: 20, autoBriAway: false, awayBri: 10, animOff: false, cpuPerf: false, battWhitelist: true,
      /* 界面设计：字号无级调节（100=默认，按 4% 步进）、圆角档位（10/16/22）、无障碍大按钮 */
      fontScale: 100, radius: 'md', a11y: false,
      /* 23 闹钟卡：每天重复的本地闹钟（到点弹提醒） */
      alarmOn: false, alarmTime: 420,
      /* 50 插件扩展：开=true 时启动后从 HA 用户数据 homecontrol.plugin 拉脚本执行 */
      pluginOn: false };
  /* prefs() 同样按 localStorage 原始串缓存：改设置 → 串变了 → 自动重算 */
  var prefsRaw = null, prefsObj = null;

  function prefs() {
    var raw = storeRaw('prefs') || '';
    if (raw === prefsRaw && prefsObj) return prefsObj;
    var out = {}, k;
    for (k in PREF_DEF) out[k] = PREF_DEF[k];
    try {
      var o = raw ? JSON.parse(raw) : null;
      if (o && typeof o === 'object') {
        for (k in PREF_DEF) if (o[k] !== undefined && o[k] !== null) out[k] = o[k];
      }
    } catch (e) { }
    prefsRaw = raw;
    prefsObj = out;
    return out;
  }

  function prefVal(raw) {
    if (raw === 'true') return true;
    if (raw === 'false') return false;
    if (raw !== '' && isFinite(raw)) return num(raw, 0);
    return raw;
  }

  /* 滑瓣拖拽时 input 事件一秒钟来几十个：applyPrefs（主题/字号/圆角/无障碍九个 apply）
     每个都跑一遍必掉帧。防抖 150ms：拖完才真正落全套，松手前后无感。 */
  var prefApplyTimer = null;
  function scheduleApplyPrefs() {
    clearTimeout(prefApplyTimer);
    prefApplyTimer = setTimeout(applyPrefs, 150);
  }

  function setPref(key, raw) {
    if (!(key in PREF_DEF)) return;
    var val = prefVal(raw), p = prefs();
    p[key] = val;
    storeWrite('prefs', JSON.stringify(p));
    actLog('pref ' + key + '=' + val);
    scheduleApplyPrefs();
    /* 字号/圆角是行内值，偏好一变就重放 */
    if (key === 'fontScale') applyFontScale();
    if (key === 'labelFs') applyLabelFs();
    if (key === 'pctFs') applyPctFs();
    if (key === 'radius') applyRadius();
    /* 自动亮度的几个键改了就立刻重算：开关一开、时间/亮度一改，屏幕马上照新规则走 */
    if (key === 'autoBriNight' || key === 'nightBriStart' || key === 'nightBriEnd' ||
        key === 'nightBri' || key === 'autoBriAway' || key === 'awayBri' ||
        key === 'briSensor') autoBriPump(true);
    /* 皮肤换了就把 HA 那个夜间开关立刻同步出去，不用等 60 秒的定时上报 */
    if (key === 'theme') reportSelf();
  }

  function resetPrefs() {
    storeWrite('prefs', '');
    actLog('pref reset');
    applyPrefs();
  }

  /** 偏好里跟「正在运行」有关的几项：亮度、防烧屏、自动调暗 */
  function applyPrefs() {
    var p = prefs();
    if (p.burn) {
      if (!S.shiftTimer) { S.shiftIndex = 0; startPixelShift(); }
    } else {
      if (S.shiftTimer) { clearInterval(S.shiftTimer); S.shiftTimer = null; }
      var app = document.getElementById('app');
      if (app) app.style.transform = '';
    }
    if (p.autoDim) { if (!S.dimOn) scheduleDim(); } else { clearTimeout(S.dimTimer); }
    /* 100% 就是窗口亮度 1.0（真最亮）；给 -1 等于交回系统亮度，MIUI 上系统只到五成，看着「调不满」。
       自动亮度规则正生效时别抢：夜间/离家压着的亮度由 autoBriPump 管，这里只恢复基线。 */
    if (S.briAutoReal == null || S.briAutoReal === '') setBacklight(num(p.bright, 100) / 100);
    applyTheme(p.theme);
    applyScreenPolicy();      /* 关掉了「离家熄屏」就立刻恢复常亮 */
    applyDimLyric();          /* 息屏歌词字号跟着设置走 */
    applyAnimOff();           /* 动画开关 */
    applyCpuPerf();           /* CPU 调度器 */
    applyFontScale();         /* 字号无级调节 */
    applyLabelFs();           /* 卡片名字字号档位 */
    applyPctFs();             /* 环百分比字号档位 */
    applyRadius();            /* 圆角档位 */
    applyA11y();              /* 无障碍大按钮 */
    applyBattWhitelist();     /* 电池优化白名单 */
  }

  /* 息屏歌词字号：当前行按 lyricSize，下一行按同比例缩（CSS 默认 36/20 ≈ .55）。
   * 直接写 style.fontSize 覆盖 CSS 的写死值；元素不在就安静跳过。 */
  function applyDimLyric() {
    var p = prefs();
    var sz = num(p.lyricSize, 36);
    var ln = document.getElementById('dimLrNow');
    var nx = document.getElementById('dimLrNext');
    if (ln) ln.style.fontSize = sz + 'px';
    if (nx) nx.style.fontSize = Math.round(sz * 0.55) + 'px';
  }

  /* 关闭/开启系统动画：通过 AndroidBridge.setAnimations 控制全局动画缩放 */
  function applyAnimOff() {
    /* CSS 侧：关了系统动画就把所有动画/过渡压到 0 */
    if (document.documentElement) {
      if (prefs().animOff) document.documentElement.classList.add('no-anim');
      else document.documentElement.classList.remove('no-anim');
    }
    try {
      if (typeof AndroidBridge !== 'undefined' && AndroidBridge.setAnimations) {
        AndroidBridge.setAnimations(prefs().animOff ? 0 : 1);
      }
    } catch (e) { }
  }

  /* CPU 调度器：有 root 时设 performance，无 root 则静默跳过 */
  function applyCpuPerf() {
    try {
      if (typeof AndroidBridge !== 'undefined' && AndroidBridge.setCpuGovernor) {
        if (prefs().cpuPerf) {
          AndroidBridge.setCpuGovernor('performance');
        }
      }
    } catch (e) { }
  }

  /* 字号无级调节：100=默认，80~130 以 4% 步进；作用在卡片文字角色档上 */
  function applyFontScale() {
    var root = document.documentElement;
    if (!root || !root.style) return;
    var k = num(prefs().fontScale, 100) / 100;
    var g = document.getElementById('grid');
    if (k === 1) {
      if (root.style) root.style.removeProperty('--fsz-n');
      if (g && g.style && g.style.removeProperty) {
        g.style.removeProperty('--fsz-n'); g.style.removeProperty('--fsz-v'); g.style.removeProperty('--fsz-s');
      }
      return;
    }
    /* gridClassOnly/gridLayout 写的是 #grid 行内值（行内优先于 html 级变量），所以直接缩放行内值 */
    if (g && g.style && g.style.setProperty) {
      ['--fsz-n', '--fsz-v', '--fsz-s'].forEach(function (v) {
        var cur = parseFloat(g.style.getPropertyValue(v));
        if (cur > 0) g.style.setProperty(v, Math.round(cur * k) + 'px');
      });
    }
  }

  /* 卡片名字字号档位：0 = 跟随 --fsz-s（CSS 默认），否则 html 级写行内变量，t-label 优先读它 */
  function applyLabelFs() {
    var root = document.documentElement;
    if (!root || !root.style) return;
    var v = num(prefs().labelFs, 0);
    if (v > 0) {
      root.style.setProperty('--label-fs', v + 'px');
      root.style.setProperty('--label-lh', (v + 2) + 'px');
    } else {
      root.style.removeProperty('--label-fs');
      root.style.removeProperty('--label-lh');
    }
  }

  /* 环百分比字号档位：html 级变量，.lv1-pct 优先读它（SVG viewBox 单位，随环缩放） */
  function applyPctFs() {
    var root = document.documentElement;
    if (!root || !root.style) return;
    root.style.setProperty('--pct-fs', num(prefs().pctFs, 13) + 'px');
  }

  /* 圆角档位：md=16（默认，CSS 写死值不动）、sm=10、lg=22 */
  var RADIUS_PX = { sm: 10, md: 16, lg: 22 };
  function applyRadius() {
    var root = document.documentElement;
    if (!root || !root.style) return;
    var px = RADIUS_PX[prefs().radius] || 16;
    if (px === 16) root.style.removeProperty('--rad');
    else root.style.setProperty('--rad', px + 'px');
  }

  /* 无障碍大按钮：整屏放大（字号/内边距/命中区），点不准的人用 */
  function applyA11y() {
    if (!document.body) return;
    var on = !!prefs().a11y;
    var has = (' ' + document.body.className + ' ').indexOf(' a11y ') >= 0;
    if (on === has) return;
    if (on) document.body.className += ' a11y';
    else document.body.className = document.body.className.replace(/\s*a11y\b/g, '');
  }

  /* 电池优化白名单：检查状态，未加入则提示用户授权 */
  function applyBattWhitelist() {
    try {
      if (typeof AndroidBridge !== 'undefined' && AndroidBridge.isIgnoringBatteryOptimizations) {
        var ignored = AndroidBridge.isIgnoringBatteryOptimizations();
        if (!ignored && prefs().battWhitelist) {
          AndroidBridge.requestIgnoreBatteryOptimizations();
        }
      }
    } catch (e) { }
  }

  /* ---------------- 皮肤（深色 / 明亮） ---------------- */
  /* 皮肤类挂在 <html> 上：body.className 会被弹层和负一屏来回改写，不能占用它。 */
  function isLight() {
    return document.documentElement.className.indexOf('hc-light') > -1;
  }

  var themeLight = null;
  function applyTheme(name) {
    var light = name === 'light';
    /* 皮肤没变就别全量重建网格：卡片描边色只依赖 isLight()，类没换卡片也不用换 */
    if (themeLight === light) return;
    themeLight = light;
    document.documentElement.className = light ? 'hc-light' : '';
    renderGrid(true);
  }

  /* ---------------- 把自己挂进 Home Assistant ---------------- */
  /* HA 的 REST 允许 POST /api/states/<entity_id>（实测 201：不存在就新建），所以面板
      不用 MQTT 也能上报自己：主状态 + 连接 + 电量 + 充电 + 夜间模式开关。
      夜间开关是双向的：面板写自己的皮肤，HA 那边把开关拨了，面板跟着换皮肤。 */
  /* 每台屏各写各的实体：实体 id 带设备型号后缀，否则平板和测试机互相覆盖对方的电量。
     型号里的空格/点换成下划线，全小写；拿不到型号就用 'panel' 兜底。 */
  function selfSlug() {
    var m = (selfInfo().model || '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
    return m || 'panel';
  }
  var SELF = {
    get main() { return 'sensor.homecontrol_panel_' + selfSlug(); },
    get conn() { return 'binary_sensor.homecontrol_panel_' + selfSlug() + '_connected'; },
    get batt() { return 'sensor.homecontrol_panel_' + selfSlug() + '_battery'; },
    get charg() { return 'binary_sensor.homecontrol_panel_' + selfSlug() + '_charging'; },
    get dark() { return 'switch.homecontrol_panel_' + selfSlug() + '_dark_mode'; },
    get lyric() { return 'sensor.homecontrol_panel_' + selfSlug() + '_lyric'; }
  };
  var selfWritten = {};      /* 我们最后写出去的值 */
  var selfWriteAt = {};      /* 写出去的时刻：HA 的值比这晚 2 秒以上才算「别人改的」，
                                不然会把我们自己的回声当成指令（曾经两个设备互相打摆子） */

  function selfInfo() {
    var b = window.AndroidBridge;
    var out = { model: 'MI PAD 2', ver: '?', sdk: 0, ip: '', ssid: '', theme: isLight() ? 'light' : 'dark', battery: -1, charging: false };
    if (b && b.info) {
      try { var i = JSON.parse(b.info()); if (i.model) out.model = i.model; if (i.ver) out.ver = i.ver; out.sdk = i.sdk || 0; } catch (e) { }
    }
    if (b && b.netInfo) { try { var n = JSON.parse(b.netInfo()); out.ip = n.ip || ''; out.ssid = n.ssid || ''; } catch (e) { } }
    if (b && b.battery) { try { var bt = JSON.parse(b.battery()); out.battery = bt.level; out.charging = !!bt.charging; } catch (e) { } }
    return out;
  }

  function selfPost(ent, state, attrs) {
    if (!S.real || !S.backend || !S.backend.rest) return;
    selfWritten[ent] = state;
    selfWriteAt[ent] = Date.now();
    S.backend.rest('POST', '/api/states/' + ent, { state: state, attributes: attrs || {} }, function (ok, code) {
      if (!ok) actLog('self ' + ent + ' 写入失败 ' + (code || '网络'));
    });
  }

  /* HA 那边真改了开关才换皮肤：看 last_updated 是不是比我们上次写出去晚 2 秒以上。
     只看值不看时间的话，别的设备（或我们自己）刚写出去的值会被当成外部指令，
     两边立刻互相来回拨——模拟器上实测过这个打摆子。 */
  function followHa(sw) {
    if (!sw || !sw.state || !sw.last_updated) return;
    var t = new Date(sw.last_updated).getTime();
    if (t <= (selfWriteAt[SELF.dark] || 0) + 2000) return;
    var want = sw.state === 'on' ? 'dark' : 'light';
    selfWritten[SELF.dark] = sw.state;
    if (prefs().theme !== want) {
      actLog('HA 改夜间模式 → ' + want);
      setPref('theme', want);
    }
  }

  /* 歌词当状态上报 HA：music.js 在行变化/播放/暂停/切歌/停止时回调 __HC_MUSIC_REPORT__；reportSelf 每 60 秒兜底刷新 */
  function reportLyric() {
    if (!S.real) return;
    var mu = window.MusicUI;
    var title = '', artist = '', album = '', line = '', next = '', playing = false;
    if (mu) {
      try {
        var t = mu.playing ? mu.playing() : null;
        if (t) { title = t.title || ''; artist = t.artist || ''; album = t.album || ''; }
        playing = !!(mu.isPlaying && mu.isPlaying());
        var L = mu.lyrics ? mu.lyrics() : null;
        var idx = mu.lyricLine ? mu.lyricLine() : -1;
        if (L && L.lines && idx >= 0 && idx < L.lines.length) {
          line = L.lines[idx].text || '';
          if (idx + 1 < L.lines.length) next = L.lines[idx + 1].text || '';
        }
      } catch (e) { }
    }
    if (line.length > 200) line = line.slice(0, 200);
    var state = line || (playing ? '…' : 'off');
    selfPost(SELF.lyric, state, {
      friendly_name: 'HomeControl 面板 · 歌词',
      title: title, artist: artist, album: album,
      next_line: next, playing: playing,
      last_seen: new Date().toISOString(), by: 'panel'
    });
  }

  function reportSelf() {
    if (!S.real) return;
    var info = selfInfo();
    var online = !!(S.status && S.status.connected);
    var seen = new Date().toISOString();
    reportLyric();
    var name = 'HomeControl 面板（' + info.model + '）';
    selfPost(SELF.main, online ? 'online' : 'offline', {
      friendly_name: name, model: info.model, app_version: info.ver, sdk: info.sdk,
      ip: info.ip, ssid: info.ssid, theme: info.theme, battery: info.battery,
      charging: info.charging, last_seen: seen, by: 'panel'
    });
    selfPost(SELF.conn, online ? 'on' : 'off', {
      friendly_name: name + ' · 连接', device_class: 'connectivity', last_seen: seen, by: 'panel'
    });
    if (info.battery >= 0) {
      /* 电量实体归 MQTT（homeassistant/sensor/<slug>_battery）：这里再写同一个
         entity_id 会和 MQTT discovery 抢，HA 会静默拒掉后到的那个，实体名字/属性来回跳。 */
      selfPost(SELF.charg, info.charging ? 'on' : 'off', {
        friendly_name: name + ' · 充电', device_class: 'charging', last_seen: seen, by: 'panel'
      });
    }
    /* 写之前先看 HA 现在的值：外部刚改的就先跟上再写，写出去的就是跟上后的值 */
    followHa(S.states && S.states[SELF.dark]);
    selfPost(SELF.dark, isLight() ? 'off' : 'on', {
      friendly_name: name + ' · 夜间模式', last_seen: seen, by: 'panel'
    });
  }

  /* 状态刷新时也跟一次（不等 60 秒的定时上报） */
  function selfFollow(states) {
    followHa(states && states[SELF.dark]);
  }

  /* ---------- 电池保养：电量低于低阈值就打开充电开关、高于高阈值就关掉 ----------
     这台平板常年插电，一直 100% 会让电池鼓包。这里读自己的电量（桥优先，兜底读
     HA 里自身上报的传感器），配一个智能开关当充电器电源，每 30 秒查一次。
     另外有两条硬护栏（不看「自动保养」开关，只要选了充电开关就生效）：
     电量 ≥95% 一定断电、≤15% 一定通电。面板被杀过之后开关会停在最后的状态，
     这两条是最后的防线。 */
  var BATT_RAIL_HIGH = 95, BATT_RAIL_LOW = 15;

  /* 自身电量实体：早期注册的实体可能被 HA 加了 _2/_3 后缀，写死 id 会读到空值 */
  function selfBattEntity() {
    var st = S.states || {}, best = '', bestT = -1;
    var pre = 'sensor.homecontrol_panel_' + selfSlug() + '_battery';
    for (var k in st) {
      if (k !== pre && k.indexOf(pre + '_') !== 0) continue;
      var e = st[k];
      if (!e || e.state === 'unavailable' || e.state === 'unknown') continue;
      if (num(e.state, -1) < 0) continue;
      var t = new Date(e.last_updated || 0).getTime() || 0;
      if (t >= bestT) { bestT = t; best = k; }
    }
    return best;
  }

  function battReadLevel() {
    var info = selfInfo();
    if (info.battery >= 0) return info.battery;
    var be = S.states && S.states[selfBattEntity()];
    return be ? num(be.state, -1) : -1;
  }

  var battAliveAt = 0;
  /* 每次查都留个痕（最多 10 分钟一条），事后翻 panel.log 能看出守护有没有在跑 */
  function battAlive(why) {
    var now = Date.now();
    if (now - battAliveAt < 600000) return;
    battAliveAt = now;
    actLog('battGuard 存活：' + why);
  }

  function battAct(sw, on, level, why) {
    actLog('battGuard ' + level + '% → ' + (on ? '开始充电' : '断开充电') + '（' + why + '）' + sw);
    patch(sw, on ? 'on' : 'off', null);
    callService('switch', on ? 'turn_on' : 'turn_off', { entity_id: sw }).then(function () {
      S.battLast = { at: Date.now(), act: on ? 'on' : 'off', level: level };
      toast('电池' + (why === '护栏' ? '保护' : '保养') + '：' + (on ? '已开始充电' : '已断开充电') + '（' + level + '%）');
    }, function () { patch(sw, on ? 'off' : 'on', null); });
  }

  /* ---------------- 软件停充（没插座时的替代方案：root 直接写充电芯片 enable_charging） ---------------- */
  /* 实测 2026-12-20/21：写 0 停充确实断电（转电池放电），但 100% 恒压区芯片约 30 秒
     自动回充（和读无关，静默也恢复）——硬件特性。所以停充状态下检测复活并立即重新
     停充（拉锯）；停没停自己记在 hc.battSoftOn，电量走 selfInfo()/HA 实体，全程不读
     sysfs 节点。0.7.107 起拉锯改快速泵（battSoftFast，2 秒一拍）：30 秒拍的回充窗口
     太长，恒压区回充电流 ≥ 放电电流，电池下不来、永远钉在 100%；2 秒检测把充电窗口
     压到 ~2 秒涓流、放电窗口 ~30 秒，净效果是电量缓慢降进保养区间。
     回充检测必须同时满足 charging && powered：100% 时 status=FULL 恒真，没插充电器
     也会误判「回充」（0.7.107 前就吃过这个假信号）。 */
  function battSoftOn() {
    try { return localStorage.getItem('hc.battSoftOn') !== '0'; } catch (e) { return true; }
  }
  function battSoftSave(on) {
    try { localStorage.setItem('hc.battSoftOn', on ? '1' : '0'); } catch (e) { }
  }
  function battSoftWrite(on) {
    try {
      if (typeof window.AndroidBridge === 'undefined' || !window.AndroidBridge.setCharging) return false;
      var ok = window.AndroidBridge.setCharging(on) !== false;
      if (ok) battSoftWriteAt = Date.now();
      return ok;
    } catch (e) { return false; }
  }
  var battSoftFailAt = 0;
  var battSoftWriteAt = 0;
  var battSoftReAt = 0;
  /* 芯片是否在充电：用 Android 电池状态（CHARGING/FULL = 充电）且外部真的供电，不读 sysfs */
  function battSoftCharging() {
    try {
      if (typeof window.AndroidBridge === 'undefined' || !window.AndroidBridge.battery) return false;
      var b = JSON.parse(window.AndroidBridge.battery());
      return b.charging === true && b.powered === true;
    } catch (e) { return false; }
  }
  /* 拉锯：恒压区芯片会自动回充，停充状态下检测到就立即重新停充；自己写完 10 秒宽限防状态滞后误判 */
  function battSoftRevive(level) {
    try {
      if (Date.now() - battSoftWriteAt < 10000) return;
      if (!battSoftCharging()) return;
      battSoftWrite(false);
      var now = Date.now();
      if (now - battSoftReAt > 300000) {
        battSoftReAt = now;
        actLog('battGuard 软件 ' + level + '%：检测到芯片回充，已重新停充');
      }
    } catch (e) { }
  }
  /* 快速拉锯泵（0.7.107）：停充期间 2 秒一拍，检测到芯片回充立即再停。
     只在「软件停充开着 + 正处于停充状态 + 桥可用」时干活；写完 10 秒宽限由 battSoftRevive 自带 */
  function battSoftFast() {
    try {
      if (!prefs().battSoft) return;
      if (battSoftOn()) return;
      if (typeof window.AndroidBridge === 'undefined' || !window.AndroidBridge.setCharging) return;
      battSoftRevive(battReadLevel());
    } catch (e) { }
  }
  /* 逻辑和插座版一致：≥95 / ≤15 硬护栏；开了自动保养再按 battLow–battHigh 区间；区间内保持上次决策 */
  function battSoftGuard(p) {
    var level = battReadLevel();
    if (level < 0) return battAlive('软件停充：读不到电量');
    var prevOn = battSoftOn();
    var wantOn = prevOn, why = '';
    if (level >= BATT_RAIL_HIGH) { wantOn = false; why = '护栏'; }
    else if (level <= BATT_RAIL_LOW) { wantOn = true; why = '护栏'; }
    else if (p.battGuard) {
      var low = num(p.battLow, 40), high = num(p.battHigh, 80);
      if (level >= high) { wantOn = false; why = '保养'; }
      else if (level <= low) { wantOn = true; why = '保养'; }
    }
    if (wantOn === prevOn && S.battSoftSynced) {
      if (!prevOn) battSoftRevive(level);
      return battAlive(level + '%，软件停充' + (prevOn ? '充电中' : '已停充') +
        (p.battGuard ? '，区间 ' + num(p.battLow, 40) + '–' + num(p.battHigh, 80) + '%' : ''));
    }
    if (!battSoftWrite(wantOn)) {
      var now = Date.now();
      if (now - battSoftFailAt > 600000) {
        battSoftFailAt = now;
        actLog('battGuard 软件停充：写入失败（root 被拒或充电节点不存在）');
      }
      return;
    }
    battSoftFailAt = 0;
    S.battSoftSynced = true;
    if (wantOn !== prevOn) {
      battSoftSave(wantOn);
      S.battLast = { at: Date.now(), act: wantOn ? 'on' : 'off', level: level };
      actLog('battGuard 软件 ' + level + '% → ' + (wantOn ? '恢复充电' : '停止充电') + '（' + why + '）');
      toast('电池' + (why === '护栏' ? '保护' : '保养') + '（软件停充）：' + (wantOn ? '已恢复充电' : '已停止充电，平板用电池供电') + '（' + level + '%）');
    }
  }
  /* 软件停充开关变化：关掉时若正处于停充，恢复充电，别把设备丢在没人管的停充状态里 */
  function applyBattSoft() {
    try {
      if (prefs().battSoft) {
        if (typeof window.AndroidBridge !== 'undefined' && window.AndroidBridge.hasRoot && !window.AndroidBridge.hasRoot()) {
          toast('软件停充需要 root：当前设备不可用，护栏不会动作');
        }
        return;
      }
      if (!battSoftOn()) {
        battSoftWrite(true);
        battSoftSave(true);
        S.battSoftSynced = false;
        actLog('battGuard 软件停充已关闭 → 恢复充电');
      }
    } catch (e) { }
  }

  function battGuard() {
    var p = prefs();
    /* 软件停充开着就优先于插座方案（不管有没有选充电开关实体） */
    if (p.battSoft) return battSoftGuard(p);
    var sw = p.battSwitch;
    if (!sw) return;
    var level = battReadLevel();
    if (level < 0) return battAlive('读不到电量');
    var se = S.states && S.states[sw];
    if (!se || se.state === 'unavailable' || se.state === 'unknown') return battAlive('开关状态未知');
    var isOn = se.state === 'on';
    /* 硬护栏：只认「选了充电开关」，不看自动保养开关 */
    if (level >= BATT_RAIL_HIGH && isOn) return battAct(sw, false, level, '护栏');
    if (level <= BATT_RAIL_LOW && !isOn) return battAct(sw, true, level, '护栏');
    if (!p.battGuard) return battAlive(level + '%（自动保养关）');
    var low = num(p.battLow, 40), high = num(p.battHigh, 80);
    if (level >= high && isOn) return battAct(sw, false, level, '保养');
    if (level <= low && !isOn) return battAct(sw, true, level, '保养');
    battAlive(level + '%，开关 ' + (isOn ? '开' : '关') + '，区间 ' + low + '–' + high + '%');
  }

  /* 面板重启后 battLast 会清零，所以只能显示「本次运行」的最近动作 */
  function battLastLabel() {
    var b = S.battLast;
    if (!b) return '还没动作过（面板重启后清零）';
    var d = new Date(b.at);
    var hh = ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
    return hh + ' ' + (b.act === 'on' ? '通电' : '断电') + '（' + b.level + '%）';
  }

  function battSwitchLabel() {
    var sw = prefs().battSwitch;
    if (!sw) return '未选择';
    var e = S.states && S.states[sw];
    if (e && e.attributes && e.attributes.friendly_name) return e.attributes.friendly_name;
    return sw.split('.')[1] || sw;
  }

  /* 藏掉「设备功能开关」（静音/LED/蜂鸣器/倒计时/移动侦测/保温/提示音/童锁…），只留主电源、插座、USB 这类真能断电的开关 */
  function battSwitchNoise(id, name) {
    id = id || ''; name = name || '';
    /* 英文实体 id 里的功能开关关键字（不同厂商不一致，先靠 id 拦一批） */
    if (/_(?:mute|led|buzzer|keep_relay|count_down|update_power|motion|wdr|glimmer|watermark|ejected|auto_keep_warm|child_lock|enable)(?:_|$)/.test(id)) return true;
    /* 中文友好名里的功能开关关键字（更稳，各家实体 id 关键字不统一） */
    if (/静音|保温|指示灯|蜂鸣|提示音|童锁|儿童锁|物理控制锁|背光|勿扰|侦测|使能|标定|翻转|防倒|移动侦测/.test(name)) return true;
    return false;
  }

  /* ---------------- HA 播放歌单（偏好存在 panel/js/music.js 的配置里） ---------------- */

  function haPlLabel() {
    var mu = window.MusicUI;
    var cur = (mu && mu.haPlaylist) ? mu.haPlaylist() : { id: '', name: '' };
    if (!cur.id) return '不指定';
    return cur.name || ('歌单 ' + cur.id);
  }

  function haPlRowsHtml(list) {
    var mu = window.MusicUI;
    var cur = (mu && mu.haPlaylist) ? mu.haPlaylist().id : '';
    var rows = ['<div class="p-row"><div class="p-name">不指定（用曲库第一首）</div>' +
      '<button class="p-sw' + (cur ? '' : ' on') + '" data-act="ha-pl-set:">' + (cur ? '选择' : '已选') + '</button></div>'];
    for (var i = 0; i < list.length; i++) {
      var it = list[i], sel = String(it.id) === String(cur);
      rows.push('<div class="p-row"><div class="p-name">' + esc(it.name) +
        (it.count ? ' · ' + num(it.count, 0) + ' 首' : '') + '</div>' +
        '<button class="p-sw' + (sel ? ' on' : '') + '" data-act="ha-pl-set:' + esc(it.id) + '" data-name="' + esc(it.name) + '">' +
        (sel ? '已选' : '选择') + '</button></div>');
    }
    if (!list.length) rows.push('<div class="empty">没拿到歌单（先连上音乐服务）</div>');
    return rows.join('') + '<div class="cfg-actions"><button class="btn primary" data-act="close">返回</button></div>';
  }

  function openHaPlSheet() {
    if (S.sheetShow === 'panel') closeSettingsView();
    S.sheetOpenedAt = Date.now();
    S.sheetItem = null;
    S.sheetEntity = null;
    el.sheetInner.innerHTML = '<div class="sheet-title">HA 播放歌单</div>' +
      '<div class="empty">正在载入歌单…</div>';
    el.mask.className = 'mask show';
    el.sheet.className = 'sheet show';
    var mu = window.MusicUI;
    if (!mu || !mu.pickPlaylists) { el.sheetInner.innerHTML = haPlRowsHtml([]); return; }
    mu.pickPlaylists(function (list) { el.sheetInner.innerHTML = haPlRowsHtml(list || []); });
  }

  function battSwitchSheetHtml() {
    var cur = prefs().battSwitch || '';
    var html = '<div class="sheet-title">充电开关</div>';
    var keys = S.states ? Object.keys(S.states) : [];
    var list = [];
    for (var i = 0; i < keys.length; i++) {
      var id = keys[i];
      if (id.indexOf('switch.') !== 0) continue;
      if (id === SELF.dark || id.indexOf('switch.homecontrol_panel_') === 0) continue;   /* 面板自注册的夜间模式开关（自己的或别的屏的）都不是充电开关 */
      var st = S.states[id];
      var nm = (st && st.attributes && st.attributes.friendly_name) || id.split('.')[1] || id;
      if (battSwitchNoise(id, nm)) continue;
      var avail = !!(st && st.state !== 'unavailable' && st.state !== 'unknown');
      list.push({ id: id, name: nm, avail: avail });
    }
    list.sort(function (a, b) {
      if (a.avail !== b.avail) return a.avail ? -1 : 1;   /* 在线的排前面 */
      return a.name < b.name ? -1 : (a.name > b.name ? 1 : 0);
    });
    var rows = [];
    /* 「不使用充电开关」置顶：switch 实体上百个，清除按钮埋底部根本找不到（0.7.108 修） */
    rows.push('<div class="p-row"><div class="p-name">不使用充电开关</div>' +
      '<button class="p-sw' + (cur ? '' : ' on') + '" data-act="batt-switch-set:">' +
      (cur ? '选择' : '已选') + '</button></div>');
    for (var j = 0; j < list.length; j++) {
      var it = list[j], sel = it.id === cur;
      rows.push('<div class="p-row"><div class="p-name">' + esc(it.name) +
        (it.avail ? '' : ' · 离线') + '</div>' +
        '<button class="p-sw' + (sel ? ' on' : '') + '" data-act="batt-switch-set:' + esc(it.id) + '">' +
        (sel ? '已选' : '选择') + '</button></div>');
    }
    if (!rows.length) rows.push('<div class="empty">没有可用的 switch 实体（先连上 Home Assistant）</div>');
    html += rows.join('');
    html += '<div class="cfg-actions">' +
      '<button class="btn" data-act="batt-switch-clear"' + (cur ? '' : ' disabled') + '>清除选择</button>' +
      '<button class="btn primary" data-act="close">返回</button></div>';
    return html;
  }

  function openBattSwitchSheet() {
    if (S.sheetShow === 'panel') closeSettingsView();
    S.sheetOpenedAt = Date.now();
    S.sheetItem = null;
    S.sheetEntity = null;
    el.sheetInner.innerHTML = battSwitchSheetHtml();
    el.mask.className = 'mask show';
    el.sheet.className = 'sheet show';
    actLog('open batt switch picker');
  }

  /* 按 CIELAB 把实体强调色映射到当前皮肤的 tone 档（Material 3 的做法：
      亮皮肤用 tone 42 档、暗皮肤用 tone 78 档，色相与饱和度方向保持不变，
      超出 sRGB 色域就收缩 chroma）。灰（chroma < 6）只换亮度不动色相。 */
  function labOf(r, g, b) {
    var R = srgbLin(r), G = srgbLin(g), B = srgbLin(b);
    var X = 0.4122 * R + 0.7152 * G + 0.0722 * B, Y = 0.2126 * R + 0.7152 * G + 0.0722 * B, Z = 0.0193 * R + 0.2358 * G + 1.0888 * B;
    var f = function (t) { return t > 0.008856 ? Math.pow(t, 1 / 3) : 7.787 * t + 16 / 116; };
    return [116 * f(Y) - 16, 500 * (f(X / 0.95047) - f(Y)), 200 * (f(Y) - f(Z / 1.08883))];
  }
  function labOut(L, a, bb) {
    var fy = (L + 16) / 116, fx = fy + a / 500, fz = fy - bb / 200;
    var g = function (t) { return t > 0.206893 ? t * t * t : (116 * t - 16) / 903.296; };
    var X = g(fx) * 0.95047, Y = g(fy), Z = g(fz) * 1.08883;
    var lin = function (c) { var v = c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055; return Math.round(Math.max(0, Math.min(255, v * 255))); };
    return [lin(3.2406 * X - 1.5349 * Y - 0.4902 * Z), lin(-0.9689 * X + 1.8758 * Y + 0.0719 * Z), lin(0.0762 * X - 0.2151 * Y + 1.0796 * Z)];
  }
  function srgbLin(c) { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
  /* 保色相、定 tone，色域外二分收缩 chroma。结果按 triple+tone+chroma 记忆化：
     一次整屏渲染 70 张卡要算 3×70 次，每次 22 轮 Lab 往返，缓存后同一配色只算一次。 */
  var toneCache = {}, toneCacheN = 0;
  function toneOf(triple, tone, chromaScale) {
    var cs = chromaScale === undefined ? 1 : chromaScale;
    var key = triple + '|' + tone + '|' + cs;
    var hit = toneCache[key];
    if (hit !== undefined) return hit;
    var p = String(triple).split(',');
    if (p.length < 3) return triple;
    var lab = labOf(num(p[0], 0), num(p[1], 0), num(p[2], 0));
    var C = Math.sqrt(lab[1] * lab[1] + lab[2] * lab[2]) * cs;
    var h = Math.atan2(lab[2], lab[1]);
    var L = tone;
    var res;
    if (C < 6) { var g0 = labOut(L, 0, 0); res = g0[0] + ',' + g0[1] + ',' + g0[2]; }
    else {
      var lo = 0, hi = C, best = labOut(L, 0, 0);
      for (var i = 0; i < 22; i++) {
        var mid = (lo + hi) / 2, c = labOut(L, mid * Math.cos(h), mid * Math.sin(h));
        var ok = c[0] >= 0 && c[0] <= 255 && c[1] >= 0 && c[1] <= 255 && c[2] >= 0 && c[2] <= 255;
        if (ok) { lo = mid; best = c; } else { hi = mid; }
      }
      res = best[0] + ',' + best[1] + ',' + best[2];
    }
    if (toneCacheN >= 512) { toneCache = {}; toneCacheN = 0; }
    toneCache[key] = res;
    toneCacheN++;
    return res;
  }
  function themeAcc(triple) {
    return toneOf(triple, isLight() ? 42 : 78, 1);
  }
  /* 选中/亮态的容器色与描边色（亮皮肤 tone 92 / 暗皮肤 tone 26，chroma 压到一半） */
  function accContainer(triple) {
    return toneOf(triple, isLight() ? 92 : 26, 0.5);
  }
  function accLine(triple) {
    return toneOf(triple, isLight() ? 62 : 58, 0.5);
  }
  /* 旧实现（明亮皮肤把亮度压到 0.36）已删：tone 引擎（toneOf）本来就按皮肤亮度输出，
     这套 HSL 压暗分支没人调用，留着只会让 lint 与阅读都多一堆死代码。 */

  function visibleRooms(rooms, hidden) {
    var out = [];
    var hid = hidden || [];
    for (var i = 0; i < (rooms || []).length; i++) {
      var r = rooms[i];
      if (!r || !r.id) continue;
      if (hid.indexOf(r.id) > -1) continue;
      out.push(r);
    }
    return out;
  }

  function roomById(id) {
    for (var i = 0; i < cfg.rooms.length; i++) if (cfg.rooms[i].id === id) return cfg.rooms[i];
    return null;
  }

  /* ---------- 编辑：默认不添加任何设备 ----------
     编辑状态存在 localStorage['hc.edit']：
       added  { "实体ID": 1 }                  —— 用户手动加进来的卡（默认一张都没有）
       hidden { "实体ID": 1 }                  —— 用户从这块屏上移除掉的卡（优先生效）
       order  [ "实体ID", ... ]                 —— 自定义顺序（只决定先后，与列数无关）
       span   { "实体ID": 2|3 }                 —— 这张卡横跨几列（不写就是 1）
     「默认不添加任何设备」：allCards=false 时，没在 added 里的设备一律不显示。
     「显示全部设备」(allCards=true) 时 added 是空的、所有设备都会出来，
     此时移除只能靠 hidden —— 否则点「✕ 移除」等于什么也没发生。 */
  var EDIT_KEY = 'hc.edit';

  function readEdit() {
    var o = null;
    try { o = JSON.parse(storeRaw('edit') || 'null'); } catch (e) { }
    if (!o || typeof o !== 'object') o = {};
    return {
      added: (o.added && typeof o.added === 'object') ? o.added : {},
      hidden: (o.hidden && typeof o.hidden === 'object') ? o.hidden : {},
      order: Array.isArray(o.order) ? o.order.slice() : [],
      span: (o.span && typeof o.span === 'object') ? o.span : {},
      rows: (o.rows && typeof o.rows === 'object') ? o.rows : {},
      /* 手动加回面板的实体（自动布局默认不选的，例如按钮、无 device_class 的传感器）：
         自动布局每次重建都会把 cfg.rooms 覆盖掉，所以要把这些卡记下来再补回去 */
      extra: (o.extra && typeof o.extra === 'object') ? o.extra : {},
      /* 手动指定的 1×1 卡模板：entity -> 'read'（大字读数）/'control'（圆钮控制），缺省自动 */
      templates: (o.templates && typeof o.templates === 'object') ? o.templates : {},
      /* 每张卡手选的卡风格插件（编辑态→风格）：entity -> plugin id */
      pid: (o.pid && typeof o.pid === 'object') ? o.pid : {}
    };
  }

  function writeEdit(e) {
    S.edit = null;
    storeWrite('edit', JSON.stringify(e || {}));
  }

  function editState() {
    if (!S.edit) S.edit = readEdit();
    return S.edit;
  }

  function cardVisible(entity) {
    /* 手动移除过的卡：不管哪种模式都不再显示（allCards 模式下 added 是空的，
       光删 added 等于没删，所以要用 hidden 记住「这张我不要」） */
    if (editState().hidden[entity]) return false;
    var p = prefs();
    if (p.allCards) return true;
    return !!editState().added[entity];
  }

  /** 卡片横跨几列（1~N），编辑里可改；没改过的按设备类型给默认值（照米家） */
  function cardSpan(entity, cols, tile) {
    var ex = editState().span[entity];
    var n = ex === undefined ? defaultCellW(tile || tileByEntity(entity)) : num(ex, 1);
    if (n < 1) n = 1;
    if (cols && n > cols) n = cols;
    return n;
  }

  /* 默认尺寸（照米家）：摄像头、温湿度计是 2×2 大件；能调光的灯是 2×1（读数 + 亮度条）；
     其余（开关、按钮、场景、普通传感器）都是 1×1 方格。用户在编辑里改过则以用户为准。 */
  /* 尺寸声明消费口：顶层 sizes 优先，meta.sizes 兜底（插件只写 meta 也认） */
  function declSizes(d) {
    if (!d) return null;
    if (d.sizes && d.sizes.length) return d.sizes;
    if (d.meta && d.meta.sizes && d.meta.sizes.length) return d.meta.sizes;
    return null;
  }
  function defaultCellW(tile) {
    if (!tile) return 1;
    /* 插件声明的尺寸规格优先（小米式卡片规格） */
    var ps = declSizes(HC.find(tile));
    if (ps) return num(ps[0][0], 1);
    if (tile.type === 'camera' || tile.type === 'climate') return 2;
    if (tile.type === 'light') {
      /* 亮度条要靠实时属性判断：首屏渲染时 tile.attributes 可能还是空的 */
      var la = attrsOf(tile.entity);
      /* 灯组先看成员：必须在「attrs 空就回退 tile.attributes」之前判，否则成员被覆盖丢光 */
      if (la && (la.entity_members || []).length) return 2;
      if (la && la.supported_color_modes == null && la.brightness == null) la = tile.attributes || {};
      la = la || {};
      if (hasBrightness(la)) return 2;
    }
    return 1;
  }
  function defaultCellH(tile) {
    if (!tile) return 1;
    var psH = declSizes(HC.find(tile));
    if (psH) return num(psH[0][1], 1);
    if (tile.type === 'camera' || tile.type === 'climate') return 2;
    if (tile.type === 'light') {
      var laH = attrsOf(tile.entity);
      if (laH && (laH.entity_members || []).length) return 2;   /* 灯组矩阵占两行 */
    }
    return 1;
  }

  function tileByEntity(entity) {
    /* 实体 → 卡片的 O(1) 索引（renderGrid 里建），状态推送每秒多次，别每次线性扫 */
    if (S.tileMap && S.tileMap[entity]) return S.tileMap[entity];
    var list = S.items || [];
    for (var i = 0; i < list.length; i++) {
      if (list[i].tile && list[i].tile.entity === entity) return list[i].tile;
    }
    return null;
  }

  /** 卡片占几行：0.5 = 半高（只有一排图标+名称的「条」），1 = 方格，2 = 双高。
      编辑里改过就按改的，没改过按设备类型默认 */
  function cellRows(tile) {
    /* tile 找不到（测试里没有 S.items，或实体刚消失）时按 1 行走，不抛异常 */
    if (!tile) return 1;
    var ex = editState().rows && editState().rows[tile.entity];
    var n = ex === undefined ? defaultCellH(tile) : num(ex, 1);
    if (n < 0.75) n = 0.5;
    else if (n < 1.5) n = 1;
    else n = 2;
    return n;
  }
  function rowSpan(entity) {
    return cellRows(tileByEntity(entity));
  }

  /** 宽度档位：1× / 2× / 整行（照米家的两档 + 一整行，不再铺 3× 4× 长条） */
  function spanOptions(cols) {
    var n = num(cols, 4);
    if (n < 1) n = 1;
    if (n > 6) n = 6;
    var out = [{ v: 1, t: '1×' }];
    if (n >= 2) out.push({ v: 2, t: '2×' });
    if (n > 2) out.push({ v: n, t: '整行' });
    return out;
  }

  /** 宽度标签：整行（= 当前列数）显示「整行」，其余显示 N× */
  function spanText(v, cols) {
    var n = num(v, 1);
    var c = num(cols, 4);
    if (c > 1 && n >= c) return '整行';
    return n + '×';
  }

  /** 排序：先按自定义顺序，没排过的按「设备名/实体名」稳定排序，保证切列数不会乱 */
  function sortCards(list) {
    var ord = editState().order, pos = {};
    for (var i = 0; i < ord.length; i++) pos[ord[i]] = i;
    /* 比较键先算好存下来：比较器每次拼 name+entity，一帧排序要拼几十次 */
    for (var j = 0; j < list.length; j++) {
      list[j]._k = (list[j].tile.name || '') + '\u0000' + list[j].tile.entity;
      list[j]._p = pos[list[j].tile.entity] === undefined ? 1e9 : pos[list[j].tile.entity];
    }
    list.sort(function (a, b) {
      if (a._p !== b._p) return a._p - b._p;
      return a._k < b._k ? -1 : (a._k > b._k ? 1 : 0);
    });
    return list;
  }

  function itemsFor(room) {
    var out = [];
    if (S.real && !S.layoutReady) return out;
    if (room === 'all') {
      visibleRooms(cfg.rooms, hiddenRooms()).forEach(function (r) {
        r.tiles.forEach(function (t) { out.push({ tile: t, room: r.name }); });
      });
    } else {
      var r = roomById(room) || visibleRooms(cfg.rooms, hiddenRooms())[0] || cfg.rooms[0];
      r.tiles.forEach(function (t) { out.push({ tile: t, room: '' }); });
    }
    var p = prefs();
    out = out.filter(function (it) {
      var t = it.tile || {};
      if (!cardVisible(t.entity)) return false;
      if (!p.sensors && t.type === 'sensor') return false;
      if (p.offline && isNa(stateOf(t.entity))) return false;
      return true;
    });
    /* 同一个实体只画一张：历史配置里可能残留重复 tile（同一实体在两个房间、
       或「移除又加回」的旧版本留下的第二份），不在这里挡住就会一张操作影响两张。 */
    var seen = {};
    out = out.filter(function (it) {
      var id = it.tile && it.tile.entity;
      if (!id) return true;
      if (seen[id]) return false;
      seen[id] = 1;
      return true;
    });
    return sortCards(out);
  }

  /** 每行几张：直接用内联样式写死列数，不依赖 .cols-N 类（跨列卡让网格列数卡住时也不至于塌） */
  /** 卡片大小 → 行高。照米家：1×1 是正方形，行高 = 列宽（老 WebView 没有 aspect-ratio，
      只能按网格实际宽度算一次；窗口尺寸/列数变了再算）。 */
  var ROW_GAP = 12;
  function rowHeight(cols) {
    var c = num(cols, num(prefs().cols, 4));
    if (c < 1) c = 4;
    var gap = ROW_GAP;
    var w = el.grid ? el.grid.clientWidth : 0;
    if (!w) w = (window.innerWidth || 1024) - 48;
    var h = Math.floor((w - gap * (c - 1)) / c);
    /* 7 列以上格子本来就窄，正方形行高也跟着降（否则卡片会变成长条、字撑不进去） */
    if (h < (c >= 7 ? 96 : 120)) h = c >= 7 ? 96 : 120;
    if (h > 420) h = 420;
    return h;
  }

  /** 每行几张：3~10 是设置页给的范围，越界（老归档里的怪值）回落 4 */
  function colCount(v) {
    var c = num(v, 4);
    if (c < 3 || c > 10) c = 4;
    return c;
  }

  function setColumns(node, cols) {
    if (!node) return;
    var manyCols = cols >= 7;          /* 7 列以上：单元格窄到不能再用 6 列的下限，几何按真实格子算 */
    /* 网格的行单位是「半行」：1×1 卡跨 2 个单位，半高卡跨 1 个。
       这样半高卡正好是 1×1 的一半（两份半高 + 一道行距 = 一个 1×1）。 */
    var h = rowHeight(cols);
    var unit = Math.round((h - ROW_GAP) / 2);
    /* 半高卡上的文字按比例推，单位太小字就没法读；7 列以上格子本来就小，下限跟着降 */
    var unitMin = manyCols ? 48 : 90;
    if (unit < unitMin) unit = unitMin;
    var w = el.grid ? el.grid.clientWidth : 0;
    if (!w) w = (window.innerWidth || 1024) - 48;
    var cellW = Math.floor((w - ROW_GAP * (cols - 1)) / cols);
    var cellWMin = manyCols ? 48 : 140;
    if (cellW < cellWMin) cellW = cellWMin;
    if (cellW > 460) cellW = 460;
    var size = prefs().size;
    var k = size === 'sm' ? 0.86 : size === 'lg' ? 1.14 : 1;
    node.style.gridTemplateColumns = 'repeat(' + cols + ', minmax(0, 1fr))';
    node.style.gridAutoFlow = 'row';
    node.style.gridAutoRows = unit + 'px';
    node.style.gridTemplateRows = 'repeat(auto-fill, ' + unit + 'px)';
    /* 图标/旋钮/进度条是 calc(var(--fsz) * 比例)（小卡与半高卡的几何走 --fsz-t）：换设备、改列数、
       改「卡片大小」只改几何变量，图形自己跟着缩放，「占卡片 80%」的填充感靠这条保住。
       基准取「卡片内容盒的短边」，再钳到 [174,300]：下限是按平板 2 原来的写死值标定的，
       所以字不会再比改之前小；平板 5 的卡有 ~360px，上限 300 挡住「大卡装不下」。老 WebView 没有 clamp()/max()，钳只能在这里做。
       7 列以上格子比 174 还窄，硬撑 174 会让内容和图标顶出卡片，所以下限换成按真实格子算（96 起）。 */
    var padN = manyCols ? 18 : (cols === 6 ? 24 : 28);
    var fszFloor = manyCols ? 120 : 174;
    var base = manyCols ? (Math.min(cellW, h) - padN) : (h - padN);
    var fsz = Math.round(Math.min(300, Math.max(fszFloor, base * k)));
    /* 小卡与半高卡的几何走 --fsz-t：下限 90 也按原来的写死值标定（小卡数值 34px、半高卡名字 13.5px） */
    var fszTFloor = manyCols ? 72 : 90;
    var fszT = Math.round(Math.min(120, Math.max(fszTFloor, (unit - 20) * k * 1.1)));
    /* 文字按「角色」定档（业界 type scale 的规矩：同屏同角色一个字号，卡片大小不改字）：
       --fsz-n 名字（宽卡/小卡/半高卡同一个）、--fsz-v 数值读数（全模板同一个）、
       --fsz-s 辅助行（房间/状态/单位/半高读数）。2×2 气候数值是 CSS 里唯一保留的 Display 档。
       下限标定：平板 2 6 列 sm（fsz 174 / fszT 90）→ 名字 15px、数值 34px、辅助 12px，正是改之前的写死值。 */
    var fszN = Math.round(fsz * .086);
    var fszV = Math.round(fszT * .38);
    var fszS = Math.round(fsz * .068);
    if (manyCols) {
      /* 7 列以上的格子按比例推出来只有 8~9px，读不了；三个角色档各给一个下限。
         同一屏同一个角色只能有一个字号（type scale 的规矩），所以 7~10 列统一 14/30/10，
         正好接在 6 列 15/34/12 下面一档。 */
      fszN = Math.max(fszN, 14);
      fszV = Math.max(fszV, 30);
      fszS = Math.max(fszS, 10);
    }
    node.style.setProperty('--fsz-n', fszN + 'px');
    node.style.setProperty('--fsz-v', fszV + 'px');
    node.style.setProperty('--fsz-s', fszS + 'px');
    /* 字号无级调节：重写完行内值后马上乘回用户缩放 */
    var _fk = num(prefs().fontScale, 100);
    if (_fk !== 100) {
      node.style.setProperty('--fsz-n', Math.round(fszN * _fk / 100) + 'px');
      node.style.setProperty('--fsz-v', Math.round(fszV * _fk / 100) + 'px');
      node.style.setProperty('--fsz-s', Math.round(fszS * _fk / 100) + 'px');
    }

    node.style.setProperty('--cellw', cellW + 'px');
    node.style.setProperty('--cellh', h + 'px');
    node.style.setProperty('--unit', unit + 'px');
    node.style.setProperty('--k', String(k));
    node.style.setProperty('--fsz', fsz + 'px');
    node.style.setProperty('--fsz-t', fszT + 'px');
    node.setAttribute('data-cols', String(cols));
    node.setAttribute('data-size', prefs().size || 'md');
  }

  /** 只改「每行几张/卡片大小」时用：换类名，不重建 60~70 张卡片 */
  function gridClassOnly() {
    if (!el.grid) return;
    var pf = prefs();
    var cols = colCount(pf.cols);
    var size = (pf.size === 'sm' || pf.size === 'lg') ? pf.size : 'md';
    var items = S.items || [];
    setColumns(el.grid, cols);
    el.grid.className = items.length ? ('grid cols-' + cols + ' size-' + size + (items.length > 8 ? ' dense' : '') + (S.editing ? ' editing' : '')) : 'grid';
    placeTiles(cols);
  }

  /* 卡片摆位：一个「带」= 一个 1×1 的高度（两行半格），带内从左到右找位置。
     半高卡（½）优先塞进同一列的下半格 —— 这样「客厅灯 + 插线板」能叠在一个 1×1 的框里；
     CSS 的自动排版永远横着铺（r1c1 之后是 r1c2，不是 r2c1），塞不出这种效果，所以位置在这里显式算。
     纯函数式的顺序推进：只读 DOM 类名（span-N / half / rows-2），不碰状态，重复调用结果一样。 */
  function placeTiles(colsArg) {
    if (!el.grid) return;
    var cols = colCount(colsArg != null ? colsArg : prefs().cols);
    var kids = el.grid.children;
    var bands = [];
    function band(b) {
      if (!bands[b]) {
        var row = [];
        for (var c = 0; c < cols; c++) row.push([false, false]);
        bands[b] = row;
      }
      return bands[b];
    }
    function free(b, c, r, cs, need) {
      if (c + cs > cols || r + need > 2) return false;
      var row = band(b);
      for (var x = c; x < c + cs; x++) {
        for (var y = r; y < r + need; y++) if (row[x][y]) return false;
      }
      return true;
    }
    function take(b, c, r, cs, need) {
      var row = band(b);
      for (var x = c; x < c + cs; x++) {
        for (var y = r; y < r + need; y++) row[x][y] = true;
      }
      /* 双高卡跨两个带：把下一个带也占上 */
      if (need === 4) take(b + 1, c, 0, cs, 2);
    }
    var cur = 0;
    for (var i = 0; i < kids.length; i++) {
      var node = kids[i];
      var cls = ' ' + node.className + ' ';
      var cs = 1;
      var mt = cls.match(/ span-([1-6]) /);
      if (mt) cs = num(mt[1], 1);
      if (cs > cols) cs = cols;
      var need = 2;                       /* 半行单位：1×1 = 2 */
      if (cls.indexOf(' half ') >= 0) need = 1;
      else if (cls.indexOf(' rows-2 ') >= 0) need = 4;
      var b = cur, c = -1, r = 0;
      for (;;) {
        if (need === 4) {
          /* 双高卡要两整带：找一个空带（当前带非空就往后挪） */
          for (c = 0; c < cols && c + cs <= cols; c++) {
            if (free(b, c, 0, cs, 2) && free(b + 1, c, 0, cs, 2)) break;
          }
          if (c + cs > cols) c = -1;
          r = 0;
        } else if (need === 1) {
          /* 先找「这一列上半格已占、下半格还空」的，叠进去 */
          for (c = 0; c < cols && c + cs <= cols; c++) {
            if (free(b, c, 1, cs, 1) && !free(b, c, 0, cs, 1)) { r = 1; break; }
          }
          if (c + cs > cols) {
            for (c = 0; c < cols && c + cs <= cols; c++) {
              if (free(b, c, 0, cs, 1)) { r = 0; break; }
            }
            if (c + cs > cols) c = -1;
          }
        } else {
          for (c = 0; c < cols && c + cs <= cols; c++) {
            if (free(b, c, 0, cs, 2)) break;
          }
          if (c + cs > cols) c = -1;
          r = 0;
        }
        if (c >= 0) break;
        b++;                              /* 这一带放不下，往下开新带 */
      }
      cur = b;
      take(b, c, r, cs, need);
      node.style.gridColumn = (c + 1) + ' / span ' + cs;
      node.style.gridRow = (b * 2 + r + 1) + ' / span ' + need;
    }
  }

  function renderGrid(force) {
    if (!S.firstGridAt) { S.firstGridAt = Date.now(); actLog('first grid ' + (S.firstGridAt - BOOT_T0) + 'ms'); }
    S.renderCount = (S.renderCount || 0) + 1;
    sparkNodes = null;              /* 旧的曲线节点全没了，按 id 的节点表要作废 */
    camNodes = null;                /* 缩略图节点缓存同理由 renderGrid 作废 */
    var items = itemsFor(S.room);
    /* 入场动画只在「卡片集合变了」时播（加卡/删卡/换房间）：拖拽落位、拉大改尺寸
       只是同集合换位，重建后全卡再淡入一遍 = 用户看到的「所有卡片闪一下」 */
    var entKey = items.map(function (it) { return it.tile.entity; }).sort().join(',');
    var freshGrid = entKey !== S.entKey;
    S.entKey = entKey;
    var sig = S.room + '|' + (S.editing ? 'E' : 'N') + '|' + items.map(function (it) {
      return it.tile.entity + ':' + cardSpan(it.tile.entity, num(prefs().cols, 4), it.tile) + 'x' + cellRows(it.tile);
    }).join(',');
    S.items = items;
    /* 实体 → 卡片 / 下标 的 O(1) 索引，供 tileByEntity / updateByEntity 用；每次渲染只建一次 */
    var tileMap = {}, tileIndex = {};
    for (var ti = 0; ti < items.length; ti++) {
      var te = items[ti].tile && items[ti].tile.entity;
      if (te) { tileMap[te] = items[ti].tile; tileIndex[te] = ti; }
    }
    S.tileMap = tileMap;
    S.tileIndex = tileIndex;
    if (!force && sig === S.sig) {
      for (var i = 0; i < items.length; i++) updateTile(S.tileEls[i], items[i]);
      return;
    }
    S.sig = sig;
    if (!items.length) {
      var hint;
      if (!prefs().allCards && !editAddCount()) {
        hint = '<div class="empty-main">还没有添加设备</div>';
      } else if (S.real && !S.layoutReady) {
        hint = '<div class="empty-main">正在连接 Home Assistant…</div>';
      } else {
        hint = '<div class="empty-main">这里还没有设备</div>';
      }
      /* 编辑模式：即使一张都没有，也要能进编辑去加 */
      if (S.editing) hint = '<div class="empty-main">还没有卡片</div>' +
        '<button class="btn primary empty-add" data-act="edit-add">＋ 添加卡片</button>';
      var eCols = colCount(prefs().cols);
      el.grid.className = 'grid cols-' + eCols + (S.editing ? ' editing' : '');
      setColumns(el.grid, eCols);
      el.grid.innerHTML = '<div class="empty">' + hint + '</div>';
      S.tileEls = [];
      renderEditBar();
      return;
    }
    /* 超过两屏（8 张）就切成可滚动网格，行高固定，往下滑还能看到剩下的 */
    var pf = prefs();
    var cols = colCount(pf.cols);
    var size = (pf.size === 'sm' || pf.size === 'lg') ? pf.size : 'md';
    el.grid.className = 'grid cols-' + cols + ' size-' + size + (items.length > 8 ? ' dense' : '') + (S.editing ? ' editing' : '');
    var html = '';
    for (var k = 0; k < items.length; k++) html += tileHtml(items[k]);
    /* 编辑模式：末尾留一个「+」空格子，点它从列表里挑设备 */
    if (S.editing) html += '<button class="tile t-empty" id="addTile" data-act="edit-add">＋ 添加卡片</button>';
    el.grid.innerHTML = html;
    /* 入场交错：给每张卡写序号，CSS 用 --i 算延迟；下一帧移除 enter 让动画只播一次 */
    for (var gi = 0; gi < el.grid.children.length; gi++) el.grid.children[gi].style.setProperty('--i', gi);
    if (freshGrid) el.grid.className += ' enter';   /* 同集合换位不播入场，防全卡闪 */
    S.tileEls = [];
    setColumns(el.grid, cols);
    /* 首帧网格可能还没量到真实宽度，下一拍按列宽再算一次正方形行高 */
    setTimeout(function () { if (el.grid) setColumns(el.grid, cols); }, 0);
    for (var j = 0; j < el.grid.children.length; j++) {
      if (el.grid.children[j].id === 'addTile') continue;
      S.tileEls.push(el.grid.children[j]);
    }
    for (var m = 0; m < items.length; m++) updateTile(S.tileEls[m], items[m]);
    placeTiles(cols);
    if (S.bulk) paintPicked();
    if (hasCamTile()) setTimeout(camPaint, 30);
    setTimeout(sparkPaint, 60);
    /* 入场动画播完就摘掉 enter，避免后续状态推送重触发 */
    setTimeout(function () { if (el.grid) el.grid.classList.remove('enter'); }, 600);
    renderEditBar();
    if (!S.editing) return;
    if (S.tileSelItem) {
      var keep = S.tileSelItem;
      S.tileSel = null;
      var again = findItem(keep.tile.entity);
      if (again) {
        for (var n = 0; n < S.tileEls.length; n++) {
          if (S.tileEls[n].getAttribute('data-entity') === keep.tile.entity) { selectTile(S.tileEls[n], again); break; }
        }
      }
    }
  }

  /* ---------- 编辑模式 ---------- */

  /** 当前 HA 里所有可放的设备（真实模式的 registry / mock 模式的 cfg.rooms），不按「已添加」过滤 */
  /* 「添加卡片」用的候选：优先用布局给的全量列表（连被默认规则筛掉的按钮/
     无 device_class 的传感器也在内）；拿不到时退回房间里的卡片（测试/离线兜底）。 */
  function pickerCards() {
    var all = S.allTiles;
    if (all && all.length) {
      var seen = {}, out = [];
      all.forEach(function (t) {
        if (!t || !t.entity || seen[t.entity]) return;
        seen[t.entity] = 1;
        out.push({ tile: t, room: t.areaName || '' });
      });
      return out;
    }
    return allCards();
  }

  function pickerDevices() {
    var list = pickerCards(), devs = [], byKey = {};
    list.forEach(function (it) {
      var key = String(it.tile.dev_id || '__none__');
      if (!byKey[key]) {
        byKey[key] = { key: key, name: key === '__none__' ? '其它设备' : (it.tile.dev || '未命名设备'), ents: [] };
        devs.push(byKey[key]);
      }
      byKey[key].ents.push(it);
    });
    devs.sort(function (a, b) {
      if (a.key === '__none__') return 1;
      if (b.key === '__none__') return -1;
      return String(a.name).localeCompare(String(b.name));
    });
    return devs;
  }

  function allCards() {
    var out = [];
    if (S.real && !S.layoutReady) return out;
    visibleRooms(cfg.rooms, hiddenRooms()).forEach(function (r) {
      (r.tiles || []).forEach(function (t) { if (t && t.entity) out.push({ tile: t, room: r.name }); });
    });
    var seen = {};
    return out.filter(function (it) {
      if (seen[it.tile.entity]) return false;
      seen[it.tile.entity] = 1;
      return true;
    });
  }

  function editAddCount() {
    var e = editState(), n = 0;
    for (var k in e.added) if (e.added[k]) n++;
    return n;
  }

  function editAddAll(all) {
    var e = editState(), list = allCards();
    e.added = {};
    e.hidden = {};
    /* 全部加上 = 清掉所有 hidden；全部清空 = 把当前所有卡记成 hidden（「显示全部设备」下才真的会空） */
    if (all) list.forEach(function (it) { e.added[it.tile.entity] = 1; });
    else list.forEach(function (it) { e.hidden[it.tile.entity] = 1; });
    e.order = list.map(function (it) { return it.tile.entity; });
    writeEdit(e);
    actLog('edit all=' + (all ? list.length : 0));
    renderGrid(true);
    if (S.sheetShow === 'edit') paintSheet(editSheetHtml());
    else if (S.sheetShow === 'add') refreshAddRows();
  }

  function editToggle(entity) {
    var on = !cardVisible(entity);
    setCardVisible(entity, on);
    actLog('edit toggle ' + entity + ' -> ' + (on ? 'on' : 'off'));
    renderGrid(true);
    /* 只有编辑帮助面板打开时才重写它；否则会把选中的卡片工具条/内容顶掉 */
    if (S.sheetShow === 'edit') paintSheet(editSheetHtml());
  }

  /** 卡片在「当前顺序」里前后挪一格（跨房间也按顺序数组来，切列数不会乱） */
  function editMove(entity, dir) {
    var e = editState();
    var list = allCards();
    var order = e.order.slice();
    var seen = {};
    order.forEach(function (id) { seen[id] = 1; });
    list.forEach(function (it) { if (!seen[it.tile.entity]) order.push(it.tile.entity); });
    var i = order.indexOf(entity);
    if (i < 0) return;
    var j = i + (dir > 0 ? 1 : -1);
    if (j < 0 || j >= order.length) return;
    if (e.added[entity] === undefined) e.added[entity] = 1;
    if (e.added[order[j]] === undefined) e.added[order[j]] = 1;
    var tmp = order[i]; order[i] = order[j]; order[j] = tmp;
    e.order = order;
    writeEdit(e);
    actLog('edit move ' + entity + ' ' + dir);
    renderGrid(true);
    paintSheet(editSheetHtml());
  }

  /** 拖放落位：把 entity 插到 target 前面/后面（纯函数，离线单测直接测）
   *  order 是全局顺序（跨房间共用一个数组），所以只动 entity 这一项，
   *  其它房间那些条目位置不变 —— 切房间、切列数都不会把别人的排列打乱。 */
  function orderForDrop(order, entity, target, after) {
    if (!entity || !target || entity === target) return order.slice();
    var out = order.slice();
    var from = out.indexOf(entity);
    if (from >= 0) out.splice(from, 1);
    var ti = out.indexOf(target);
    if (ti < 0) { return order.slice(); }
    out.splice(after ? ti + 1 : ti, 0, entity);
    return out;
  }

  /** 松手后真正落位：把当前可见顺序里的实体补齐进 order，写入并重绘 */
  function editDrop(entity, target, after) {
    if (!entity || !target || entity === target) return false;
    window.__lastDrop = { entity: entity, target: target, after: !!after };   /* 测试用：看最后一笔落在哪 */
    var e = editState();
    var order = e.order.slice();
    /* 还没进 order 的（新加/没排过的）先补到末尾，否则 indexOf 落空、拖了没反应 */
    S.items.forEach(function (it) {
      var id = it.tile.entity;
      if (order.indexOf(id) < 0) order.push(id);
    });
    var next = orderForDrop(order, entity, target, after);
    if (next.join('\u0000') === order.join('\u0000')) return false;
    e.order = next;
    if (e.added[entity] === undefined) e.added[entity] = 1;
    writeEdit(e);
    actLog('edit drop ' + entity + (after ? ' after ' : ' before ') + target);
    renderGrid(true);
    if (S.sheetShow === 'edit') paintSheet(editSheetHtml());
    return true;
  }

  /** 卡片占几列（1/2/3），列数不够时压到当前列数 */
  function editSpan(entity, n) {
    var e = editState();
    var cols = num(prefs().cols, 4);
    var v = num(n, 1);
    if (v > cols) v = cols;
    if (v <= 1) delete e.span[entity]; else e.span[entity] = v;
    writeEdit(e);
    actLog('edit span ' + entity + ' ' + v);
    renderGrid(true);
    paintSheet(editSheetHtml());
  }

  /* ---------- 添加卡片（类似手机桌面：点「+」从列表里挑） ---------- */
  function entTypeText(tile) {
    var T = { light: '灯', switch: '开关', cover: '窗帘', climate: '空调', camera: '摄像头',
      sensor: '传感器', button: '按钮', lock: '门锁', number: '数值', select: '选项', text: '文本' };
    return T[tile.type] || tile.type || '实体';
  }

  function addSheetHtml() {
    var devs = pickerDevices();
    var cur = S.addDev == null ? '' : String(S.addDev);
    var h = '';
    if (!cur) {
      /* 一级：设备列表。点某台设备进二级，勾选它下面具体哪些实体上墙 */
      h += '<div class="cfg-head">添加卡片</div>' +
        '<input class="rn-in" type="text" data-role="add-search" placeholder="搜索设备/实体" value="' + esc(S.addSearch || '') + '" style="margin:8px 0">';
      if (!devs.length) {
        h += '<div class="cfg-desc">' + (S.real && !S.layoutReady ? '正在读取设备…' : '还没有读到任何设备（先连上 Home Assistant）') + '</div>';
      } else {
        h += '<div class="ed-list">';
        devs.forEach(function (d) {
          var on = d.ents.filter(function (it) { return cardVisible(it.tile.entity); }).length;
          h += '<button class="ed-dev' + (on === d.ents.length && on > 0 ? ' on' : '') + '" data-act="add-open:' + esc(d.key) + '">' +
            '<span class="ed-box">' + (on ? '✓' : '') + '</span>' +
            '<span class="ed-name">' + esc(d.name) + '</span>' +
            '<span class="ed-id">' + on + ' / ' + d.ents.length + ' 个实体</span></button>';
        });
        h += '</div>';
      }
      h += '<div class="cfg-actions">' +
        '<button class="btn" data-act="add-room">加本房间全部</button>' +
        '<button class="btn primary" data-act="add-done">完成</button>' +
        '</div>';
      return h;
    }
    /* 二级：这台设备下的实体勾选 */
    var d = null;
    devs.forEach(function (x) { if (String(x.key) === cur) d = x; });
    if (!d) { S.addDev = ''; return addSheetHtml(); }
    var onCount = d.ents.filter(function (it) { return cardVisible(it.tile.entity); }).length;
    h += '<div class="cfg-head">' + esc(d.name) + '</div>' +
      '<input class="rn-in" type="text" data-role="add-search" placeholder="搜索实体" value="' + esc(S.addSearch || '') + '" style="margin:8px 0">' +
      '<div class="ed-list">';
    d.ents.forEach(function (it) {
      var on = cardVisible(it.tile.entity);
      var meta = entTypeText(it.tile) + (it.tile.unit ? ' · ' + it.tile.unit : '');
      h += '<button class="ed-row ed-sub' + (on ? ' on' : '') + '" data-act="add-toggle:' + esc(it.tile.entity) + '">' +
        '<span class="ed-box">' + (on ? '✓' : '') + '</span>' +
        '<span class="ed-name">' + esc(displayName(it.tile)) + '</span>' +
        '<span class="ed-id">' + esc(meta) + '</span></button>';
    });
    h += '</div>';
    h += '<div class="cfg-actions">' +
      '<button class="btn" data-act="add-back">返回设备</button>' +
      '<button class="btn" data-act="add-device:' + esc(d.key) + '">' + (onCount === d.ents.length ? '本设备全部去掉' : '本设备全部加入') + '</button>' +
      '<button class="btn primary" data-act="add-done">完成</button>' +
      '</div>';
    return h;
  }

  function spanSheetHtml(item) {
    var cols = num(prefs().cols, 4);
    var cur = cardSpan(item.tile.entity, 99);
    var h = '<div class="cfg-head">卡片宽度</div>' +
      '' +
      '<div class="ed-list">';
    spanOptions(cols).forEach(function (o) {
      var on = o.v === cur;
      h += '<button class="ed-row' + (on ? ' on' : '') + '" data-act="card-span-set:' + o.v + '">' +
        '<span class="ed-box">' + (on ? '✓' : '') + '</span>' +
        '<span class="ed-name">' + o.t + '</span>' +
        '<span class="ed-id">占 ' + o.v + ' / ' + cols + ' 列</span></button>';
    });
    h += '</div>' +
      '<div class="cfg-actions"><button class="btn primary" data-act="span-close">返回</button></div>';
    return h;
  }

  function pcfgSheetHtml(pid, card) {
    var d = null;
    for (var i = 0; i < HC.defs.length; i++) if (HC.defs[i].id === pid) { d = HC.defs[i]; break; }
    var cfg = HC.cfg(pid, card);
    var h = '<div class="cfg-head">' + esc((d && d.name) || pid) + ' 设置</div><div class="ed-list">';
    pcfgDef(pid).forEach(function (s) {
      h += '<div class="ed-row"><span class="ed-name">' + esc(s.n) + '</span></div>' +
        '<div class="cfg-row" style="margin-top:4px">';
      (s.o || []).forEach(function (o) {
        var on = String(cfg[s.k]) === String(o[0]);
        h += '<button class="chip' + (on ? ' active' : '') + '" data-act="pcfg-set:' + esc(pid) + ':' + esc(card || '') + ':' + esc(s.k) + ':' + esc(o[0]) + '">' + esc(o[1] != null ? o[1] : o[0]) + '</button>';
      });
      h += '</div>';
    });
    h += '</div>';
    return h;
  }
  function openCfgSheet(pid, card) {
    if (!pid) return;
    S.sheetShow = 'pcfg';
    S.pcfgPid = pid;
    S.pcfgCard = card || '';
    el.sheetInner.innerHTML = pcfgSheetHtml(pid, card);
    if (el.sheetInner) el.sheetInner.scrollTop = 0;
    S.sheetOpenedAt = Date.now();
    /* 插件设置要边改边看卡面效果：不冻网格、不压遮罩，背景卡面保持可见 */
    el.sheet.className = 'sheet show';
    actLog('cfg sheet open ' + pid);
  }

  function openSpanSheet(item) {
    if (!item) return;
    S.sheetShow = 'span';
    S.sheetItem = item;
    S.sheetEntity = item.tile.entity;
    el.sheetInner.innerHTML = spanSheetHtml(item);
    if (el.sheetInner) el.sheetInner.scrollTop = 0;
    S.sheetOpenedAt = Date.now();
    freezeGrid(true);
    el.mask.className = 'mask show';
    el.sheet.className = 'sheet show';
    actLog('span sheet open ' + item.tile.entity);
  }

  /* 卡片尺寸档位：1×1 正方形、2×1、1×2、2×2（照米家的方格 + 拉伸两套） */
  function sizeSheetHtml(item) {
    var cols = num(prefs().cols, 4);
    var curC = Math.min(num(cardSpan(item.tile.entity, 99), 1), cols);
    var curR = cellRows(item.tile);
    var esp = editState();
    var explicit = esp.span[item.tile.entity] !== undefined || esp.rows[item.tile.entity] !== undefined;
    var dw = Math.min(defaultCellW(item.tile), cols);
    var dh = defaultCellH(item.tile);
    var pdef = declSizes(HC.find(item.tile));
    var defs = pdef
      ? pdef.map(function (sc) {
        return { c: num(sc[0], 1), r: num(sc[1], 1), t: num(sc[0], 1) + '×' + (num(sc[1], 1) < 1 ? '½' : num(sc[1], 1)), d: '插件声明规格' };
      })
      : [
      { c: 1, r: 0.5, t: '1×½ 半高', d: '一条：图标、名称和一个小读数' },
      { c: 1, r: 1, t: '1×1', d: '一个方格：图标、名称与主数值' },
      { c: 2, r: 1, t: '2×1', d: '横着两格：多一条亮度条或曲线' },
      { c: 1, r: 2, t: '1×2', d: '竖着两格：数值更大' },
      { c: 2, r: 2, t: '2×2', d: '四格：摄像头画面或两个读数' }
    ];
    var curTxt = curC + '×' + (curR < 1 ? '½' : curR);
    var h = '<div class="cfg-head">卡片尺寸</div>' +
      '<div class="ed-list">';
    defs.forEach(function (d) {
      var on = explicit && d.c === curC && d.r === curR;
      var off = d.c > cols;
      h += '<button class="ed-row' + (on ? ' on' : '') + '" data-act="card-size-set:' + d.c + ':' + d.r + '"' + (off ? ' disabled' : '') + '>' +
        '<span class="ed-box">' + (on ? '✓' : '') + '</span>' +
        '<span class="ed-name">' + d.t + '</span>' +
        '<span class="ed-id">' + esc(d.d) + '</span></button>';
    });
    h += '<button class="ed-row' + (!explicit ? ' on' : '') + '" data-act="card-size-default">' +
      '<span class="ed-box">' + (!explicit ? '✓' : '') + '</span>' +
      '<span class="ed-name">跟随默认</span>' +
      '<span class="ed-id">' + dw + '×' + dh + '（按设备类型给）</span></button>';
    h += '</div><div class="cfg-actions"><button class="btn primary" data-act="span-close">返回</button></div>';
    return h;
  }

  function openSizeSheet(item) {
    if (!item) return;
    S.sheetShow = 'size';
    S.sheetItem = item;
    S.sheetEntity = item.tile.entity;
    el.sheetInner.innerHTML = sizeSheetHtml(item);
    if (el.sheetInner) el.sheetInner.scrollTop = 0;
    S.sheetOpenedAt = Date.now();
    freezeGrid(true);
    el.mask.className = 'mask show';
    el.sheet.className = 'sheet show';
    actLog('size sheet open ' + item.tile.entity);
  }

  /* 换风格：同一实体可以命中多个卡片插件（像换主题），逐卡手选 */
  function styleSheetHtml(item) {
    var tile = item.tile;
    var e = editState();
    var cur = e.pid && e.pid[tile.entity];
    /* 按实体能力过滤候选：画不了的能力（无色温/无效果/无成员）就不列那张脸；
       bri 不参与过滤——没亮度的灯也仍能用光晕/光带这类脸 */
    var capsF = entityCaps(tile.entity);
    var list = HC.all(tile).filter(function (d) {
      if (!d.meta || !d.meta.caps) return true;
      for (var i = 0; i < d.meta.caps.length; i++) {
        if (d.meta.caps[i] !== 'bri' && !capsF[d.meta.caps[i]]) return false;
      }
      return true;
    });
    /* 「自动」现在不是注册序第一个，而是能力+尺寸硬过滤后按 pref 选中的那张；把当前结果亮出来 */
    var spA = cardSpan(tile.entity, num(prefs().cols, 4), tile);
    var rwA = cellRows(tile);
    var autoDef = HC.autoPick(tile, { span: spA, rows: rwA });
    var autoTxt = autoDef ? '当前：' + (autoDef.name || autoDef.id) : '按能力与尺寸匹配';
    var h = '<div class="cfg-head">卡片风格</div><div class="ed-list">';
    h += '<button class="ed-row' + (!cur ? ' on' : '') + '" data-act="card-style-auto">' +
      '<span class="ed-box">' + (!cur ? '✓' : '') + '</span>' +
      '<span class="ed-name">自动</span><span class="ed-id">' + esc(autoTxt) + '</span></button>';
    list.forEach(function (d) {
      var on = cur === d.id;
      h += '<button class="ed-row' + (on ? ' on' : '') + '" data-act="card-style-set:' + esc(d.id) + '">' +
        '<span class="ed-box">' + (on ? '✓' : '') + '</span>' +
        '<span class="ed-name">' + esc(d.name || d.id) + '</span>' +
        '<span class="ed-id">' + esc(d.id) + ' · v' + esc(d.version || '0') + '</span></button>';
    });
    h += '</div><div class="cfg-actions"><button class="btn primary" data-act="span-close">返回</button></div>';
    return h;
  }
  function setCardStyle(entity, id) {
    var e = editState();
    if (id) e.pid[entity] = id; else delete e.pid[entity];
    writeEdit(e);
    /* pid 不在 renderGrid 的 sig 里，必须 force 整网格重建，否则走 updateTile 快路径卡面不换 */
    renderGrid(true);
  }
  function openStyleSheet(item) {
    if (!item) return;
    S.sheetShow = 'style';
    S.sheetItem = item;
    S.sheetEntity = item.tile.entity;
    el.sheetInner.innerHTML = styleSheetHtml(item);
    if (el.sheetInner) el.sheetInner.scrollTop = 0;
    S.sheetOpenedAt = Date.now();
    freezeGrid(true);
    el.mask.className = 'mask show';
    el.sheet.className = 'sheet show';
    actLog('style sheet open ' + item.tile.entity);
  }

  function openAddSheet() {
    S.sheetShow = 'add';
    S.addDev = '';
    S.sheetItem = null;
    S.sheetEntity = null;
    el.sheetInner.innerHTML = addSheetHtml();
    if (el.sheetInner) el.sheetInner.scrollTop = 0;
    S.sheetOpenedAt = Date.now();
    freezeGrid(true);
    el.mask.className = 'mask show';
    el.sheet.className = 'sheet show';
    bindAddSearch();
    actLog('add sheet open');
  }

  /* 1×1 卡模板选择弹层 */
  function openTemplateSheet(item) {
    S.sheetShow = 'template';
    S.sheetItem = item;
    S.sheetEntity = null;
    S.sheetHtml = '';
    var cur = (editState().templates || {})[item.tile.entity] || 'auto';
    el.sheetInner.innerHTML = '<div class="sheet-title">卡片模板 · ' + esc(displayName(item.tile)) + '</div>' +
      '<div class="cfg-desc">1×1 小卡正中模板：大字读数适合传感器/空调，圆钮控制适合灯/开关。</div>' +
      '<div class="opts" style="margin-top:12px">' +
      '<button class="opt' + (cur === 'read' ? ' on' : '') + '" data-act="tpl-set:read">大字读数</button>' +
      '<button class="opt' + (cur === 'control' ? ' on' : '') + '" data-act="tpl-set:control">圆钮控制</button>' +
      '<button class="opt' + (cur === 'auto' ? ' on' : '') + '" data-act="tpl-auto">自动</button>' +
      '</div>';
    if (el.sheetInner) el.sheetInner.scrollTop = 0;
    freezeGrid(true);
    el.mask.className = 'mask show';
    el.sheet.className = 'sheet show';
  }

  /** 把一张卡放上屏（on=true）或从屏上拿掉；「全部设备」开不开都走这一条路。
      移除时必须记 hidden：allCards 模式下 added 本来是空的，只删 added 等于没删。 */
  function setCardVisible(entity, on) {
    var e = editState();
    if (on) {
      /* 布局默认没选中的实体：先插进房间，再记住它，这样刷新设备列表也不会丢。
         注意用 tileAnywhere（不看可见性）：移除过的卡 tile 还在房间里，
         用 tileByEntity 会以为「房间里没有」而再插一份 → 点一次出现两张。 */
      if (!tileAnywhere(entity) && S.allTiles && S.allTiles.length) {
        if (!injectTile(entity)) { toast('这个实体不在候选列表里，先刷新设备列表'); return e; }
        e.extra[entity] = 1;
      }
      delete e.hidden[entity];
      e.added[entity] = 1;
      var ord = e.order ? e.order.slice() : [];
      if (ord.indexOf(entity) < 0) ord.push(entity);
      e.order = ord;
    } else {
      delete e.added[entity];
      delete e.extra[entity];
      e.hidden[entity] = 1;
    }
    writeEdit(e);
    return e;
  }

  /** 弹层中途重画（勾选一张卡、整组开关）时保住滚动位置：
   *  整段 innerHTML 替换会重建滚动容器（.sheet-inner 和里面的 .ed-list），
   *  scrollTop 归零——用户滚到列表下面点一台设备，列表「自己跳回顶部」，
   *  没法连着往下挑。打开新弹层才回顶部（open* 里显式 scrollTop=0），
   *  中途重画一律走这里。 */
  function paintSheet(html) {
    if (!el.sheetInner) return;
    var innerTop = el.sheetInner.scrollTop;
    var lst = el.sheetInner.querySelector('.ed-list');
    var listTop = lst ? lst.scrollTop : 0;
    el.sheetInner.innerHTML = html;
    el.sheetInner.scrollTop = innerTop;
    var lst2 = el.sheetInner.querySelector('.ed-list');
    if (lst2) lst2.scrollTop = listTop;
    bindAddSearch();
  }

  /** 添加卡片列表开着时不重画列表，只就地翻勾：整段重画会重建滚动容器
   *  （跳到顶部）并打断触摸惯性滚动；就地改状态让列表「站着不动」。 */
  /* 添加面板搜索：过滤设备行/实体行；输入存在 S.addSearch，重画后恢复并再过滤 */
  function applyAddFilter() {
    if (!el.sheetInner || !el.sheetInner.querySelectorAll) return;
    var kw = String(S.addSearch || '').toLowerCase();
    var items = el.sheetInner.querySelectorAll('.ed-dev, .ed-row');
    for (var i = 0; i < items.length; i++) {
      var txt = String(items[i].textContent || '').toLowerCase();
      items[i].style.display = (!kw || txt.indexOf(kw) >= 0) ? '' : 'none';
    }
  }

  function bindAddSearch() {
    if (!el.sheetInner || !el.sheetInner.querySelector) return;
    var as = el.sheetInner.querySelector('[data-role="add-search"]');
    if (!as) return;
    as.value = S.addSearch || '';
    as.addEventListener('input', function () {
      S.addSearch = as.value;
      applyAddFilter();
    });
    applyAddFilter();
  }

  function refreshAddRows() {
    if (!el.sheetInner || !el.sheetInner.querySelectorAll) return;
    var rows = el.sheetInner.querySelectorAll('.ed-row');
    for (var i = 0; i < rows.length; i++) {
      var a = rows[i].getAttribute ? rows[i].getAttribute('data-act') || '' : '';
      if (a.indexOf('add-toggle:') !== 0) continue;
      var on = cardVisible(a.slice(11));
      rows[i].className = rows[i].className.replace(/\s*\bon\b/g, '') + (on ? ' on' : '');
      var box = rows[i].querySelector('.ed-box');
      if (box) box.innerHTML = on ? '✓' : '';
    }
    var devs = el.sheetInner.querySelectorAll('.ed-dev');
    for (var j = 0; j < devs.length; j++) {
      var act0 = devs[j].getAttribute('data-act') || '';
      /* 一级的每一行是一条进入设备的按钮（add-open:），统计的是「已选/总数」文字，重画整块更省事 */
      if (act0.indexOf('add-open:') === 0) { paintSheet(addSheetHtml()); return; }
      var key = act0.slice(11);
      var ents = deviceEntities(key);
      var allOn = ents.length > 0 && ents.every(cardVisible);
      devs[j].className = devs[j].className.replace(/\s*\bon\b/g, '') + (allOn ? ' on' : '');
      var dbox = devs[j].querySelector('.ed-box');
      if (dbox) dbox.innerHTML = allOn ? '✓' : '';
    }
  }

  /** 添加/移除一张卡；不动其它卡片的顺序。sheet 只在添加面板里时刷新 */
  function addToggle(entity) {
    var on = !cardVisible(entity);
    setCardVisible(entity, on);
    actLog((on ? 'card on ' : 'card off ') + entity);
    renderGrid(true);
    if (S.sheetShow === 'add') refreshAddRows();
  }

  /** 某台设备（dev_id）下所有可显示实体的 id 列表；无设备的实体归「__none__」 */
  function deviceEntities(key) {
    var list = pickerCards(), ents = [];
    list.forEach(function (it) {
      if ((it.tile.dev_id || '__none__') === key) ents.push(it.tile.entity);
    });
    return ents;
  }

  /** 整台设备加入 / 移除：把该 device_id 下所有可显示的实体一次全开或全关 */
  function addDeviceToggle(key) {
    var ents = deviceEntities(key);
    if (!ents.length) return;
    var allOn = ents.every(cardVisible);
    ents.forEach(function (e) { setCardVisible(e, !allOn); });
    actLog('add device ' + key + (allOn ? ' off' : ' on') + ' x' + ents.length);
    renderGrid(true);
    if (S.sheetShow === 'add') refreshAddRows();
  }

  /** 编辑模式里拖/点箭头把卡片往前或往后挪；和相邻卡片交换 */
  function moveCard(entity, dir) {
    var e = editState();
    var list = itemsFor(S.room);
    var ids = list.map(function (it) { return it.tile.entity; });
    var i = ids.indexOf(entity);
    if (i < 0) return;
    var j = i + (dir > 0 ? 1 : -1);
    if (j < 0 || j >= ids.length) return;
    var order = e.order ? e.order.slice() : [];
    /* 只把当前房间的可见顺序落到 order 的开头，其它房间的顺序保持不变 */
    var rest = order.filter(function (id) { return ids.indexOf(id) < 0; });
    ids[i] = ids[j]; ids[j] = entity;
    e.order = ids.concat(rest);
    writeEdit(e);
    actLog('move ' + entity + ' ' + dir);
    renderGrid(true);
  }

  /** 磁贴式拉伸：一次写入列跨度（1..N）与行跨度（1..2）。
      1 也要写进去——「显式选了 1×1」和「从没选过、走设备类型默认」是两回事，
      否则把可调光灯（默认 2×1）改成 1×1 会被默认表又拉回 2×1。 */
  function resizeCard(entity, c, r) {
    var e = editState();
    var cols = num(prefs().cols, 4);
    var cv = num(c, 1); if (cv < 1) cv = 1; if (cv > cols) cv = cols;
    /* 行跨度只有三档：半高（0.5）/ 一格（1）/ 双高（2） */
    var rv = num(r, 1);
    if (rv < 0.75) rv = 0.5;
    else if (rv < 1.5) rv = 1;
    else rv = 2;
    e.span[entity] = cv;
    e.rows[entity] = rv;
    writeEdit(e);
    actLog('resize ' + entity + ' ' + cv + 'x' + rv);
    renderGrid(true);
  }

  /** 清掉这张卡的显式尺寸，回到按设备类型的默认（灯 2×1、摄像头 2×2、其余 1×1） */
  function resetCardSize(entity) {
    var e = editState();
    delete e.span[entity];
    delete e.rows[entity];
    writeEdit(e);
    actLog('resize default ' + entity);
    renderGrid(true);
  }

  /** 缩放：等比放大、只能往上。基准 = 默认尺寸（插件声明第一档 / 设备类型默认）。
   *  dir>0 升一档（顶到上限停：宽≤列数、高≤2 行）；dir=0 回到基准。 */
  function zoomCard(entity, dir) {
    var tile = tileByEntity(entity);
    if (!tile) return;
    var e = editState();
    var cols = num(prefs().cols, 4);
    var bw = defaultCellW(tile) || 1, bh = defaultCellH(tile) || 1;
    if (bw < 1) bw = 1;
    if (bh < 1) bh = 1;
    var sp = e.span[entity], rw = e.rows[entity];
    var k = 1;
    if (sp !== undefined || rw !== undefined) k = Math.max(1, Math.round(num(sp, bw) / bw));
    if (dir === 0) {
      delete e.span[entity]; delete e.rows[entity];
      writeEdit(e);
      actLog('zoom reset ' + entity);
      renderGrid(true);
      return;
    }
    var maxK = Math.min(Math.floor(cols / bw), Math.floor(2 / bh));
    if (maxK < 1) maxK = 1;
    if (k >= maxK) return;            /* 已到最大：只能往上，不缩 */
    k += 1;
    e.span[entity] = bw * k;
    e.rows[entity] = bh * k;
    writeEdit(e);
    actLog('zoom ' + entity + ' x' + k);
    renderGrid(true);
  }

  /** 编辑模式下左右停靠：占满整行 / 占两列 / 占一列 */
  function setSpan(entity, n) {
    var e = editState();
    var cols = num(prefs().cols, 4);
    var v = num(n, 1);
    if (v > cols) v = cols;
    if (v <= 1) delete e.span[entity]; else e.span[entity] = v;
    writeEdit(e);
    actLog('span ' + entity + ' ' + v);
    if (S.sheetShow === 'span' && S.sheetItem) {
      el.sheetInner.innerHTML = spanSheetHtml(S.sheetItem);
      return;
    }
    renderGrid(true);
  }

  function editReset() {
    /* 「恢复默认」= 一块空屏：added/尺寸/顺序全清，并把当前所有设备记成 hidden，
       这样「显示全部设备」开着时也是空屏，而不是点完又冒出一屏卡 */
    var e = { added: {}, hidden: {}, order: [], span: {}, rows: {} };
    allCards().forEach(function (it) { e.hidden[it.tile.entity] = 1; });
    writeEdit(e);
    actLog('edit reset');
    renderGrid(true);
    if (S.sheetShow === 'edit') paintSheet(editSheetHtml());
  }

  /** 编辑模式下的工具条（在网格上方，不占卡片位置） */
  /** 编辑卡片时打开的帮助面板：这里只讲怎么改，不再把全部设备铺出来 */
  function editSheetHtml() {
    var n = editAddCount();
    return '<div class="cfg-head">编辑卡片</div>' +
      '' +
      '<div class="ed-help">' +
      '<div class="ed-h"><b>拖拽</b><span>按住卡片拖动调顺序；拖右下角标等比放大</span></div>' +
      '<div class="ed-h"><b>✕</b><span>从这块屏上移除这张卡</span></div>' +
      '<div class="ed-h"><b>+ 添加卡片</b><span>网格末尾的虚线格子，打开列表挑新设备</span></div>' +
      '</div>' +
      '<div class="cfg-actions">' +
      '<button class="btn primary" data-act="edit-add">添加卡片</button>' +
      '<button class="btn" data-act="edit-reset">全部清空</button>' +
      '<button class="btn" data-act="edit-exit">完成</button>' +
      '</div>';
  }

  function openEditSheet() {
    S.sheetShow = 'edit';
    S.sheetItem = null;
    S.sheetEntity = null;
    el.sheetInner.innerHTML = editSheetHtml();
    if (el.sheetInner) el.sheetInner.scrollTop = 0;
    S.sheetOpenedAt = Date.now();
    freezeGrid(true);
    el.mask.className = 'mask show';
    el.sheet.className = 'sheet show';
    actLog('edit sheet open');
  }

  function editTabOn() {
    var r = roomById(S.room);
    if (!r) { toast('先在顶栏选一个房间'); return; }
    var e = editState(), n = 0;
    (r.tiles || []).forEach(function (t) {
      if (!t || !t.entity) return;
      if (e.hidden[t.entity]) delete e.hidden[t.entity];
      if (!e.added[t.entity]) { e.added[t.entity] = 1; n++; }
    });
    var ord = e.order.slice(), seen = {};
    ord.forEach(function (id) { seen[id] = 1; });
    (r.tiles || []).forEach(function (t) { if (t && t.entity && !seen[t.entity]) { ord.push(t.entity); seen[t.entity] = 1; } });
    e.order = ord;
    writeEdit(e);
    actLog('edit tab on ' + r.id + ' +' + n);
    renderGrid(true);
    if (S.sheetShow === 'edit') paintSheet(editSheetHtml());
    toast('已添加「' + r.name + '」的 ' + n + ' 张卡');
  }

  function editTabOff() {
    var r = roomById(S.room);
    if (!r) return;
    var e = editState(), n = 0;
    (r.tiles || []).forEach(function (t) {
      if (!t || !t.entity) return;
      if (!cardVisible(t.entity)) return;
      delete e.added[t.entity];
      e.hidden[t.entity] = 1;
      n++;
    });
    writeEdit(e);
    actLog('edit tab off ' + r.id + ' -' + n);
    renderGrid(true);
    if (S.sheetShow === 'edit') paintSheet(editSheetHtml());
    toast('已移除「' + r.name + '」的 ' + n + ' 张卡');
  }

  function enterEdit() {
    S.editing = true;
    S.edit = null;
    actLog('edit enter');
    renderGrid(true);
    paintEditBtn();
    paintBulkBtn();
    el.grid.scrollTop = 0;
  }

  /** 编辑模式下选中一张卡（null = 取消）；选中时这张卡才显示自己的工具按钮 */
  function selectTile(node, item) {
    var all = document.querySelectorAll('.tile.selected');
    for (var i = 0; i < all.length; i++) all[i].className = all[i].className.replace(/\s*selected/g, '');
    var bar = document.getElementById('tileBar');
    if (!node || !item) {
      S.tileSel = null;
      S.tileSelItem = null;
      if (bar) bar.className = 'tile-bar';
      if (!S.bulk) setBarPad(false);
      return;
    }
    S.tileSel = node;
    S.tileSelItem = item;
    node.className = node.className + ' selected';
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'tileBar';
      document.body.appendChild(bar);
    }
    var tplBtn0 = '';
    if (item && cardSpan(item.tile.entity, num(prefs().cols, 4), item.tile) === 1 && cellRows(item.tile) === 1) {
      tplBtn0 = '<button class="t-tool" data-act="card-template">模板</button>';
    }
    /* 换风格：同一实体命中多个卡片插件时才出现（小米式卡片：一实体多样式）；
       模板（宿主大字/圆钮）让位给插件：有插件命中就不出模板入口 */
    var styleBtn0 = '';
    if (item && HC.all(item.tile).length > 1) {
      styleBtn0 = '<button class="t-tool" data-act="card-style">风格</button>';
    }
    if (item && HC.all(item.tile).length > 0) tplBtn0 = '';
    /* 插件设置入口：选中卡的插件声明了 meta.settings 才出「设置」 */
    var cfgBtn0 = '';
    if (item && declSettings(HC.find(item.tile, { span: Math.min(num(cardSpan(item.tile.entity, 99), 1), num(prefs().cols, 4)), rows: cellRows(item.tile) }))) {
      cfgBtn0 = '<button class="t-tool" data-act="card-cfg">设置</button>';
    }
    bar.innerHTML = '<div class="tb-name">' + esc(displayName(item.tile)) + '</div>' +
      tplBtn0 + styleBtn0 +
      cfgBtn0 +
      '<button class="t-tool t-del" data-act="card-remove">✕ 移除</button>';
    bar.className = 'tile-bar show';
    setBarPad(true);
    actLog('select ' + item.tile.entity);
  }

  /** 底部浮条是 fixed 的，会盖住网格最后一行：条在的时候给网格补一段下边距，
   *  条收起再还原——否则最下面那张卡永远点不到（点下去命中的是浮条）。 */
  function setBarPad(on) {
    if (!el.grid) return;
    el.grid.style.paddingBottom = on ? '92px' : '';
  }

  /** 选中卡片的工具条：点按钮就作用在选中的那张卡上 */
  function onTileBarClick(ev) {
    /* 这条监听挂在 document 上，必须自己确认点的是工具条里的按钮：
       否则卡片里那些 data-act 按钮（空调 ±、窗帘 开/关…）会冒泡到这儿，
       作用到「当前选中的那张卡」上——编辑态就会莫名其妙去开窗帘。 */
    var bar = document.getElementById('tileBar');
    if (!bar || bar.className.indexOf('show') < 0 || !bar.contains(ev.target)) return;
    var btn = ev.target;
    while (btn && btn !== document && !(btn.getAttribute && btn.getAttribute('data-act'))) btn = btn.parentNode;
    if (!btn || btn === document) return;
    var act = btn.getAttribute('data-act');
    if (act.indexOf('bulk-') === 0) { ev.stopPropagation(); doBulk(act); return; }
    if (!S.tileSel || !S.tileSelItem) return;
    ev.stopPropagation();
    doAct(act, S.tileSelItem);
  }

  /* ---------- 编辑态：批量选择 ---------- */

  /** 底部那颗「批量选择 / 退出多选」按钮：只在编辑态出现 */
  function paintBulkBtn() {
    var b = document.getElementById('bulkBtn');
    if (!S.editing) { if (b) b.style.display = 'none'; return; }
    if (!b) {
      b = document.createElement('button');
      b.id = 'bulkBtn';
      b.className = 'bulk-btn';
      b.addEventListener('click', function (ev) {
        ev.stopPropagation();
        toggleBulk();
      });
      b.addEventListener('touchstart', function (ev) { ev.stopPropagation(); }, false);
      /* 顶栏 ✎/✓ 左边那颗：固定按钮会压住网格里的卡片，放顶栏不挡内容 */
      var anchor = el.editBtn && el.editBtn.parentNode;
      if (anchor) anchor.insertBefore(b, el.editBtn);
      else document.body.appendChild(b);
    }
    b.style.display = (S.editing && !S.bulk) ? 'block' : 'none';
    b.className = 'bulk-btn' + (S.bulk ? ' on' : '');
    b.innerHTML = S.bulk ? '退出多选' : '批量选择';
    b.setAttribute('title', S.bulk ? '退出多选' : '批量选择卡片');
  }

  function bulkCount() {
    var n = 0, k;
    for (k in S.bulkSel) if (S.bulkSel[k]) n++;
    return n;
  }

  /** 把 .picked 补回到当前网格（重渲染后 DOM 是新的） */
  function paintPicked() {
    if (!el.grid) return;
    for (var i = 0; i < S.tileEls.length; i++) {
      var nd = S.tileEls[i];
      var e = nd.getAttribute('data-entity');
      var want = !!(S.bulk && e && S.bulkSel[e]);
      var has = nd.className.indexOf('picked') >= 0;
      if (want && !has) nd.className = nd.className + ' picked';
      else if (!want && has) nd.className = nd.className.replace(/\s*picked/g, '');
    }
  }

  /** 多选模式下底部那条：已选几张 + 全选 / 取消 / 添加 / 移除 */
  function bulkBar() {
    var bar = document.getElementById('tileBar');
    if (!S.bulk) return;
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'tileBar';
      document.body.appendChild(bar);
    }
    if (S.tileSel) selectTile(null, null);
    var n = bulkCount(), dis = n ? '' : ' disabled';
    bar.innerHTML = '<div class="tb-name">已选 <b>' + n + '</b> 张卡片</div>' +
      '<button class="t-tool" data-act="bulk-all">全选</button>' +
      '<button class="t-tool" data-act="bulk-none">取消选择</button>' +
      '<button class="t-tool t-del" data-act="bulk-remove"' + dis + '>✕ 移除</button>' +
      '<button class="t-tool" data-act="bulk-off">退出多选</button>';
    bar.className = 'tile-bar show';
    setBarPad(true);
  }

  function toggleBulk() {
    S.bulk = !S.bulk;
    S.bulkSel = {};
    if (S.bulk) selectTile(null, null);
    else {
      var bar = document.getElementById('tileBar');
      if (bar) bar.className = 'tile-bar';
      setBarPad(false);
    }
    actLog('bulk ' + (S.bulk ? 'on' : 'off'));
    /* 重排一次卡片：多选时不挂拉伸角（整张卡都要能点），退出多选再挂回去 */
    var keepTop = el.grid ? el.grid.scrollTop : 0;
    renderGrid(true);
    if (el.grid) el.grid.scrollTop = keepTop;
    paintBulkBtn();
    paintPicked();
    if (S.bulk) bulkBar();
  }

  function bulkToggle(node, item) {
    var e = item.tile.entity;
    if (S.bulkSel[e]) delete S.bulkSel[e];
    else S.bulkSel[e] = 1;
    paintPicked();
    bulkBar();
  }

  /** 批量动作：把「选中的这些」一次加进或移出面板 */
  function doBulk(act) {
    if (!S.bulk) return;
    if (act === 'bulk-none') { S.bulkSel = {}; paintPicked(); bulkBar(); return; }
    if (act === 'bulk-all') {
      for (var i = 0; i < S.items.length; i++) S.bulkSel[S.items[i].tile.entity] = 1;
      paintPicked();
      bulkBar();
      return;
    }
    if (act === 'bulk-off') { toggleBulk(); return; }
    var ents = [], k;
    for (k in S.bulkSel) if (S.bulkSel[k]) ents.push(k);
    if (!ents.length) return;
    /* 网格里只画「已显示」的卡，所以批量选择能做的就是把选中的这些一次移出面板 */
    for (var j = 0; j < ents.length; j++) setCardVisible(ents[j], false);
    actLog('bulk remove ' + ents.length);
    S.bulkSel = {};
    renderGrid(true);
    toast('已移除 ' + ents.length + ' 张卡片');
    if (S.bulk) bulkBar();
  }

  /** 调试：在设备上生成 x y 与可点位置（编辑模式卡片带 data-act 时用） */
  window.__HC_TAP__ = function () {
    var out = { vw: window.innerWidth, vh: window.innerHeight, dpr: window.devicePixelRatio, items: [] };
    var list = document.querySelectorAll('[data-act]');
    for (var i = 0; i < list.length; i++) {
      var el = list[i];
      var r = el.getBoundingClientRect();
      if (r.width < 4 || r.height < 4) continue;
      out.items.push({ act: el.getAttribute('data-act'), x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), w: Math.round(r.width), h: Math.round(r.height), text: (el.textContent || '').slice(0, 24) });
    }
    return JSON.stringify(out);
  };
  window.__HC_TAPLIST__ = function (rows) {
    var list = document.querySelectorAll(rows);
    var out = [];
    for (var i = 0; i < list.length; i++) {
      var r = list[i].getBoundingClientRect();
      out.push({ i: i, x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), text: (list[i].textContent || '').slice(0, 20) });
    }
    return JSON.stringify(out);
  };

  function exitEdit() {
    S.editing = false;
    S.bulk = false;
    S.bulkSel = {};
    if (S.sheetShow === 'add' || S.sheetShow === 'edit') closeSheet();
    actLog('edit exit');
    renderGrid(true);
    paintEditBtn();
    paintBulkBtn();
    if (S.editBarEl) { S.editBarEl.className = 'edit-bar'; S.editBarEl.innerHTML = ''; }
    selectTile(null, null);
    el.grid.scrollTop = 0;
    toast('已保存');
  }

  /** 顶栏那颗按钮跟着编辑态换脸：✎ 进编辑，✓ 退出（编辑时不再另占一行工具条） */
  function paintEditBtn() {
    if (!el.editBtn) return;
    var on = !!S.editing;
    el.editBtn.innerHTML = svg(on ? 'check' : 'edit');
    el.editBtn.className = 'gear' + (on ? ' ok' : '');
    el.editBtn.setAttribute('data-editing', on ? '1' : '0');
    el.editBtn.setAttribute('aria-label', on ? '完成编辑' : '编辑卡片');
    el.editBtn.setAttribute('title', on ? '完成编辑' : '编辑卡片');
  }

  /* 编辑态不再显示「编辑中 · N 张卡片 / + 添加卡片 / 完成」那一行：
     改为顶栏按钮变成 ✓，点它就是「完成」。加卡片仍走网格末尾的「＋ 添加卡片」格子 */
  function renderEditBar() {
    if (!S.editBarEl) return;
    S.editBarEl.className = 'edit-bar';
    S.editBarEl.innerHTML = '';
  }

  /* 网格里是否有摄像头卡（有就立刻补一次缩略图，不必等 8 秒轮询） */
  function hasCamTile() {
    if (!el.grid || !el.grid.querySelector) return false;
    for (var i = 0; i < (S.items || []).length; i++) {
      if (S.items[i] && S.items[i].tile && S.items[i].tile.type === 'camera') return true;
    }
    return false;
  }

  function updateByEntity(id) {
    /* 实体 → 下标 的 O(1) 索引；状态推送每秒多次，别线性扫 S.items */
    var i = (S.tileIndex && S.tileIndex[id] !== undefined) ? S.tileIndex[id] : -1;
    if (i >= 0 && S.tileEls && S.tileEls[i] && S.items && S.items[i]) {
      updateTile(S.tileEls[i], S.items[i]);
      return;
    }
    for (var j = 0; j < (S.items || []).length; j++) {
      if (S.items[j] && S.items[j].tile && S.items[j].tile.entity === id) {
        updateTile(S.tileEls[j], S.items[j]);
        return;
      }
    }
  }

  /** 场景条：最多 MAX_SCENE_CHIPS 个，多出来的塞进「更多」弹层
      真实 HA 里 script.* 经常十几条，全铺在顶栏会把房间 tab 挤没 */
  var MAX_SCENE_CHIPS = 6;
  function sceneChips(list, max) {
    var arr = list || [];
    var n = max || MAX_SCENE_CHIPS;
    if (arr.length <= n) return { visible: arr.slice(), more: [] };
    return { visible: arr.slice(0, n - 1), more: arr.slice(n - 1) };
  }

  function renderScenes() {
    var html = '';
    if (S.real && !S.layoutReady) { el.scenes.innerHTML = ''; return; }
    var split = sceneChips(cfg.scenes);
    split.visible.forEach(function (s) {
      html += '<div class="chip" data-scene="' + esc(s.entity) + '">' + svg(s.icon) + esc(s.name) + '</div>';
    });
    if (split.more.length) {
      html += '<div class="chip" data-scene-more="1">' + svg('dots') + '更多 ' + split.more.length + '</div>';
    }
    /* 场景多了就允许横向滑动，别把房间 tab 挤没 */
    el.scenes.className = cfg.scenes.length > 4 ? 'scenes scrollable' : 'scenes';
    el.scenes.innerHTML = html;
  }

  /** 全部场景/脚本的弹层（从「更多」进） */
  function sceneSheetHtml() {
    var html = '<div class="sheet-title">场景与脚本</div>';
    cfg.scenes.forEach(function (s) {
      html += '<div class="s-item" data-act="scene-run" data-entity="' + esc(s.entity) + '">' +
        '<div class="s-ico">' + svg(s.icon) + '</div>' +
        '<div class="s-main"><div class="s-name">' + esc(s.name) + '</div>' +
        '<div class="s-sub">' + esc(s.entity) + '</div></div></div>';
    });
    return html;
  }

  function renderTabs() {
    var html = '<div class="tab" data-room="all">' + svg('home') + '全部</div>';
    if (S.real && !S.layoutReady) { el.tabs.innerHTML = ''; return; }
    visibleRooms(cfg.rooms, hiddenRooms()).forEach(function (r) {
      html += '<div class="tab" data-room="' + esc(r.id) + '">' + svg(r.icon || 'sofa') + esc(r.name) + '</div>';
    });
    /* 用一层 inner 承载：放得下时 margin-left:auto 靠右，放不下时从左边开始并可横向滑动 */
    el.tabs.innerHTML = '<div class="tabs-inner">' + html + '</div>';
    layoutTabs();
    setTimeout(layoutTabs, 60);
    setTimeout(layoutTabs, 400);
    markTabs();
  }

  /* 放得下就靠右（margin-left:auto），放不下就左对齐、从第一个 tab 开始可横向滑动 */
  function layoutTabs() {
    var inner = el.tabs.firstChild;
    if (!inner) return;
    var fits = inner.scrollWidth <= el.tabs.clientWidth - 2;
    inner.style.marginLeft = fits ? 'auto' : '0';
    el.tabs.scrollLeft = 0;
  }

  function markTabs() {
    var inner = el.tabs.firstChild;
    var tabs = inner ? inner.children : [];
    for (var i = 0; i < tabs.length; i++) {
      var on = tabs[i].getAttribute('data-room') === S.room;
      tabs[i].className = 'tab' + (on ? ' active' : '');
      /* 选中的 tab 滑动到可视区内（房间多的场景） */
      if (on) {
        var left = tabs[i].offsetLeft;
        if (left < el.tabs.scrollLeft || left + tabs[i].offsetWidth > el.tabs.scrollLeft + el.tabs.clientWidth) {
          el.tabs.scrollLeft = left - 12;
        }
      }
    }
  }

  /* ---------------- 操作 ---------------- */
  /* 每个用户动作打一行日志：logcat 里能证明"点到了"，出问题时也能复盘 */
  function countStates(states) {
    var n = 0;
    for (var k in states) if (Object.prototype.hasOwnProperty.call(states, k)) n++;
    return n;
  }

  function actLog(what) {
    var b = window.AndroidBridge;
    if (b && b.log) { try { b.log('ACT ' + what); } catch (e) { } }
  }

  function callService(domain, service, data) {
    if (!S.backend) return Promise.reject(new Error('未就绪'));
    return S.backend.call(domain, service, data).then(null, function (err) {
      toast('操作失败：' + ((err && err.message) || err));
      throw err;
    });
  }

  function patch(id, state, attrs) {
    var e = S.states[id];
    if (!e) { e = S.states[id] = { entity_id: id, state: '', attributes: {} }; }
    if (state != null) e.state = state;
    if (attrs) for (var k in attrs) e.attributes[k] = attrs[k];
    /* 拖拽中（卡面亮度条 pctDrag / 弹层滑杆 dragging）touchmove 一秒几十次，
       每次都 updateTile 整卡重绘，老 WebView 必掉帧：状态照写，卡片重绘限流 100ms，
       松手时 barUp / onSliderCommit 补一次全量刷新兜底。 */
    if (S.pctDrag || S.dragging) {
      var now = Date.now();
      if (now - (S.patchAt || 0) < 100) return;
      S.patchAt = now;
    }
    updateByEntity(id);
  }

  function triggerAutomation(id, tile) {
    actLog('trigger ' + id);
    var name = (tile && displayName(tile)) || id;
    callService('automation', 'trigger', { entity_id: id }).then(function () {
      toast('已触发 · ' + name);
    }, function () {
      toast('触发失败 · ' + name);
    });
  }

  function toggle(id, tile) {
    actLog('toggle ' + id);
    var st = stateOf(id);
    if (isNa(st)) { toast('设备离线，无法操作'); return; }
    var next = st === 'on' ? 'off' : 'on';
    var name = (tile && displayName(tile)) || id.split('.')[1] || id;
    patch(id, next, null);
    callService(id.split('.')[0], 'toggle', { entity_id: id }).then(function () {
      /* 墙上触摸屏容易误触，给 5 秒撤销窗口 */
      toast((next === 'on' ? '已开启 · ' : '已关闭 · ') + name, '撤销', function () {
        actLog('undo toggle ' + id);
        callService(id.split('.')[0], st === 'on' ? 'turn_on' : 'turn_off', { entity_id: id });
        toast('已撤销');
      });
    }, function () {
      patch(id, st, null);
    });
  }

  function adjustTemp(id, delta, which) {
    var attrs = attrsOf(id);
    var step = tempStep(attrs);
    var caps = climateTempCaps(attrs);
    var noTemp = !caps.single && !caps.range;
    if (noTemp) {
      /* 没有可调设定温度（只有 mode/风速）。这是动作函数，不能返回弹层 markup：
         这个分支是从 climateSheet 粘过来的，引用了本函数里不存在的 st/cur/modeHtml/fans。 */
      toast('这台空调没有可调的设定温度，用弹层选模式');
      return;
    }
    var dual = dualTarget(attrs);
    if (dual) {
      /* heat_cool：分别调上/下限，之间至少留一个步长 */
      var lo = dual.low, hi = dual.high;
      if (which === 'low') lo = Math.min(hi - step, lo + delta);
      else hi = Math.max(lo + step, hi + delta);
      lo = Math.round(lo / step) * step;
      hi = Math.round(hi / step) * step;
      patch(id, null, { target_temp_low: lo, target_temp_high: hi });
      refreshSheet();
      callService('climate', 'set_temperature', {
        entity_id: id, target_temp_low: lo, target_temp_high: hi
      }).then(null, function () {
        patch(id, null, { target_temp_low: dual.low, target_temp_high: dual.high });
      });
      return;
    }
    var cur = num(attrs.temperature, 24);
    var next = Math.round((cur + delta) / step) * step;
    next = Math.round(next * 100) / 100;
    patch(id, null, { temperature: next });
    refreshSheet();
    callService('climate', 'set_temperature', { entity_id: id, temperature: next })
      .then(null, function () { patch(id, null, { temperature: cur }); });
  }

  function coverCmd(id, service) {
    if (service === 'open_cover') patch(id, 'opening', null);
    else if (service === 'close_cover') patch(id, 'closing', null);
    else if (service === 'stop_cover') patch(id, num(attrsOf(id).current_position, 0) > 0 ? 'open' : 'closed', null);
    refreshSheet();
    callService('cover', service, { entity_id: id }).then(null, function () {});
  }

  function setMode(id, mode) {
    var prev = stateOf(id);
    patch(id, mode, null);
    refreshSheet();
    callService('climate', 'set_hvac_mode', { entity_id: id, hvac_mode: mode })
      .then(null, function () { patch(id, prev, null); });
  }

  function setSwing(id, swing) {
    var prev = attrsOf(id).swing_mode;
    patch(id, null, { swing_mode: swing });
    refreshSheet();
    callService('climate', 'set_swing_mode', { entity_id: id, swing_mode: swing })
      .then(null, function () { patch(id, null, { swing_mode: prev }); });
  }

  function setPreset(id, preset) {
    var prev = attrsOf(id).preset_mode;
    patch(id, null, { preset_mode: preset });
    refreshSheet();
    callService('climate', 'set_preset_mode', { entity_id: id, preset_mode: preset })
      .then(null, function () { patch(id, null, { preset_mode: prev }); });
  }

  function setFan(id, fan) {
    var prev = attrsOf(id).fan_mode;
    patch(id, null, { fan_mode: fan });
    refreshSheet();
    callService('climate', 'set_fan_mode', { entity_id: id, fan_mode: fan })
      .then(null, function () { patch(id, null, { fan_mode: prev }); });
  }

  function doAct(act, item) {
    /* 数字卡 ± 步进：num-step:-1 / num-step:+0.5 */
    if (act.indexOf('num-step:') === 0 && item) {
      var nid = item.tile.entity;
      var nst = stateOf(nid), nattrs = attrsOf(nid);
      if (isNa(nst)) { toast('设备离线，无法操作'); return; }
      var delta = parseFloat(act.slice(9));
      var nmin = num(nattrs.min, -Infinity), nmax = num(nattrs.max, Infinity);
      var nval = parseFloat(nst) + delta;
      nval = Math.max(nmin, Math.min(nmax, nval));
      nval = Math.round(nval * 1000) / 1000;
      patch(nid, String(nval), null);
      callService('number', 'set_value', { entity_id: nid, value: nval }).then(null, function () {});
      actLog('number ' + nid + ' -> ' + nval);
      renderSheet();
      return;
    }
    /* 卡面挡位圆点直切 */
    if (act.indexOf('sel:') === 0 && item) { setSelect(item.tile.entity, act.slice(4)); return; }
    /* 文本卡保存 */
    if (act === 'txt-save' && item) {
      var tid = item.tile.entity;
      var tin = el.sheetInner.querySelector('[data-role="txt"]');
      var tval = tin ? tin.value : '';
      callService('text', 'set_value', { entity_id: tid, value: tval }).then(function () {
        patch(tid, tval, null);
        actLog('text ' + tid + ' -> ' + tval);
        toast('已保存');
      }, function () { toast('保存失败'); });
      return;
    }
    /* 编辑模式下的三个批量动作（顶栏工具条也走这里） */
    if (act === 'edit-done') { exitEdit(); return; }
    if (act === 'edit-add') { openAddSheet(); return; }
    if (act === 'card-template' && item) { openTemplateSheet(item); return; }
    if (act.indexOf('tpl-set:') === 0 && item) {
      var tplE = editState();
      tplE.templates = tplE.templates || {};
      tplE.templates[item.tile.entity] = act.slice(8);
      writeEdit(tplE);
      renderGrid(true);
      toast('模板已应用');
      closeSheet();
      return;
    }
    if (act === 'tpl-auto' && item) {
      var tplE2 = editState();
      if (tplE2.templates) { delete tplE2.templates[item.tile.entity]; writeEdit(tplE2); renderGrid(true); }
      toast('已恢复自动模板');
      closeSheet();
      return;
    }
    if (act === 'edit-reset') { editReset(); return; }
    if (act === 'card-cfg') {
      var cd = HC.find(item.tile, { span: Math.min(num(cardSpan(item.tile.entity, 99), 1), num(prefs().cols, 4)), rows: cellRows(item.tile) });
      if (cd) openCfgSheet(cd.id, item.tile.entity);
      return;
    }
    if (act === 'card-remove') {
      var gone = item.tile.entity, goneName = displayName(item.tile);
      addToggle(gone);
      /* 卡片没了，浮动工具条也别继续挂着一张不存在的卡 */
      selectTile(null, null);
      toast('已移除 · ' + goneName);
      return;
    }
    if (act === 'card-size') { openSizeSheet(item); return; }
    if (act.indexOf('card-size-set:') === 0) {
      var parts = act.slice(14).split(':');
      resizeCard(item.tile.entity, num(parts[0], 1), num(parts[1], 1));
      if (S.sheetShow === 'size' && S.sheetItem) el.sheetInner.innerHTML = sizeSheetHtml(S.sheetItem);
      return;
    }
    if (act === 'card-size-default') {
      resetCardSize(item.tile.entity);
      if (S.sheetShow === 'size' && S.sheetItem) el.sheetInner.innerHTML = sizeSheetHtml(S.sheetItem);
      return;
    }
    if (act === 'card-style') { openStyleSheet(item); return; }
    if (act.indexOf('card-style-set:') === 0) {
      setCardStyle(item.tile.entity, act.slice(15));
      if (S.sheetShow === 'style' && S.sheetItem) el.sheetInner.innerHTML = styleSheetHtml(S.sheetItem);
      return;
    }
    if (act === 'card-style-auto') {
      setCardStyle(item.tile.entity, null);
      if (S.sheetShow === 'style' && S.sheetItem) el.sheetInner.innerHTML = styleSheetHtml(S.sheetItem);
      return;
    }
    if (act === 'card-span') {
      var cCols = num(prefs().cols, 4);
      var cNow = num(cardSpan(item.tile.entity, 99), 1);
      setSpan(item.tile.entity, cNow >= cCols ? 1 : cNow + 1);
      return;
    }
    if (act.indexOf('card-span-set:') === 0) {
      setSpan(item.tile.entity, num(act.slice(14), 1));
      return;
    }
    if (act === 'card-span-list') { openSpanSheet(item); return; }
    if (act === 'span-close') { closeSheet(); return; }
    if (act.indexOf('add-toggle:') === 0) { addToggle(act.slice(11)); return; }
    if (act === 'scene-run') {
      var ent = item && item.entity;
      if (!ent) return;
      actLog('scene run ' + ent);
      callService(ent.split('.')[0], 'turn_on', { entity_id: ent })
        .then(function () { toast('已执行：' + (item.name || ent)); closeSheet(); })
        .then(null, function () {});
      return;
    }
    var tile = item.tile, id = tile.entity;
    if (act === 'sheet') return openSheet(item);
    if (act.indexOf('color:') === 0) return setColor(id, act.slice(6));
    if (act === 'temp-') return adjustTemp(id, -tempStep(attrsOf(id)));
    if (act === 'temp+') return adjustTemp(id, tempStep(attrsOf(id)));
    if (act === 'templow-') return adjustTemp(id, -tempStep(attrsOf(id)), 'low');
    if (act === 'templow+') return adjustTemp(id, tempStep(attrsOf(id)), 'low');
    if (act === 'temphigh-') return adjustTemp(id, -tempStep(attrsOf(id)), 'high');
    if (act === 'temphigh+') return adjustTemp(id, tempStep(attrsOf(id)), 'high');
    if (act === 'cover-open') return coverCmd(id, 'open_cover');
    if (act === 'cover-close') return coverCmd(id, 'close_cover');
    if (act === 'cover-stop') return coverCmd(id, 'stop_cover');
    if (act === 'toggle') return toggle(id, tile);
    if (act === 'cam-refresh') { camPaintBig(); toast('已刷新画面'); return; }
    if (act === 'auto-run') return triggerAutomation(id, tile);
    if (act === 'auto-on') return autoEnable(id, tile, true);
    if (act === 'auto-off') return autoEnable(id, tile, false);
  }

  function autoEnable(id, tile, on) {
    actLog((on ? 'enable ' : 'disable ') + id);
    callService('automation', on ? 'turn_on' : 'turn_off', { entity_id: id });
    patch(id, on ? 'on' : 'off', null);
    toast((on ? '已启用 · ' : '已禁用 · ') + ((tile && displayName(tile)) || id));
  }

  /* 按钮域：按一下执行（button.press / input_button.press） */
  function pressButton(id, tile) {
    var name = (tile && displayName(tile)) || id;
    actLog('press ' + id);
    callService(id.split('.')[0], 'press', { entity_id: id }).then(function () {
      toast('已按下 · ' + name);
    }, function () {
      toast('按下失败 · ' + name);
    });
  }

  /* 门锁：锁着就开、开着就锁 */
  function lockToggle(id, tile) {
    var st = stateOf(id);
    if (isNa(st)) { toast('设备离线，无法操作'); return; }
    var name = (tile && displayName(tile)) || id;
    var unlock = st === 'locked';
    actLog('lock ' + id + ' -> ' + (unlock ? 'unlock' : 'lock'));
    patch(id, unlock ? 'unlocking' : 'locking', null);
    callService('lock', unlock ? 'unlock' : 'lock', { entity_id: id }).then(function () {
      toast((unlock ? '已开锁 · ' : '已上锁 · ') + name);
    }, function () {
      patch(id, st, null);
      toast('操作失败 · ' + name);
    });
  }

  function primary(item) {
    var tile = item.tile;
    if (prefs().tap === 'sheet') return openSheet(item);
    if (isAuto(tile)) triggerAutomation(tile.entity, tile);
    else if (tile.type === 'light' || tile.type === 'switch') toggle(tile.entity, tile);
    else if (tile.type === 'button') pressButton(tile.entity, tile);
    else if (tile.type === 'lock') lockToggle(tile.entity, tile);
    else if (tile.type === 'select') selectCycle(tile, item);
    else openSheet(item);
  }

  /* 选择卡短按：直接切到下一个挡位（循环），长按（520ms）走 openSheet 开详情。
     乐观更新卡面，等 HA 推送回包再校准；离线或没有选项时回退到弹层。 */
  function selectCycle(tile, item) {
    var id = tile.entity;
    var st = stateOf(id), attrs = attrsOf(id);
    var opts = attrs.options || [];
    if (isNa(st) || !opts.length) { openSheet(item); return; }
    var cur = String(st), idx = -1, i;
    for (i = 0; i < opts.length; i++) if (String(opts[i]) === cur) { idx = i; break; }
    var next = String(opts[(idx + 1) % opts.length]);
    patch(id, next, null);
    setSelect(id, next);
  }

  /* ---------------- 弹层 ---------------- */
  function openSheet(item) {
    S.sheetOpenedAt = Date.now();
    if (item && item.entity) actLog('sheet ' + item.entity);
    S.sheetItem = item;
    S.sheetEntity = item.tile.entity;
    renderSheet();
    freezeGrid(true);
    el.mask.className = 'mask show';
    el.sheet.className = 'sheet show';
    var slot = el.sheetInner.querySelector ? el.sheetInner.querySelector('.spark-slot') : null;
    if (slot) loadSpark(slot, slot.getAttribute('data-spark'));
    camBigLoop(!!(el.sheetInner.querySelector && el.sheetInner.querySelector('.cam-big')));
  }

  function renameHtml(tile) {
    return '<div class="sheet-title">重命名</div>' +
      '<div class="rn-row"><input class="rn-in" id="rnIn" type="text" value="' + esc(displayName(tile)) + '"></div>' +
      '<div class="cfg-actions"><button class="btn primary" data-act="rename-save">保存</button>' +
      '<button class="btn" data-act="rename-cancel">取消</button></div>';
  }

  function openRename() {
    var it = S.sheetItem;
    if (!it || !it.tile) return;
    el.sheetInner.innerHTML = renameHtml(it.tile);
    S.sheetOpenedAt = Date.now();
    freezeGrid(true);
    actLog('rename open ' + it.tile.entity);
  }

  /* 可选的卡片图标集：全部是 ICONS 里给实体卡用的字形（不含音乐/控件图标） */
  var ICON_CHOICES = ['bulb', 'ceiling', 'pendant', 'floorlamp', 'desklamp', 'sconce', 'strip', 'string', 'spot',
    'plug', 'cam', 'snow', 'curtain', 'thermo', 'drop', 'motion', 'smoke',
    'fan', 'sun', 'cloud', 'rain', 'battery', 'bolt', 'gauge', 'door', 'window',
    'pot', 'sofa', 'bed', 'desk', 'shower', 'hanger', 'power', 'moon', 'home'];

  function iconSheetHtml(tile) {
    var cur = (S.icons && S.icons[tile.entity]) || iconFor(tile);
    var cells = '';
    for (var i = 0; i < ICON_CHOICES.length; i++) {
      var k = ICON_CHOICES[i];
      cells += '<button class="ic-cell' + (k === cur ? ' sel' : '') + '" data-act="icon-set:' + k + '" title="' + k + '">' + svg(k) + '</button>';
    }
    return '<div class="sheet-title">卡片图标</div>' +
      '<div class="icon-grid">' + cells + '</div>' +
      '<div class="cfg-actions"><button class="btn" data-act="icon-default">恢复默认</button>' +
      '<button class="btn primary" data-act="icon-done">完成</button></div>';
  }

  function openIconSheet() {
    var it = S.sheetItem;
    if (!it || !it.tile) return;
    S.sheetShow = 'icon';
    el.sheetInner.innerHTML = iconSheetHtml(it.tile);
    if (el.sheetInner) el.sheetInner.scrollTop = 0;
    S.sheetOpenedAt = Date.now();
    freezeGrid(true);
    actLog('icon open ' + it.tile.entity);
  }

  function saveRename() {
    var it = S.sheetItem;
    if (!it || !it.tile) return;
    var box = el.sheetInner.querySelector ? el.sheetInner.querySelector('#rnIn') : null;
    var v = box ? String(box.value || '').trim() : '';
    setName(it.tile.entity, v);
    renderGrid(true);
    closeSheet();
    toast(v ? ('已重命名：' + v) : '已恢复默认名称');
  }

  function closeSheet() {
    camBigLoop(false);
    /* 设置页以弹层形式关闭时（无整页视图）也要记下回到主页面 */
    if (S.sheetShow === 'panel') lastPageWrite('main');
    S.sheetItem = null;
    S.sheetEntity = null;
    /* 关闭即作废 markup 缓存：内层稍后会被清空，若不清 S.sheetHtml，
       下次打开同一张卡 renderSheet 会以为「markup 没变」直接跳过，弹层就空了 */
    S.sheetHtml = '';
    el.mask.className = 'mask';
    el.sheet.className = 'sheet';
    /* 弹层关了状态也要清：残留的 sheetShow 会让「点空白收起」的捕获监听
       把下一次打开按钮的点击当空白吞掉 */
    S.sheetShow = null;
    S.pcfgPid = null;
    S.pcfgCard = null;
    /* 关掉时就把内层清空：下次打开只做一次「写入 + 布局」，
       而不是「旧内容先排一遍、新内容再排一遍」 */
    if (el.sheetInner) {
      el.sheetInner.scrollTop = 0;
      setTimeout(function () {
        if (el.sheet && el.sheet.className.indexOf('show') < 0) {
          el.sheetInner.innerHTML = '';
        }
      }, 260);
    }
    document.body.className = '';
    freezeGrid(false);
  }

  function row(k, v) {
    return '<div class="info-row"><div class="k">' + esc(k) + '</div><div class="v">' + esc(v) + '</div></div>';
  }

  function plainVal(tile, st, attrs) {
    if (tile.type === 'light') return st === 'on' ? lightPct(attrs) + '%' : '关';
    if (tile.type === 'switch') return st === 'on' ? '开' : '关';
    if (tile.type === 'climate') return st === 'off' ? '关' : fmtTemp(attrs.temperature) + ' °C';
    if (tile.type === 'cover') return Math.round(num(attrs.current_position, 0)) + '%';
    if (binarySensor(tile)) {
      var dc = attrs.device_class;
      if (dc === 'motion' || dc === 'occupancy') return st === 'on' ? '有人' : '无人';
      if (dc === 'smoke') return st === 'on' ? '报警' : '正常';
      return st === 'on' ? '开' : '关';
    }
    return String(st) + (attrs.unit_of_measurement ? ' ' + attrs.unit_of_measurement : '');
  }

  /** 米家式电源钮：灯/开关/温控用一颗圆钮表达开/关（自动化和窗帘不放，语义不同） */
  function powerable(tile) {
    if (tile.type === 'light' || tile.type === 'climate') return true;
    if (tile.type === 'switch') return !isAuto(tile);
    return false;
  }

  /** 自动化：这里只做「执行 / 启用 / 禁用」，不做开关，避免把「禁用自动化」当成关灯 */
  /* 自动化弹层：异步拉 HA logbook，显示最近 5 条触发记录 */
  function loadAutoLog(id) {
    if (!S.backend || !S.backend.rest) return;
    var box = el.sheetInner.querySelector('[data-role="auto-log"]');
    if (!box) return;
    /* HA logbookendpoint 需要起始时间点：/api/logbook/<ISO>?entity=<id> */
    var start = new Date(Date.now() - 7 * 86400000).toISOString().replace(/\.\d{3}Z$/, 'Z');
    S.backend.rest('GET', '/api/logbook/' + start + '?entity=' + encodeURIComponent(id), null, function (ok, code, data) {
      if (!ok || !data || !data.length) { box.innerHTML = row('触发', '暂无记录'); return; }
      var rows = [];
      for (var i = data.length - 1; i >= 0 && rows.length < 5; i--) {
        var e = data[i];
        if (!e) continue;
        var msg = String(e.message || '');
        if (msg.indexOf('rigger') < 0 && msg.indexOf('触发') < 0) continue;
        var when = e.when ? String(e.when).replace('T', ' ').slice(5, 16) : '';
        rows.push(row('触发', when + (msg ? ' · ' + esc(msg) : '')));
      }
      box.innerHTML = rows.length ? rows.join('') : row('触发', '暂无记录');
    });
  }

  function automationSheet(tile, id, st, attrs) {
    var on = st === 'on';
    var last = attrs.last_triggered ? String(attrs.last_triggered).replace('T', ' ').slice(0, 16) : '从未';
    return '<div class="sheet-hero"><div class="hero-val" data-role="s-val">' + (isNa(st) ? '离线' : (on ? '已启用' : '已禁用')) + '</div>' +
      '<div class="hero-sub">点卡片 = 立即执行一次，不会关闭自动化</div></div>' +
      '<div class="info-list">' + row('上次触发', last) + row('实体 ID', id) + '</div>' +
      '<div class="ctl-label">最近触发</div><div class="info-list" data-role="auto-log"></div>' +
      '<div class="opts">' +
      '<button class="btn primary" data-act="auto-run">立即执行</button>' +
      '<button class="btn" data-act="' + (on ? 'auto-off' : 'auto-on') + '">' + (on ? '禁用' : '启用') + '</button>' +
      '</div>';
  }

  /** 摄像头详情：大图 + 1.2 秒轮询；离线就明说「无画面」，不画假图 */
  function cameraSheet(tile, id, st, attrs) {
    var live = camLiveUrl(id);
    var raw = camSrc(id);
    var ok = !isNa(st) && !!(live || raw);
    var src = ok ? (live || raw) : '';
    var stage = ok
      ? '<img class="cam-big' + (live ? ' cam-live' : '') + '" data-role="cam-big" src="' + esc(live ? live : camStamp(src)) + '" alt="">' +
        (live ? '<div class="cam-badge">实时 · MJPEG</div>' : '')
      : '<div class="cam-off"><div class="cam-off-t">' + (S.real ? '摄像头没有画面' : '模拟模式没有摄像头') + '</div>' +
        '<div class="cam-off-d">' + (S.real ? 'HA 里这个实体现在是 ' + st + '：确认摄像头通电、录像机在线，或看 HA 里其它集成是否正常。' : '接上真实 HA 后，这里会显示实时快照。') + '</div></div>';
    return '<div class="cam-stage">' + stage + '</div>' +
      '<div class="info-list">' +
      row('状态', isNa(st) ? '离线' : (CAM_STATE[st] || st)) +
      row('实体 ID', id) +
      (attrs.entity_picture ? row('快照来源', 'entity_picture（HA 签名链接）') : row('快照来源', 'camera_proxy + 长期令牌')) +
      '</div>' +
      '<div class="opts">' + (ok ? '<button class="btn" data-act="cam-refresh">' + (live ? '重连画面' : '立即刷新') + '</button>' +
        '<button class="btn" data-act="cam-full">全屏</button>' +
        '<button class="btn" data-act="cam-snapshot">保存快照</button>' : '') + '</div>';
  }

  /* 把 [{t,v}] 采样映射成 SVG 坐标；纯函数，便于离线单测 */
  function historyPoints(list, w, h, pad) {
    pad = num(pad, 8);
    var pts = [];
    var i, it;
    for (i = 0; i < (list || []).length; i++) {
      it = list[i];
      if (!it) continue;
      var v = parseFloat(it.v), t = parseFloat(it.t);
      if (isNaN(v) || isNaN(t)) continue;
      pts.push({ t: t, v: v });
    }
    if (pts.length < 2) return { points: '', min: 0, max: 0, first: 0, last: 0, n: pts.length };
    var min = pts[0].v, max = pts[0].v;
    for (i = 1; i < pts.length; i++) {
      if (pts[i].v < min) min = pts[i].v;
      if (pts[i].v > max) max = pts[i].v;
    }
    var spanT = (pts[pts.length - 1].t - pts[0].t) || 1;
    var flat = (max - min) < 0.0001;
    var spanV = flat ? 1 : (max - min);
    var out = [];
    for (i = 0; i < pts.length; i++) {
      var x = pad + (pts[i].t - pts[0].t) / spanT * (w - pad * 2);
      var y = flat ? h / 2 : h - pad - (pts[i].v - min) / spanV * (h - pad * 2);
      out.push(Math.round(x * 10) / 10 + ',' + Math.round(y * 10) / 10);
    }
    return {
      points: out.join(' '), min: min, max: max,
      first: pts[0].v, last: pts[pts.length - 1].v, n: pts.length
    };
  }

  function sparkHtml(list, unit) {
    var r = historyPoints(list, 320, 70, 8);
    if (!r.points) return '<div class="spark-empty">暂无历史数据</div>';
    var u = unit ? esc(unit) : '';
    return '<div class="spark-wrap">' +
      '<svg class="spark" viewBox="0 0 320 70" preserveAspectRatio="none">' +
      '<polyline points="' + r.points + '"/></svg>' +
      '<div class="spark-meta"><span>最低 ' + r.min + u + '</span><span>最高 ' + r.max + u +
      '</span><span>' + r.n + ' 个点</span></div></div>';
  }

  function isNumberSensor(tile, attrs) {
    if (tile.type !== 'sensor') return false;
    var dc = attrs.device_class || '';
    if (dc === 'temperature' || dc === 'humidity' || dc === 'illuminance' ||
      dc === 'carbon_dioxide' || dc === 'pm25' || dc === 'power' || dc === 'pressure' || dc === 'battery') return true;
    /* 没有 device_class 但状态是数字的传感器也算数值型（曲线/时间范围才能用） */
    var st = stateOf(tile.entity);
    return !isNa(st) && String(st) !== '' && !isNaN(parseFloat(st));
  }

  function loadSpark(box, id) {
    if (!box || !S.backend || !S.backend.restHistory) return;
    var unit = (attrsOf(id) || {}).unit_of_measurement || '';
    S.backend.restHistory(id, 12, function (list) {
      box.innerHTML = sparkHtml(list, unit);
    }, function () {
      box.innerHTML = '<div class="spark-empty">暂无历史数据</div>';
    });
  }

  /* 选择/挡位卡：弹层列出全部选项，点一下立刻切换；卡面上显示当前选项。 */
  function selectSheet(tile, id, st, attrs) {
    var opts = attrs.options || [];
    if (!opts.length) return sensorSheet(tile, id, st, attrs);
    /* 离线/未知时读数位置给「—」，不显示 unknown 这种机器词；选项自己会说话，不加提示小字 */
    return '<div class="sheet-hero"><div class="hero-val">' + (isNa(st) ? '—' : esc(String(st))) + '</div></div>' +
      (opts.length <= 6
        ? ringHtml(opts.map(function (o) { return { k: o, t: String(o) }; }), String(st), 'sel:')
        : '<input class="rn-in" type="text" data-role="sel-search" placeholder="搜索选项" style="margin-bottom:10px">' +
          '<div class="ctl-label">选项</div><div class="opts multi">' + opts.map(function (o) {
            return '<button class="opt' + (String(o) === String(st) ? ' on' : '') + '" data-act="sel:' + esc(o) + '">' + esc(o) + '</button>';
          }).join('') + '</div>');
  }

  /* 音箱卡：歌名 + 播放/暂停/上一首/下一首 + 音量滑条。 */
  function mediaSheet(tile, id, st, attrs) {
    var playing = st === 'playing' || st === 'on';
    var title = attrs.media_title ? String(attrs.media_title) : '';
    /* 歌名可能很长，截断免得把副标题和播放钮挤出这一行 */
    if (title.length > 12) title = title.slice(0, 12) + '…';
    var sub = attrs.media_artist ? String(attrs.media_artist) : (MEDIA_STATE[st] || String(st));
    if (attrs.media_album) sub += ' · ' + String(attrs.media_album);
    var vol = Math.round(num(attrs.volume_level, 0.5) * 100);
    return '<div class="sheet-hero"><div class="hero-val">' + esc(title || MEDIA_STATE[st] || String(st)) + '</div>' +
      '<div class="hero-sub">' + esc(sub) + '</div>' +
      '<button class="hero-btn' + (playing ? ' on' : '') + '" data-act="media-play">' + svg(playing ? 'pause' : 'play') + '</button></div>' +
      '<div class="opts" style="margin-top:14px">' +
        '<button class="opt" data-act="media-prev">' + svg('prev') + '上一首</button>' +
        '<button class="opt" data-act="media-next">' + svg('next') + '下一首</button>' +
      '</div>' +
      '<div class="ctl-label">音量 <b data-role="s-vol">' + vol + '%</b></div>' +
      '<input class="slider" type="range" min="0" max="100" value="' + vol + '" data-role="vol" style="--pct:' + vol + '%">';
  }

  /* 数字卡：有 min/max 就给滑块（尊重实体步长），否则给 ± 步进按钮。
     调完走 number.set_value；拖动中乐观更新读数，松手才提交。 */
  function numberSheet(tile, id, st, attrs) {
    var na = isNa(st);
    var cur = na ? NaN : parseFloat(st);
    var min = num(attrs.min, NaN), max = num(attrs.max, NaN);
    var step = num(attrs.step, 1);
    var unit = attrs.unit_of_measurement || '';
    var unitHtml = unit ? '<span class="u">' + esc(unit) + '</span>' : '';
    var head = '<div class="sheet-hero"><div class="hero-val" data-role="s-val">' +
      (na ? '—' : esc(String(st)) + unitHtml) + '</div></div>';
    if (isNaN(cur)) return head;
    if (!isNaN(min) && !isNaN(max) && max > min) {
      var pct = Math.max(0, Math.min(100, Math.round((cur - min) / (max - min) * 100)));
      return head + '<div class="ctl-label">数值 <b data-role="s-num">' + esc(String(st)) +
        (unit ? ' ' + esc(unit) : '') + '</b></div>' +
        '<input class="slider" type="range" min="' + min + '" max="' + max + '" step="' + step +
        '" value="' + cur + '" data-role="num" data-min="' + min + '" data-max="' + max +
        '" style="--pct:' + pct + '%">';
    }
    return head + '<div class="temp-row">' +
      '<button class="round" data-act="num-step:-' + step + '">' + svg('minus') + '</button>' +
      '<span style="display:inline-block;width:22px"></span>' +
      '<button class="round" data-act="num-step:' + step + '">' + svg('plus') + '</button>' +
      '<div class="hero-sub" style="margin-left:auto">步长 ' + step + (unit ? ' ' + esc(unit) : '') + '</div></div>';
  }

  /* 文本卡：输入框 + 保存，调 text.set_value */
  function textSheet(tile, id, st, attrs) {
    var na = isNa(st);
    var cur = na ? '' : String(st);
    return '<div class="sheet-hero"><div class="hero-val" data-role="s-val">' + (na ? '—' : esc(cur)) + '</div></div>' +
      '<div class="ctl-label">文本</div>' +
      '<textarea class="rn-in txt-area" data-role="txt" rows="2" placeholder="输入文本">' + esc(cur) + '</textarea>' +
      '<div class="opts" style="margin-top:12px"><button class="opt" data-act="txt-save">保存</button></div>';
  }

  function setSelect(id, option) {
    /* 失败时 callService 已经带原因 toast 过，这里不再叠一条笼统的 */
    callService('select', 'select_option', { entity_id: id, option: option }).then(function () {
      actLog('select ' + id + ' -> ' + option);
    }, function () { });
  }

  function mediaAct(id, what) {
    var st = stateOf(id);
    var svc = what === 'play' ? ((st === 'playing' || st === 'on') ? 'media_pause' : 'media_play')
      : (what === 'prev' ? 'media_previous_track' : 'media_next_track');
    callService('media_player', svc, { entity_id: id }).then(null, function () { });
  }

  function trackerSheet(tile, id, st, attrs) {
    var na = isNa(st);
    var word = na ? '离线' : (st === 'home' ? '在家' : '离家');
    var since = relSince(id);
    var head = '<div class="sheet-hero"><div class="hero-val">' + word + '</div>' +
      (!na && since ? '<div class="hero-sub">' + since + '更新</div>' : '') + '</div>';
    return head + row('实体 ID', id) + row('定位来源', attrs.source_type || '—');
  }

  function sensorSheet(tile, id, st, attrs) {
    var rows = row('当前值', plainVal(tile, st, attrs)) + row('实体 ID', id) + row('设备类型', attrs.device_class || '—');
    var curH = (S.sparkHours && S.sparkHours[id]) || SPARK_HOURS;
    var rangeBtns = isNumberSensor(tile, attrs) ? '<div class="opts" style="margin-bottom:8px">' +
      [6, 24, 168].map(function (h) {
        return '<button class="opt' + (curH === h ? ' on' : '') + '" data-act="spark-range:' + h + '">' +
          (h === 168 ? '7天' : h + '小时') + '</button>';
      }).join('') + '</div>' : '';
    var spark = isNumberSensor(tile, attrs) ? '<div class="spark-slot" data-spark="' + esc(id) + '">加载曲线…</div>' : '';
    var head = '<div class="sheet-hero"><div class="hero-val">' + esc(plainVal(tile, st, attrs)) + '</div></div>';
    return head + rangeBtns + spark + rows;
  }

  function lightSheet(tile, id, st, attrs) {
    var on = st === 'on';
    var pct = on ? lightPct(attrs) : 0;
    var hasBri = hasBrightness(attrs);
    var hasCt = hasColorTemp(attrs);
    if (!hasBri) pct = 0;
    var cool = 0;
    if (hasCt) {
      var min = num(attrs.min_mireds, 153), max = num(attrs.max_mireds, 500);
      var mireds = num(attrs.color_temp, min);
      cool = Math.round((max - mireds) / Math.max(1, max - min) * 100);
      cool = Math.max(0, Math.min(100, cool));
    }
    /* HA 参考：大百分比在上、竖滑条居中、电源钮在下 */
    return '<div class="sheet-hero">' +
      '<div class="hero-val" data-role="s-val">' + (on ? (hasBri ? pct + '<span class="u">%</span>' : '开') : '关') + '</div>' +
      '<div class="hero-sub">' + (on ? '已开启' : '已关闭') + '</div></div>' +
      (hasBri ? '<div class="vpad" data-role="vpad"><div class="vpad-fill" data-role="vfill" style="height:' + pct + '%"></div></div>' +
        '<input class="slider vhide" type="range" min="1" max="100" value="' + pct + '" data-role="brightness">' : '') +
      '<div class="sheet-power"><button class="hero-btn' + (on ? ' on' : '') + '" data-act="toggle">' + svg('power') + '</button></div>' +
      (hasBri ? '<div class="opts" style="margin-top:10px">' +
        [25, 50, 75, 100].map(function (b) {
          return '<button class="opt' + (pct === b ? ' on' : '') + '" data-act="bri:' + b + '">' + b + '%</button>';
        }).join('') + '</div>' : '') +
      (hasCt ? '<div class="ctl-label">色温 <b data-role="s-ct">' + (100 - cool) + '%</b></div>' +
        '<input class="slider" type="range" min="0" max="100" value="' + (100 - cool) + '" data-role="ct" style="--pct:' + (100 - cool) + '%">' : '') +
      (hasColor(attrs) ? swRow(attrs) : '') +
      effectRow(attrs);
  }

  /* 圆环多挡控件：N 个扇区沿圆周排布，点扇区切到该挡（替代一行文字按钮，少字多看形） */
  function ringPol(cx, cy, r, deg) {
    var a = deg * Math.PI / 180;
    return [(cx + r * Math.cos(a)).toFixed(1), (cy + r * Math.sin(a)).toFixed(1)];
  }
  function ringHtml(items, cur, prefix, center) {
    var n = items.length;
    if (!n) return '';
    var cx = 80, cy = 80, R = 76, r0 = 48;
    var step = 360 / n, gap = Math.min(4, step * 0.12);
    var h = '';
    for (var i = 0; i < n; i++) {
      var a0 = -90 + i * step + gap / 2, a1 = -90 + (i + 1) * step - gap / 2;
      var p0 = ringPol(cx, cy, R, a0), p1 = ringPol(cx, cy, R, a1);
      var p2 = ringPol(cx, cy, r0, a1), p3 = ringPol(cx, cy, r0, a0);
      var on = items[i].k === cur;
      h += '<path class="ring-seg' + (on ? ' on' : '') + '" data-act="' + prefix + items[i].k + '" d="M' + p0[0] + ' ' + p0[1] +
        ' A' + R + ' ' + R + ' 0 0 1 ' + p1[0] + ' ' + p1[1] +
        ' L' + p2[0] + ' ' + p2[1] +
        ' A' + r0 + ' ' + r0 + ' 0 0 0 ' + p3[0] + ' ' + p3[1] + ' Z"></path>';
      var lm = ringPol(cx, cy, (R + r0) / 2, (a0 + a1) / 2);
      h += '<text class="ring-lbl' + (on ? ' on' : '') + '" x="' + lm[0] + '" y="' + (parseFloat(lm[1]) + 4) + '" text-anchor="middle">' + esc(items[i].t) + '</text>';
    }
    if (center && center.txt) {
      h += '<text class="ring-c"' + (center.act ? ' data-act="' + center.act + '"' : '') +
        ' x="80" y="84" text-anchor="middle">' + esc(center.txt) + '</text>';
    }
    return '<div class="ring-wrap"><svg class="ring" viewBox="0 0 160 160">' + h + '</svg></div>';
  }

  /* 5 空调定时：睡眠关——选个时长到点自动关空调（本地计时器，不依赖 HA 集成） */
  function sleepRow(id) {
    var t = (editState().sleep || {})[id];
    var live = t && t > Date.now();
    var items = [{ k: '30', t: '30分' }, { k: '60', t: '1小时' }, { k: '120', t: '2小时' }];
    var center = live
      ? { txt: '剩' + Math.max(1, Math.round((t - Date.now()) / 60000)) + '分·取消', act: 'sleep-cancel:' + id }
      : { txt: '定时', act: '' };
    return '<div class="ctl-cell"><div class="ctl-label">定时</div>' + ringHtml(items, null, 'sleep-set:' + id + ':', center) + '</div>';
  }

  function climateSleepPump() {
    var sleep = (editState().sleep || {});
    var now = Date.now();
    var changed = false;
    for (var id in sleep) {
      if (sleep[id] && sleep[id] <= now) {
        delete sleep[id];
        changed = true;
        callService('climate', 'set_hvac_mode', { entity_id: id, hvac_mode: 'off' });
        toast('睡眠定时到，已关空调');
        actLog('sleep off ' + id);
      }
    }
    if (changed) {
      var e = editState(); e.sleep = sleep;
      storeWrite('hc.edit', JSON.stringify(e));
      refreshSheet();
    }
  }

  /* HA 参考：开口弧环示温度位置 + 圆心模式大字/温度小字 */
  function arcRing(frac, big, sub) {
    var a0 = 135, a1 = 405;
    var av = a0 + (a1 - a0) * frac;
    function pol(deg, r) {
      return [(100 + r * Math.cos(deg * Math.PI / 180)).toFixed(1),
        (100 + r * Math.sin(deg * Math.PI / 180)).toFixed(1)];
    }
    var p0 = pol(a0, 78), p1 = pol(a1, 78), pv = pol(av, 78);
    var h = '<path class="arc-track" d="M' + p0[0] + ' ' + p0[1] + ' A78 78 0 1 1 ' + p1[0] + ' ' + p1[1] + '"></path>';
    if (frac > 0.005) h += '<path class="arc-val" d="M' + p0[0] + ' ' + p0[1] + ' A78 78 0 ' + ((av - a0) > 180 ? 1 : 0) + ' 1 ' + pv[0] + ' ' + pv[1] + '"></path>';
    h += '<circle class="arc-knob" cx="' + pv[0] + '" cy="' + pv[1] + '" r="9"></circle>';
    h += '<text class="arc-big" x="100" y="100" text-anchor="middle">' + esc(big) + '</text>';
    h += '<text class="arc-sub" x="100" y="128" text-anchor="middle">' + esc(sub) + '</text>';
    return '<div class="arc-wrap"><svg viewBox="0 0 200 200" class="arc">' + h + '</svg></div>';
  }

  function climateSheet(tile, id, st, attrs) {
    var cur = num(attrs.current_temperature, NaN);
    var tgt = num(attrs.temperature, 24);
    var modes = attrs.hvac_modes || ['off', 'cool', 'heat', 'dry', 'fan_only', 'auto'];
    var fans = attrs.fan_modes || [];
    var modeItems = modes.map(function (m) { return { k: m, t: m === 'off' ? '关' : (HVAC[m] || m) }; });
    var fanItems = fans.map(function (f) { return { k: f, t: FAN_NAME[f] || f }; });
        /* 摆风：实体支持 swing_modes 时给开关行 */
    var swings = attrs.swing_modes || [];
    var swingItems = swings.map(function (m) {
      return { k: m, t: m === 'off' ? '关' : (m === 'vertical' ? '上下' : (m === 'horizontal' ? '左右' : m)) };
    });
    /* 特殊模式：实体支持 preset_modes 时给圆环（睡眠/经济/静音…） */
    var presets = attrs.preset_modes || [];
    var presetItems = presets.map(function (m) { return { k: m, t: String(m) }; });
    /* 详情弹层各环组横排一行（用户嫌竖排太大） */
    var cells = '<div class="ctl-cell"><div class="ctl-label">模式</div>' + ringHtml(modeItems, st, 'mode:') + '</div>';
    if (fans.length) cells += '<div class="ctl-cell"><div class="ctl-label">风速</div>' + ringHtml(fanItems, attrs.fan_mode, 'fan:') + '</div>';
    if (swings.length) cells += '<div class="ctl-cell"><div class="ctl-label">摆风</div>' + ringHtml(swingItems, attrs.swing_mode, 'swing:') + '</div>';
    if (presets.length) cells += '<div class="ctl-cell"><div class="ctl-label">特殊</div>' + ringHtml(presetItems, attrs.preset_mode, 'preset:') + '</div>';
    var ringsRow = '<div class="ctl-grid">' + cells;
    var caps = climateTempCaps(attrs);
    var noTemp = !caps.single && !caps.range;
    if (noTemp) {
      var heroMode = (st === 'off' || st === 'unavailable') ? '关' : (HVAC[st] || st);
      return '<div class="sheet-hero"><div class="hero-val" data-role="s-val">' + heroMode + '</div>' +
        '<div class="hero-sub">' + (isNaN(cur) ? '' : '室温 ' + cur.toFixed(1) + '°C · ') + (HVAC[st] || st) + '</div></div>' +
        ringsRow + sleepRow(id) + '</div>';
    }
    var dual = dualTarget(attrs);
    if (dual) {
      var hero = st === 'off' || st === 'unavailable' ? '关' : fmtTemp(dual.low) + '–' + fmtTemp(dual.high) + '<span class="u">°C</span>';
      return '<div class="sheet-hero"><div class="hero-val" data-role="s-val">' + hero + '</div>' +
        '<div class="hero-sub">' + (isNaN(cur) ? '' : '室温 ' + cur.toFixed(1) + '°C · ') + (HVAC[st] || st) + '</div></div>' +
        '<div class="temp-row"><button class="round" data-act="templow-">' + svg('minus') + '</button>' +
        '<span style="display:inline-block;width:16px"></span>' +
        '<button class="round" data-act="templow+">' + svg('plus') + '</button>' +
        '<div class="hero-sub" style="margin-left:auto">制热下限 ' + fmtTemp(dual.low) + '°C</div></div>' +
        '<div class="temp-row"><button class="round" data-act="temphigh-">' + svg('minus') + '</button>' +
        '<span style="display:inline-block;width:16px"></span>' +
        '<button class="round" data-act="temphigh+">' + svg('plus') + '</button>' +
        '<div class="hero-sub" style="margin-left:auto">制冷上限 ' + fmtTemp(dual.high) + '°C</div></div>' +
      ringsRow + sleepRow(id) + '</div>';
    }
    /* HA 参考：弧环+圆心读数替 hero 大数字，−/+ 居中放环下 */
    var lo = num(attrs.min_temp, 16), hi = num(attrs.max_temp, 32);
    var frac = Math.max(0, Math.min(1, (tgt - lo) / Math.max(0.5, hi - lo)));
    var modeTxt = (st === 'off' || st === 'unavailable') ? '关' : (HVAC[st] || st);
    var subTxt = fmtTemp(tgt) + '°C' + (isNaN(cur) ? '' : ' · 室温 ' + cur.toFixed(1) + '°C') +
      (attrs.fan_mode ? ' · ' + (FAN_NAME[attrs.fan_mode] || attrs.fan_mode) : '');
    return arcRing(frac, modeTxt, subTxt) +
      '<div class="temp-row-c"><button class="round" data-act="temp-">' + svg('minus') + '</button>' +
      '<button class="round" data-act="temp+">' + svg('plus') + '</button></div>' +
      ringsRow + sleepRow(id) + '</div>';
  }

  function coverSheet(tile, id, st, attrs) {
    var pos = Math.round(num(attrs.current_position, st === 'closed' ? 0 : 100));
    var posOk = hasPosition(attrs);
    var heroTxt = posOk ? pos + '<span class="u">%</span>' : (st === 'closed' ? '关' : '开');
    return '<div class="sheet-hero"><div class="hero-val" data-role="s-val">' + heroTxt + '</div>' +
      '<div class="hero-sub">' + (COVER_STATE[st] || st) + '</div></div>' +
      (posOk ? '<div class="ctl-label">开合度 <b data-role="s-pos">' + pos + '%</b></div>' +
        '<input class="slider" type="range" min="0" max="100" value="' + pos + '" data-role="position" style="--pct:' + pos + '%">' +
        '<div class="opts" style="margin-top:10px">' +
        [25, 50, 75].map(function (b) {
          return '<button class="opt' + (pos === b ? ' on' : '') + '" data-act="cover-pos:' + b + '">' + b + '%</button>';
        }).join('') + '</div>' : '') +
      '<div class="opts" style="margin-top:16px">' +
      '<button class="opt" data-act="cover-open">打开</button>' +
      '<button class="opt" data-act="cover-stop">暂停</button>' +
      '<button class="opt" data-act="cover-close">关闭</button></div>';
  }

  function renderSheet() {
    var item = S.sheetItem;
    if (!item) return;
    var tile = item.tile, id = tile.entity;
    var st = stateOf(id), attrs = attrsOf(id);
    var body;
    if (tile.type === 'light') body = lightSheet(tile, id, st, attrs);
    else if (tile.type === 'climate') body = climateSheet(tile, id, st, attrs);
    else if (isAuto(tile)) body = automationSheet(tile, id, st, attrs);
    else if (tile.type === 'cover') body = coverSheet(tile, id, st, attrs);
    else if (tile.type === 'camera') body = cameraSheet(tile, id, st, attrs);
    else if (tile.type === 'select') body = selectSheet(tile, id, st, attrs);
    else if (tile.type === 'media') body = mediaSheet(tile, id, st, attrs);
    else if (tile.type === 'tracker') body = trackerSheet(tile, id, st, attrs);
    else if (tile.type === 'number') body = numberSheet(tile, id, st, attrs);
    else if (tile.type === 'text') body = textSheet(tile, id, st, attrs);
    else body = sensorSheet(tile, id, st, attrs);

    /* 弹层开着时每个状态事件都重排一次整块 markup + 重绑 5 个监听。
       描边色先写（它可能只随色温变，markup 不变）；markup 没变就不动 DOM、不重绑监听。 */
    var rawA = accentFor(tile);
    el.sheet.style.setProperty('--accent', themeAcc(rawA));
    el.sheet.style.setProperty('--acc-c', accContainer(rawA));
    el.sheet.style.setProperty('--acc-line', accLine(rawA));
    var html = '<div class="sheet-head"><div><div class="sheet-name">' + esc(displayName(tile)) + '</div>' +
      '<div class="sheet-room">' + esc((item.room ? item.room + ' · ' : '') + id) + '</div></div>' +
      (tile && tile.entity ? '<button class="sheet-rename" data-act="rename-open" title="重命名">' + svg('edit') + '</button>' +
        '<button class="sheet-rename" data-act="icon-open" title="图标">' + svg(iconFor(tile)) + '</button>' : '') +
      '<button class="sheet-close" data-act="close">' + svg('close') + '</button></div>' +
      '<div class="sheet-body">' + body + '</div>';
    if (html === S.sheetHtml) return;
    S.sheetHtml = html;
    el.sheetInner.innerHTML = html;
    bindSheetInputs();
    /* 自动化弹层：拉最近触发日志 */
    if (S.sheetItem && S.sheetItem.tile && isAuto(S.sheetItem.tile)) loadAutoLog(S.sheetItem.tile.entity);
  }

  function refreshSheet() {
    if (!S.sheetEntity || S.dragging) return;
    /* 子弹层（图标/尺寸/重命名）开着时，状态推送别把它盖成卡片详情 */
    if (S.sheetShow === 'icon' || S.sheetShow === 'size' || S.sheetShow === 'rename') return;
    renderSheet();
  }

  function bindSheetInputs() {
    bindAddSearch();
    /* 选择卡搜索框：输入关键字过滤选项按钮 */
    var ss = el.sheetInner.querySelector('[data-role="sel-search"]');
    if (ss) ss.addEventListener('input', function () {
      var kw = ss.value;
      var opts = el.sheetInner.querySelectorAll('.opts.multi .opt');
      for (var j = 0; j < opts.length; j++) {
        opts[j].style.display = opts[j].textContent.indexOf(kw) >= 0 ? '' : 'none';
      }
    });
    /* 数字卡 ± 按钮长按连点加速（400ms 后每 140ms一步） */
    var stepBtns = el.sheetInner.querySelectorAll('[data-act^="num-step"]');
    for (var k = 0; k < stepBtns.length; k++) {
      (function (btn) {
        var t1 = null, t2 = null;
        function stop() { clearTimeout(t1); clearInterval(t2); t1 = null; t2 = null; }
        function start() {
          stop();
          t1 = setTimeout(function () {
            t2 = setInterval(function () {
              btn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            }, 140);
          }, 400);
        }
        btn.addEventListener('touchstart', start);
        btn.addEventListener('mousedown', start);
        btn.addEventListener('touchend', stop);
        btn.addEventListener('touchcancel', stop);
        btn.addEventListener('mouseup', stop);
        btn.addEventListener('mouseleave', stop);
      })(stepBtns[k]);
    }
    /* 竖滑条：拖/点哪就设哪，值写进隐藏 range 走原有 input/change 通道 */
    var vp = el.sheetInner.querySelector('[data-role="vpad"]');
    if (vp && !vp.__vbind) {
      vp.__vbind = 1;
      var vset = function (ev) {
        var r = vp.getBoundingClientRect();
        var y = (ev.touches && ev.touches[0] ? ev.touches[0].clientY : ev.clientY);
        var p = Math.max(1, Math.min(100, Math.round((1 - (y - r.top) / r.height) * 100)));
        var fill = vp.querySelector('[data-role="vfill"]');
        var inp = el.sheetInner.querySelector('[data-role="brightness"]');
        if (fill) fill.style.height = p + '%';
        if (inp && String(inp.value) !== String(p)) {
          inp.value = p;
          /* 拖拽中只发 input（本地画）；change = 向 HA 发命令，挪到松手时发一次，
             不然每个 touchmove 都打一发 HTTP，HA 被打满、手感更卡 */
          inp.dispatchEvent(new Event('input'));
        }
        if (ev.preventDefault) ev.preventDefault();
      };
      var vCommit = function () {
        var inp = el.sheetInner.querySelector('[data-role="brightness"]');
        if (inp) inp.dispatchEvent(new Event('change'));
      };
      vp.addEventListener('touchstart', vset);
      vp.addEventListener('touchmove', vset);
      vp.addEventListener('touchend', vCommit);
      vp.addEventListener('touchcancel', vCommit);
      vp.addEventListener('mousedown', vset);
      vp.addEventListener('mousemove', function (ev) { if (ev.buttons) vset(ev); });
      document.addEventListener('mouseup', function (ev) { if (vp.contains(ev.target) || S.dragging) vCommit(); });
    }
    var inputs = el.sheetInner.querySelectorAll('input[type=range]');
    for (var i = 0; i < inputs.length; i++) {
      inputs[i].addEventListener('input', onSliderInput);
      inputs[i].addEventListener('change', onSliderCommit);
      inputs[i].addEventListener('touchstart', function () { S.dragging = true; });
      inputs[i].addEventListener('touchend', function () { S.dragging = false; });
      inputs[i].addEventListener('mousedown', function () { S.dragging = true; });
      inputs[i].addEventListener('mouseup', function () { S.dragging = false; });
    }
  }

  function onSliderInput(ev) {
    var r = ev.target, role = r.getAttribute('data-role'), v = parseInt(r.value, 10);
    r.style.setProperty('--pct', v + '%');
    var item = S.sheetItem;
    if (!item) return;
    var id = item.tile.entity;
    if (role === 'brightness') {
      patch(id, 'on', { brightness: Math.round(v * 255 / 100) });
      var sv = el.sheetInner.querySelector('[data-role="s-val"]');
      if (sv) sv.innerHTML = v + '<span class="u">%</span>';
      var lb = el.sheetInner.querySelector('[data-role="s-bpct"]');
      if (lb) lb.textContent = v + '%';
    } else if (role === 'position') {
      patch(id, null, { current_position: v });
      var sv2 = el.sheetInner.querySelector('[data-role="s-val"]');
      if (sv2) sv2.innerHTML = v + '<span class="u">%</span>';
      var lb2 = el.sheetInner.querySelector('[data-role="s-pos"]');
      if (lb2) lb2.textContent = v + '%';
    } else if (role === 'ct') {
      var lb3 = el.sheetInner.querySelector('[data-role="s-ct"]');
      if (lb3) lb3.textContent = v + '%';
    } else if (role === 'vol') {
      var lb4 = el.sheetInner.querySelector('[data-role="s-vol"]');
      if (lb4) lb4.textContent = v + '%';
    } else if (role === 'num') {
      var nmin = parseFloat(r.getAttribute('data-min')), nmax = parseFloat(r.getAttribute('data-max'));
      var nv = parseFloat(r.value);
      var npct = (nmax > nmin) ? Math.round((nv - nmin) / (nmax - nmin) * 100) : 0;
      r.style.setProperty('--pct', npct + '%');
      var itemN = S.sheetItem;
      if (itemN) patch(itemN.tile.entity, String(nv), null);
      var svN = el.sheetInner.querySelector('[data-role="s-val"]');
      if (svN) svN.textContent = String(nv);
      var lbN = el.sheetInner.querySelector('[data-role="s-num"]');
      if (lbN) lbN.textContent = String(nv);
    }
  }

  function onSliderCommit(ev) {
    var r = ev.target, role = r.getAttribute('data-role'), v = parseInt(r.value, 10);
    var item = S.sheetItem;
    if (!item) return;
    var id = item.tile.entity;
    updateByEntity(id);   /* 拖拽期 patch 限流攒下的最后一笔，松手补齐 */
    if (role === 'brightness') {
      callService('light', 'turn_on', { entity_id: id, brightness_pct: v }).then(null, function () {});
    } else if (role === 'position') {
      callService('cover', 'set_cover_position', { entity_id: id, position: v }).then(null, function () {});
    } else if (role === 'ct') {
      var attrs = attrsOf(id);
      var min = num(attrs.min_mireds, 153), max = num(attrs.max_mireds, 500);
      var mireds = Math.round(max - (max - min) * (v / 100));
      callService('light', 'turn_on', { entity_id: id, color_temp: mireds }).then(null, function () {});
    } else if (role === 'vol') {
      callService('media_player', 'volume_set', { entity_id: id, volume_level: v / 100 }).then(null, function () {});
    } else if (role === 'num') {
      callService('number', 'set_value', { entity_id: id, value: parseFloat(r.value) }).then(null, function () {});
    }
  }

  /* ---------------- 顶栏 ---------------- */
  function tick() {
    S.tickCount = (S.tickCount || 0) + 1;
    if (S.tickCount % 600 === 0) checkMemGuard(false);
    var d = new Date();
    var hm = pad(d.getHours()) + ':' + pad(d.getMinutes());
    /* 同一分钟内不要重复写 textContent：每秒一次 DOM 写入会白白触发排版/合成 */
    if (el.dimTime && el.dimTime.textContent !== hm) el.dimTime.textContent = hm;
    if (el.time.textContent !== hm) el.time.textContent = hm;
    var ds = (d.getMonth() + 1) + '月' + d.getDate() + '日 · ' + WD[d.getDay()];
    if (el.date.textContent !== ds) el.date.textContent = ds;
    maybeNightlyReload();
    /* 自动亮度：每分钟评估一次（时段切换/人员变化即时生效见 renderWho 与 setPref） */
    if (hm !== S.briMin) { S.briMin = hm; autoBriPump(false); }
  }

  /* 顶栏天气：HA 有 weather.* 实体就用实体；没有就回落到 HCWeather 的数据
 * （open-meteo / 新缓存）——以前只认实体，HA 没配天气集成时顶栏永远空白。
 * 'ha' 来源的缓存意味着实体已消失，不画它的过期数据。读数没变就直接返回。 */
  var weatherSig = null;
  function renderWeather() {
    var w = null;
    for (var id in S.states) if (id.indexOf('weather.') === 0) { w = S.states[id]; break; }
    var sig, use;
    if (w) {
      var attrs = w.attributes || {};
      sig = 'ha|' + w.state + '|' + (attrs.temperature == null ? '' : Math.round(num(attrs.temperature, 0)));
      if (sig === weatherSig) return;
      weatherSig = sig;
      var info = WEATHER[w.state] || [w.state, 'cloud'];
      var temp = attrs.temperature != null ? '<span class="w-temp">' + Math.round(num(attrs.temperature, 0)) + '°C</span>' : '';
      el.weather.innerHTML = svg(info[1]) + '<span>' + esc(info[0]) + '</span>' + temp;
      return;
    }
    var st = window.HCWeather ? window.HCWeather.status() : null;
    use = !!(st && st.t != null && st.src !== 'ha' && (st.fresh || st.src === 'open-meteo'));
    sig = use ? 'wx|' + st.src + '|' + st.t + '|' + st.text : 'none';
    if (sig === weatherSig) return;
    weatherSig = sig;
    el.weather.innerHTML = use
      ? svg(st.icon || 'cloud') + '<span>' + esc(st.text || '') + '</span><span class="w-temp">' + Math.round(st.t) + '°C</span>'
      : '';
  }

  /* 顶栏天气自己取数：待机页的 paint() 只在调暗时跑，亮屏时没人刷 HCWeather。
   * onStates（首载/重连）后拉一次，之后每 5 分钟一次；缓存新鲜时 refresh 直接返回，不发请求。 */
  var wxPumpTimer = 0;
  /* 50 插件泵：启动后拉一次 HA 用户数据里的插件脚本执行（每会话一次） */
  function pluginPump() {
    if (S.pluginLoaded) return;
    if (!prefs().pluginOn) return;
    if (!window.HCStore || !HCStore.available || !HCStore.wsCall) return;
    S.pluginLoaded = true;
    HCStore.wsCall({ type: 'frontend/get_user_data', key: 'homecontrol.plugin' }, function (ok, res) {
      if (!ok) { actLog('plugin fetch failed'); return; }
      var v = res && res.value;
      if (!v) { toast('插件脚本为空（HA 用户数据 homecontrol.plugin）'); return; }
      try {
        (new Function(v))();
        toast('插件脚本已加载（' + v.length + ' 字符）');
        actLog('plugin loaded ' + v.length);
      } catch (e) {
        toast('插件脚本报错：' + e);
        actLog('plugin error ' + e);
      }
    });
  }

  /* 23 闹钟泵：10 秒一轮，到点弹一次提醒（当天只响一次） */
  var alarmFiredDay = '';
  function alarmPump() {
    if (!S.alarmTimer) S.alarmTimer = setInterval(alarmPump, 10000);
    var pa = prefs();
    if (!pa.alarmOn) return;
    var d = new Date();
    var day = d.getFullYear() + '-' + d.getMonth() + '-' + d.getDate();
    if (alarmFiredDay === day) return;
    if (timeText(d.getHours() * 60 + d.getMinutes()) === timeText(num(pa.alarmTime, 420))) {
      alarmFiredDay = day;
      toast('⏰ 闹钟时间到了');
      actLog('alarm fired ' + day);
    }
  }

  function wxPump() {
    if (!window.HCWeather || !window.HCWeather.refresh) return;
    window.HCWeather.refresh(function (ok) { if (ok) { renderWeather(); repaintWxCard(); } });
    if (!wxPumpTimer) wxPumpTimer = setInterval(wxPump, 5 * 60 * 1000);
  }

  /* 24 天气预报卡：网格先于天气缓存画出来时会空一格，缓存到了补画逐日行和副行 */
  function repaintWxCard() {
    var c = document.querySelector('[data-entity="__wx__"]');
    if (!c) return;
    var mid = c.querySelector('.tile-mid');
    if (mid && (window.HCWeather.days() || []).length && !mid.querySelector('.wx-day')) {
      mid.innerHTML = midHtml({ entity: '__wx__', type: 'weather' });
    }
    var sub = c.querySelector('.t-sub');
    if (sub) {
      var t = subText({ entity: '__wx__' }, '', {});
      if (t && sub.textContent.indexOf(t) < 0) sub.textContent = t;
    }
  }

  /* ---------------- 住户头像 + 在家/离家（HA 的 person.*） ---------------- */
  var WHO_MAX = 3;

  /** 从 states 里挑出 person.*（按 entity_id 排序，最多 3 个） */
  function personList() {
    var out = [];
    for (var id in S.states) {
      if (id.indexOf('person.') !== 0) continue;
      var st = S.states[id];
      if (st) out.push(st);
    }
    out.sort(function (a, b) { return String(a.entity_id) < String(b.entity_id) ? -1 : 1; });
    return out.length > WHO_MAX ? out.slice(0, WHO_MAX) : out;
  }

  /** person 的 state 说人话：home/not_home 翻译，自定义区域名原样显示 */
  function whoState(st) {
    var s = String(((st && st.state) == null) ? '' : st.state);
    if (s === 'home') return { text: '在家', home: true };
    if (s === 'not_home') return { text: '离家', home: false };
    if (!s || s === 'unknown' || s === 'unavailable') return { text: '状态未知', home: false };
    return { text: s, home: false };
  }

  /** entity_picture 常是相对路径（/api/image/serve/…），拼成 WebView 能直接取的绝对地址 */
  function avatarUrl(pic) {
    var p = String((pic == null) ? '' : pic);
    if (!p) return '';
    if (/^(https?:|data:)/i.test(p)) return p;
    var base = haHttpBase((S.ha && S.ha.url) || (cfg.ha && cfg.ha.url) || '');
    if (!base) return '';
    return base + (p.charAt(0) === '/' ? p : '/' + p);
  }

  /** 头像加载不出来时露出的首字母 */
  function whoInitial(st) {
    var n = String(((st && st.attributes) || {}).friendly_name || '');
    return n ? n.charAt(0).toUpperCase() : '?';
  }

  function whoLabel(st) {
    var a = (st && st.attributes) || {};
    return String(a.friendly_name || st.entity_id);
  }

  function whoHtml(list) {
    var html = '';
    for (var i = 0; i < list.length; i++) {
      var st = list[i], w = whoState(st), a = st.attributes || {};
      var url = avatarUrl(a.entity_picture);
      html += '<span class="who-av' + (w.home ? ' home' : '') + '" title="' +
        esc(whoLabel(st)) + ' · ' + esc(w.text) + '">' +
        '<b>' + esc(whoInitial(st)) + '</b>' +
        (url ? '<img src="' + esc(url) + '" alt="" data-role="pic">' : '') +
        '</span>';
    }
    return html;
  }

  /** 头像图挂了（HA 关了匿名访问/图被删）就退回首字母，别留一个碎图标 */
  function bindWhoImgs() {
    var imgs = el.who.querySelectorAll('img');
    for (var i = 0; i < imgs.length; i++) {
      imgs[i].onerror = function () { if (this.parentNode) this.parentNode.removeChild(this); };
    }
  }

  /**
   * 离家熄屏 / 在家亮屏（桥 setScreenPolicy）。规则保守：
   *   有人 home → 亮屏；所有人都 not_home → 熄屏；
   *   HA 里没有 person.* 或状态全 unknown → 不动屏幕（宁可一直亮着，别把屏关死）。
   * home 传数字（renderWho 已经数过），不传就自己数一遍。
   */
  function applyScreenPolicy(list, home) {
    var b = window.AndroidBridge;
    if (!b || !b.setScreenPolicy) return;
    if (!prefs().awayScreen) { try { b.setScreenPolicy(true, 0); } catch (e) { } return; }
    if (!list) list = personList();
    if (!list.length) return;
    if (home == null) {
      home = 0;
      for (var j = 0; j < list.length; j++) if (whoState(list[j]).home) home++;
    }
    var away = 0;
    for (var i = 0; i < list.length; i++) if (String(list[i].state) === 'not_home') away++;
    try {
      if (home > 0) b.setScreenPolicy(true, 0);
      else if (away > 0) b.setScreenPolicy(false, num(prefs().awayOff, 5000));
    } catch (e) { }
  }

  /** Java 侧的全黑兜底：ROM 不认屏幕超时时，它调这个把页面压成纯黑（配合背光最低≈熄屏） */
  window.__hcBlackout = function (on) {
    var el = document.getElementById('blackout');
    if (!el) {
      el = document.createElement('div');
      el.id = 'blackout';
      document.body.appendChild(el);
      // 全黑时遮罩吃掉点击（.on 是 pointer-events:auto），碰一下就醒，别穿透到下面的卡片
      el.addEventListener('click', function () {
        if (window.AndroidBridge && AndroidBridge.wakeBlackout) AndroidBridge.wakeBlackout();
      });
    }
    el.className = on ? 'on' : '';
  };

  /** Android 6+ 改屏幕超时要在系统设置里允许一次；没允许就给出跳转按钮（5.x 装包就有，不用提） */
  function screenAuthRow() {
    var b = window.AndroidBridge;
    if (!b || !b.screenWritable) return '';
    var old = false;
    try { old = num((JSON.parse(b.info() || '{}') || {}).sdk, 0) < 23; } catch (e) { }
    if (old) return '';
    var ok;
    try { ok = b.screenWritable(); } catch (e) { ok = false; }
    if (ok) return '<div class="set-row"><div class="set-k">熄屏授权</div><div class="set-v">已允许</div></div>';
    return '<div class="set-row"><div class="set-k">熄屏授权</div><div class="set-v">' +
      '<button class="btn" data-act="screen-auth">去系统设置允许</button></div></div>';
  }

  function renderWho() {
    if (!el.who) return;
    var list = personList();
    if (!list.length) {
      S.whoSig = '';
      el.who.className = 'who';
      el.who.innerHTML = '';
      el.who.style.display = 'none';
      return;
    }
    var sig = [], i, home = 0;
    for (i = 0; i < list.length; i++) {
      var a = list[i].attributes || {};
      sig.push(list[i].entity_id + '|' + list[i].state + '|' + String(a.entity_picture || '') + '|' + String(a.friendly_name || ''));
      if (whoState(list[i]).home) home++;
    }
    var txt = (list.length === 1) ? whoState(list[0]).text : (home + '/' + list.length + ' 在家');
    el.who.className = 'who' + (home && home === list.length ? ' home' : ' away');
    el.who.style.display = '';
    var s = sig.join(',');
    var t = el.who.querySelector('.who-t');
    if (s === S.whoSig && t) {                       /* 只更新文字，避免频繁重载头像图片 */
      if (t.textContent !== txt) t.textContent = txt;
      applyScreenPolicy(list, home);                 /* 文字没变但状态可能刚翻：策略照旧要更新 */
      autoBriPump(false);                            /* 自动亮度同样跟着人员状态走 */
      return;
    }
    S.whoSig = s;
    el.who.innerHTML = whoHtml(list) + '<span class="who-t">' + esc(txt) + '</span>';
    bindWhoImgs();
    applyScreenPolicy(list, home);
    autoBriPump(false);
  }

  function setStatus(st) {
    /* 未配置时后端会推「模拟数据」，这里保持「未配置」更符合事实 */
    if (S.unconfigured && st && !S.real) st = { connected: st.connected, text: '未配置 · 长按右上角' };
    S.status = st;
    el.status.className = 'status' + (S.unconfigured && !S.real ? ' warn' : (st.connected ? ' ok' : ''));
    el.statusText.textContent = st.text;
  }

  /** 首次上墙：提示怎么接真 HA（只弹一次，避免每次重启都烦人） */
  var GUIDE_KEY = 'hc.guide.v1';

  function guideSheetHtml() {
    return '<div class="cfg-head">先把这块屏接到 Home Assistant</div>' +
      '<div class="g-step"><b>1</b><div><span class="g-t">在 HA 里建一个长期访问令牌</span>' +
      '</div></div>' +
      '<div class="g-step"><b>2</b><div><span class="g-t">把地址和令牌填进这块屏</span>' +
      '</div></div>' +
      '<div class="g-step"><b>3</b><div><span class="g-t">保存后会先探活再连接</span>' +
      '</div></div>' +
      '<div class="cfg-actions">' +
      '<button class="btn primary" data-act="guide-config">填地址和令牌</button>' +
      '<button class="btn" data-act="guide-demo">先看模拟数据</button>' +
      '<button class="btn" data-act="close">关闭</button>' +
      '</div>';
  }

  function openGuideSheet() {
    S.sheetItem = null;
    S.sheetEntity = null;
    el.sheetInner.innerHTML = guideSheetHtml();
    S.sheetOpenedAt = Date.now();
    el.mask.className = 'mask show';
    el.sheet.className = 'sheet show';
    actLog('open guide');
  }

  function dismissGuide() {
    try { localStorage[GUIDE_KEY] = '1'; } catch (e) { }
  }

  function maybeShowGuide() {
    if (!S.unconfigured) return;
    var seen = false;
    try { seen = localStorage[GUIDE_KEY] === '1'; } catch (e) { }
    if (seen) return;
    setTimeout(function () { if (!S.sheetItem && el.sheet.className.indexOf('show') === -1) openGuideSheet(); }, 1200);
  }

  function firstRunHint() {
    var KEY = 'hc.hint.v1';
    try { if (localStorage.getItem(KEY)) return; localStorage.setItem(KEY, '1'); } catch (e) { return; }
    actLog('first-run hint');
    toast('还没接 Home Assistant：长按右上角状态胶囊填地址与令牌', null, null);
  }

  function onStates(states) {
    if (!S.firstStatesAt) {
      S.firstStatesAt = Date.now();
      actLog('first states ' + (S.firstStatesAt - BOOT_T0) + 'ms · 实体 ' + countStates(states));
    }
    S.states = states;
    selfFollow(states);
    renderWeather();
    renderWho();
    wxPump();
    alarmPump();
    pluginPump();
    if (!S.sleepTimer) S.sleepTimer = setInterval(climateSleepPump, 15000);
    if (S.real && !S.layoutReady) { applyAutoLayout(); return; }
    renderGrid(false);
    refreshSheet();
    if (!S.firstGridAt) {
      S.firstGridAt = Date.now();
      actLog('first grid ' + (S.firstGridAt - BOOT_T0) + 'ms');
    }
  }

  /* 39 去抖：突发状态（重连/批量变化）攒一批再刷 DOM，60ms 内的重复更新合并成一次 */
  var updPending = null, updTimer = null;
  function scheduleEntityUpdate(id) {
    if (!updPending) updPending = [];
    updPending.push(id);
    if (updTimer) return;
    updTimer = setTimeout(function () {
      updTimer = null;
      var list = updPending;
      updPending = null;
      /* 同一批里同一实体只更一次：重连爆发时同一实体会连推几条 */
      var seen = {};
      for (var i = 0; i < list.length; i++) {
        if (seen[list[i]]) continue;
        seen[list[i]] = 1;
        updateByEntity(list[i]);
      }
    }, 60);
  }

  /* 增量状态：真实 HA 每来一条 state_changed 只更新对应的那张卡。
     以前是全量副本 + 整屏 70 张卡 pass，4 次/秒，在 Chromium 57 平板上持续占 CPU。 */
  function onState(id, st) {
    if (!id || !st) return;
    S.entityEvents = (S.entityEvents || 0) + 1;
    var prev = S.states[id];
    var wasNa = prev ? isNa(prev.state) : true;
    S.states[id] = st;
    if (!S.real || !S.layoutReady) return;   /* 布局就绪前只存状态，等 onStates 全量渲染 */
    if (window.HCNotify) window.HCNotify.check(id, prev, st);   /* 事件通知：只有实时变化才触发（全量加载/重连走 onStates，不经过这里） */
    if (id.indexOf('weather.') === 0) renderWeather();
    else if (id.indexOf('person.') === 0) renderWho();
    scheduleEntityUpdate(id);
    if (S.sheetEntity === id) refreshSheet();
    /* 离线过滤开着时，「可用/不可用」翻转会改变这张卡该不该显示 */
    if (prefs().offline && wasNa !== isNa(st.state)) renderGrid(false);
    selfFollow(S.states);
  }

  /* ---------------- 上墙省电：空闲变暗 / 夜间调暗（防烧屏，也避免半夜刺眼） ---------------- */
  function dimCfg() {
    var d = cfg.dim || {};
    return {
      idleSec: d.idleSec == null ? 90 : d.idleSec,
      nightStart: d.nightStart == null ? 23 : d.nightStart,
      nightEnd: d.nightEnd == null ? 7 : d.nightEnd,
      nightIdleSec: d.nightIdleSec == null ? 20 : d.nightIdleSec,
      /* 遮罩现在永远是纯黑（config.js 的 level/nightLevel 不再影响背景，只剩背光这一档） */
      level: d.level == null ? 0.88 : d.level,
      nightLevel: d.nightLevel == null ? 0.95 : d.nightLevel,
      /* 暗屏亮度以前没透传：enterDim 只能一直用兜底 0.35，config.js 里的 dim.brightness 形同虚设 */
      brightness: d.brightness == null ? 0.35 : d.brightness
    };
  }

  function isNight() {
    if (!prefs().night) return false;
    var c = dimCfg(), h = new Date().getHours();
    return c.nightStart <= c.nightEnd ? (h >= c.nightStart && h < c.nightEnd)
      : (h >= c.nightStart || h < c.nightEnd);
  }

  function scheduleDim() {
    if (!prefs().autoDim) return;
    var c = dimCfg();
    var sec = isNight() ? c.nightIdleSec : c.idleSec;
    clearTimeout(S.dimTimer);
    if (sec <= 0) return;
    S.dimTimer = setTimeout(enterDim, sec * 1000);
  }

  /* 背光：只作用本窗口，退出时传 -1 恢复系统亮度 */
  function setBacklight(v) {
    var b = window.AndroidBridge;
    if (b && b.setBrightness) { try { b.setBrightness(v); } catch (e) { } }
  }

  function enterDim() {
    /* 背光优先级（2026-12-17 需求）：夜间/离家自动调暗 ＞ 空闲遮罩亮度。
       规则命中时遮罩背光跟着规则走（夜间 5% 就是真 5%，不再被遮罩兜底的 35% 顶掉）；
       没有规则命中才用「空闲调暗亮度」偏好 dimBri（设置页可配，默认 35%）。 */
    var sig = autoBriWant();
    actLog('dim enter' + (sig ? ' ' + sig : ''));
    S.briAutoReal = null;                        /* 遮罩态泵不碰亮度；exitDim 时再按规则重评 */
    setBacklight(sig ? parseInt(sig.split(':')[1], 10) / 100 : Math.max(1, Math.min(100, num(prefs().dimBri, 35))) / 100);
    if (S.sheetItem || S.sheetEntity) { scheduleDim(); return; }
    if (el.dim) {
      /* 纯黑不透明：以前按 level/nightLevel 写成半透明，底下卡片的残影会透出来 */
      el.dim.style.background = '#000';
      el.dim.className = 'dim show';
    }
    S.dimOn = true;
    if (window.DimScreen) window.DimScreen.show();
    if (el.dimTime) {
      var d = new Date();
      el.dimTime.textContent = pad(d.getHours()) + ':' + pad(d.getMinutes());
    }
  }

  function exitDim() {
    if (S.dimOn) actLog('dim exit');
    var pb = num(prefs().bright, 100);
    setBacklight(pb / 100);
    autoBriPump(false);       /* 规则还生效就立刻重新压上（enterDim 把 briAutoReal 清空了） */
    if (!S.dimOn) return;
    S.dimOn = false;
    if (window.DimScreen) window.DimScreen.hide();
    if (el.dim) el.dim.className = 'dim';
    scheduleDim();
  }

  /* 夜间静默重载：老设备内存有限，长期点亮容易越用越卡，每天 reload 一次释放 WebView */
  function maybeNightlyReload() {
    var h = cfg.reloadHour == null ? 4 : cfg.reloadHour;
    var d = new Date();
    if (d.getHours() !== h) return;
    var key = d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
    try {
      if (localStorage.getItem('hc.reload') === key) return;
      localStorage.setItem('hc.reload', key);
    } catch (e) { return; }
    setTimeout(function () { location.reload(); }, 4000);
  }
  /* 防烧屏：确定性轮换整体位移。静态的时钟/卡片边框不会一直压在同一个物理像素上。
   * 13×13 偏移循环覆盖 ±12px（maxShift=2）；refreshEveryMin 是低频整页刷新，
   * 补充消除 LCD 残影，默认 90 分钟。transform 只作用 #app 合成层，不触发整页布局；
   * 只 translate 不 scale——露出的边与 body 同色，缩放反而会裁掉内边距里的内容。 */
  function burnRefreshDue(now) {
    var min = num(cfg.burnIn && cfg.burnIn.refreshEveryMin, 0);
    return min > 0 && now - S.refreshAt >= min * 60000;
  }

  function startPixelShift() {
    if (!prefs().burn) return;
    var bi = cfg.burnIn || {};
    var every = Math.max(10, num(bi.shiftEverySec, 60));
    var max = Math.min(2, Math.max(1, num(bi.maxShift, 2)));
    /* 不 scale：位移露出的边是 body 的 --bg，与页面同色、看不见（dim/sheet 等
       弹层都是 #app 的兄弟节点，不受 transform 影响）；scale 反而把 #app 的
       24px 内边距压薄，负向位移时裁掉时钟/右缘按钮（左上角缺块的根因）。
       只 translate：内边距 24 ≥ 位移 12 + 余量 12。 */
    var app = document.getElementById('app');
    if (!app) return;
    startBurnRefresh();
    var step = function () {
      /* 暗屏时整页重栅格毫无意义（遮罩盖着，画面也没内容在变） */
      if (S.dimOn) return;
      var now = Date.now();
      /* 可选刷新先于位移，避免同一 tick 同时做两件重绘工作。 */
      if (burnRefreshDue(now)) {
        S.refreshAt = now;
        S.shiftIndex = 0;
        location.reload();
        return;
      }
      var idx = S.shiftIndex % BURN_IN_OFFSETS.length;
      S.shiftIndex = (S.shiftIndex + 1) % BURN_IN_OFFSETS.length;
      var dx = BURN_IN_OFFSETS[idx][0] * max;
      var dy = BURN_IN_OFFSETS[idx][1] * max;
      app.style.transform = 'translate(' + dx + 'px,' + dy + 'px)';
      actLog('shift ' + dx + ',' + dy);
    };
    step();
    S.shiftTimer = setInterval(step, every * 1000);
  }

  /* 周期性整页刷新是可选的补充机制，不单独开定时器，避免与位移定时器叠加。
   * 这里只记录起始时间；到期判断由 startPixelShift() 的 tick 统一执行。 */
  function startBurnRefresh() {
    S.refreshAt = Date.now();
  }

function bindDim() {
    /* 唤醒的那一下不能穿透到下面的卡片：唤醒后 400ms 内的指针事件一律吞掉 */
    var swallowUntil = 0;
    var guard = function (ev) {
      if (new Date().getTime() < swallowUntil) {
        if (ev && ev.preventDefault) ev.preventDefault();
        if (ev && ev.stopPropagation) ev.stopPropagation();
        return true;
      }
      return false;
    };
    var wake = function (ev) {
      if (guard(ev)) return;
      briGraceTouch();   /* 用户在：宽限期内自动调暗不压亮度 */
      if (S.dimOn) {
        swallowUntil = new Date().getTime() + 400;
        if (ev && ev.preventDefault) ev.preventDefault();
        if (ev && ev.stopPropagation) ev.stopPropagation();
        exitDim();
        return;
      }
      scheduleDim();
    };
    document.addEventListener('touchstart', wake, true);
    document.addEventListener('touchend', wake, true);
    document.addEventListener('mousedown', wake, true);
    document.addEventListener('mouseup', wake, true);
    document.addEventListener('click', wake, true);
    document.addEventListener('keydown', wake, true);
    window.addEventListener('blur', function () { scheduleDim(); });
    scheduleDim();
  }
  /* ---------------- 49 多 HA 服务器：hc.halist 存 {list:[{name,url,token}], idx} ---------------- */
  function readHaList() {
    try { return JSON.parse(localStorage.getItem('hc.halist') || 'null'); } catch (e) { return null; }
  }
  function writeHaList(hl) {
    try { localStorage.setItem('hc.halist', JSON.stringify(hl)); } catch (e) { }
  }

  /* ---------------- 连接设置（长按右上角状态胶囊打开） ---------------- */
  function cfgSheetHtml() {
    var f = readHaFile() || {};
    var url = haHttpBase(f.url ? String(f.url) : ((cfg.ha && cfg.ha.url) || ''));
    var tok = f.token ? String(f.token) : ((cfg.ha && cfg.ha.token) || '');
    var canSave = !!(window.AndroidBridge && window.AndroidBridge.writeText);
    return '<div class="cfg-head">连接设置</div>' +
      '' +
      '<div class="cfg-row"><div class="cfg-k">地址</div>' +
      '<input class="cfg-in" id="cfgUrl" type="text" onfocus="this.select()" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="http://192.168.1.10:8123" value="' + esc(url) + '"></div>' +
      '<div class="cfg-row"><div class="cfg-k">令牌</div>' +
      '<input class="cfg-in" id="cfgToken" type="text" onfocus="this.select()" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="长期访问令牌" value="' + esc(tok) + '"></div>' +
      (function () {
        var hl = readHaList();
        var list = (hl && hl.list) || [];
        var idx = hl ? num(hl.idx, 0) : 0;
        var h = '<div class="set-sec">服务器列表' + (list.length ? '（' + list.length + '）' : '') + '</div>';
        var li;
        for (li = 0; li < list.length; li++) {
          h += '<div class="cfg-row"><div class="cfg-k">' + (li === idx ? '● ' : '') +
            esc(list[li].name || ('服务器 ' + (li + 1))) + '</div>' +
            '<div class="cfg-v" style="flex:1;text-align:right">' + esc(haHttpBase(list[li].url || '')) + '</div>' +
            (li !== idx ? '<button class="btn" data-act="ha-sw:' + li + '">切换</button>' : '') +
            '<button class="btn" data-act="ha-del:' + li + '">删</button></div>';
        }
        h += '<div class="cfg-actions"><button class="btn" data-act="ha-add">' +
          (list.length ? '把当前地址加进列表' : '启用多服务器（当前地址入列）') + '</button></div>';
        return h;
      })() +
      '<div class="cfg-actions">' +
      '<button class="btn primary" data-act="cfg-save">保存并重连</button>' +
      '<button class="btn" data-act="cfg-mock">改用模拟数据</button>' +
      '<button class="btn" data-act="close">取消</button></div>';
  }

  function openConfigSheet() {
    actLog('open config');
    S.sheetOpenedAt = Date.now();
    S.sheetItem = null;
    S.sheetEntity = null;
    el.sheetInner.innerHTML = cfgSheetHtml();
    el.mask.className = 'mask show';
    el.sheet.className = 'sheet show';
  }

  function saveConfig() {
    var b = window.AndroidBridge;
    if (!b || !b.writeText) { toast('只能在壳 App 内保存配置'); return; }
    /* 存盘/探活都是同步网络调用，先把提示画出来再干活，否则按下去像卡死 */
    toast('正在保存并测试连接…');
    var u = normalizeHa(document.getElementById('cfgUrl').value);
    var t = normalizeToken(document.getElementById('cfgToken').value);
    if (!u || !t) { toast('地址和令牌都要填'); return; }
    var ok = false;
    try { ok = b.writeText(HA_FILE, JSON.stringify({ url: u, token: t })); } catch (e) { ok = false; }
    if (!ok) { toast('保存失败，请检查存储权限'); return; }
    var pr = { status: 0 };
    if (window.__HC_NO_PROBE__ !== true) pr = probeHa(haHttpBase(u), t);
    if (pr.status === 200) {
      toast('令牌有效，已保存，正在重连…');
      setTimeout(function () { location.reload(); }, 700);
    } else if (pr.status === 401 || pr.status === 403) {
      toast('已保存，但令牌被拒绝，请检查令牌');
      S.lastProbe = pr;
    } else if (pr.error) {
      toast('已保存，但连不上这个地址（' + pr.error + '）');
      S.lastProbe = pr;
    } else {
      toast('已保存（' + probeText(pr) + '），正在重连…');
      setTimeout(function () { location.reload(); }, 900);
    }
  }

  function clearConfig() {
    var b = window.AndroidBridge;
    if (!b || !b.removeFile) { toast('只能在壳 App 内修改配置'); return; }
    var ok = false;
    try { ok = b.removeFile(HA_FILE); } catch (e) { ok = false; }
    toast(ok ? '已切回模拟数据，正在重载…' : '删除失败');
    if (ok) setTimeout(function () { location.reload(); }, 700);
  }
  /* ---------------- 自动布局（接真实 HA 时按分区生成房间） ---------------- */
  var HA_FILE = '/sdcard/HomeControl/ha.json';

  function readHaFile() {
    var b = window.AndroidBridge;
    if (!b || !b.readText) return null;
    var raw = '';
    try { raw = b.readText(HA_FILE); } catch (e) { return null; }
    if (!raw) return null;
    try { return JSON.parse(raw); } catch (e) { return null; }
  }

  /** 把用户随手填的地址揉成 WS 端点：
      192.168.1.10:8123            → ws://192.168.1.10:8123/api/websocket
      http://ha:8123/              → ws://ha:8123/api/websocket
      https://ha.example.com       → wss://ha.example.com/api/websocket
      ws://ha:8123/api/websocket   → 原样（只规整协议与结尾）
      令牌里的空白（复制时常带的换行）一并去掉。 */
  function normalizeHa(rawUrl) {
    var u = String(rawUrl == null ? '' : rawUrl).trim();
    if (!u) return '';
    u = u.replace(/^ws(s?):\/\//i, 'HTTP$1://');         /* 统一成 http(s) 再处理，最后换回来 */
    if (!/^https?:\/\//i.test(u)) u = 'http://' + u;
    /* 主机名不区分大小写（HA.local / ha.local 是同一台），路径保持原样 */
    u = u.replace(/^([a-z]+:\/\/)([^\/]+)/i, function (m, scheme, host) {
      return scheme + host.toLowerCase();
    });
    u = u.replace(/\/+$/, '');
    u = u.replace(/\/api\/websocket$/i, '');
    return u.replace(/^http(s?):\/\//i, function (m, s) { return s ? 'wss://' : 'ws://'; }) + '/api/websocket';
  }

  /** WS 端点 → 给人看的 http 地址（诊断页/探活用） */
  function haHttpBase(wsUrl) {
    var u = String(wsUrl == null ? '' : wsUrl).trim();
    if (!u) return '';
    return u.replace(/^wss:\/\//i, 'https://').replace(/^ws:\/\//i, 'http://')
      .replace(/\/api\/websocket\/?$/i, '').replace(/\/+$/, '');
  }

  function normalizeToken(raw) {
    return String(raw == null ? '' : raw).replace(/\s+/g, '');
  }

  /* ---------- 设备名称：清洗 + 自定义覆盖 ---------- */
  var NAMES_KEY = 'hc.names';

  function readNameStore() {
    var o = storeJSON('names', null);
    return o && typeof o === 'object' ? o : {};
  }

  function writeNameStore(o) {
    storeWrite('names', JSON.stringify(o || {}));
  }

  function namesFor(ha) {
    var out = {};
    var f = (ha && ha.names) || null;
    if (f && typeof f === 'object') {
      for (var k in f) if (Object.prototype.hasOwnProperty.call(f, k) && f[k]) out[k] = String(f[k]);
    }
    var local = readNameStore();
    for (var id in local) if (Object.prototype.hasOwnProperty.call(local, id) && local[id]) out[id] = String(local[id]);
    return out;
  }

  var GENERIC_NAME = /^(灯|灯带|开关|插座|静音|提示音|勿扰|温度|湿度|亮度|状态|模式|按键|左键|右键|中键|一键|二键|三键|四键|开\/关|开\/关机|开关机|接触状态|电量|档位)$/;

  /* 显示名：自定义覆盖 > 清洗后的实体名；通用名用设备名补上下文（鱼缸 + 灯 → 鱼缸灯） */
  function displayName(tile) {
    if (!tile) return '';
    var id = tile.entity || '';
    var ov = S.names && S.names[id];
    if (ov) return ov;
    var n = String(tile.name || '').trim();
    var d = String(tile.dev || '').trim();
    if (!n) return d || id.split('.')[1] || id;
    if (!d) return n;
    var same = n.toLowerCase() === d.toLowerCase();
    if (GENERIC_NAME.test(n)) {
      /* 设备名已经以这个词结尾就别再叠（厕所灯 + 灯 → 厕所灯，不要「厕所灯灯」） */
      if (n === '灯' || n === '灯带') {
        return d.length > n.length && d.slice(-n.length) === n ? d : d + n;
      }
      return d === n || d.slice(-(n.length + 1)) === ' ' + n ? d : d + ' ' + n;
    }
    if (same) return d;
    if (n.toLowerCase().indexOf(d.toLowerCase()) === 0) {
      var rest = n.slice(d.length).replace(/^[\s·-]+/, '');
      return rest ? d + ' ' + rest : d;
    }
    return n;
  }

  function setName(id, name) {
    var store = readNameStore();
    var v = String(name || '').trim();
    if (v) store[id] = v; else delete store[id];
    writeNameStore(store);
    S.names = namesFor(S.ha || {});
    actLog('rename ' + id + ' -> ' + (v || '(default)'));
  }

  function clearNames() {
    writeNameStore({});
    S.names = namesFor(S.ha || {});
    actLog('rename reset');
  }

  /* ---------------- 卡片图标自定义（hc.icons：实体 → 图标键） ---------------- */
  var ICONS_KEY = 'hc.icons';

  function readIconStore() {
    var o = storeJSON('icons', null);
    return o && typeof o === 'object' ? o : {};
  }

  function writeIconStore(o) {
    storeWrite('icons', JSON.stringify(o || {}));
  }

  function iconsFor() {
    var out = {};
    var local = readIconStore();
    for (var id in local) {
      if (Object.prototype.hasOwnProperty.call(local, id) && local[id] && ICONS[local[id]]) out[id] = local[id];
    }
    return out;
  }

  function setIcon(id, key) {
    var store = readIconStore();
    var v = String(key || '').trim();
    if (v && ICONS[v]) store[id] = v; else delete store[id];
    writeIconStore(store);
    S.icons = iconsFor();
    actLog('icon ' + id + ' -> ' + (v || '(default)'));
  }

  function resolveHa() {
    var ha = {
      url: (cfg.ha && cfg.ha.url) || '',
      token: (cfg.ha && cfg.ha.token) || '',
      autoLayout: cfg.autoLayout !== false
    };
    var f = readHaFile();
    if (f) {
      if (f.url) ha.url = String(f.url).trim();
      if (f.token) ha.token = String(f.token).trim();
      if (f.autoLayout === false) ha.autoLayout = false;
    }
    /* 49 多服务器：hc.halist 里选中的那条覆盖 url/token */
    var hl = readHaList();
    if (hl && hl.list && hl.list.length) {
      var he = hl.list[Math.min(num(hl.idx, 0), hl.list.length - 1)];
      if (he && he.url) ha.url = String(he.url);
      if (he && he.token) ha.token = String(he.token);
    }
    ha.token = normalizeToken(ha.token);
    ha.url = normalizeHa(ha.url);
    ha.names = (f && f.names) || null;
    ha.ready = !!(ha.url && ha.token);
    return ha;
  }

  /* 自动布局重建之后，把用户手动加回的卡补回房间（不然每次刷新设备列表就被清掉） */
  function applyExtraTiles() {
    var ex = editState().extra || {};
    for (var id in ex) {
      if (!ex[id] || tileAnywhere(id)) continue;
      injectTile(id);
    }
  }

  /* 这颗实体该放哪个房间：优先它所在区域对应的房间，没有就进「其他」 */
  function roomForTile(t) {
    var want = (t && t.areaName) || '';
    var i, r;
    for (i = 0; i < (cfg.rooms || []).length; i++) {
      r = cfg.rooms[i];
      if (want && r.name === want) return r;
    }
    for (i = 0; i < (cfg.rooms || []).length; i++) {
      r = cfg.rooms[i];
      if (r.id === 'other' || r.name === '其他') return r;
    }
    r = { id: 'other', name: '其他', icon: 'home', tiles: [] };
    if (!cfg.rooms) cfg.rooms = [];
    cfg.rooms.push(r);
    return r;
  }

  /* 把全量候选里的某颗实体真正插进房间（它可能被布局规则默认筛掉了） */
  function injectTile(entity) {
    if (tileAnywhere(entity)) return true;      /* 房间里已经有这张卡（哪怕现在是隐藏的）就别再插一张 */
    var all = S.allTiles || [], t = null;
    for (var i = 0; i < all.length; i++) { if (all[i].entity === entity) { t = all[i]; break; } }
    if (!t) return false;
    var room = roomForTile(t);
    room.tiles.push({ type: t.type, entity: t.entity, name: t.name, dev: t.dev || '', dev_id: t.dev_id || '', unit: t.unit || '', dc: t.dc || '' });
    return true;
  }

  /** 实体在任何一个房间的 tiles 里有没有卡——**不看可见性**。
      tileByEntity() 只认 S.items（已按「显示/隐藏」过滤过），拿它判断「需不需要插卡」
      会把「先移除、再加回来」的实体插进第二个房间，于是同一张卡出现两次、
      移除时又因为 shared entity 一次消失两张。 */
  function tileAnywhere(entity) {
    var rooms = cfg.rooms || [];
    for (var i = 0; i < rooms.length; i++) {
      var ts = rooms[i].tiles || [];
      for (var j = 0; j < ts.length; j++) {
        if (ts[j] && ts[j].entity === entity) return ts[j];
      }
    }
    return null;
  }

  function applyAutoLayout(cb) {
    if (S.layoutBuilding) { if (cb) cb(false); return; }
    S.layoutBuilding = true;
    var b = S.backend;
    var empty = [];
    function req(type) {
      if (!b || !b.requestCmd) return Promise.resolve(empty);
      return b.requestCmd({ type: type }).then(function (r) { return r || empty; }, function () { return empty; });
    }
    Promise.all([
      req('config/area_registry/list'),
      req('config/device_registry/list'),
      req('config/entity_registry/list')
    ]).then(function (res) {
      var built = null;
      try {
        built = window.Layout.build(S.states, res[0], res[1], res[2], "sensor.homecontrol_panel_" + selfSlug() + "_battery");
      } catch (e) {
        built = null;
      }
      if (built && built.rooms && built.rooms.length) {
        cfg.rooms = built.rooms;
        S.allTiles = built.all || [];
        applyExtraTiles();
        /* 24 天气预报卡：虚拟候选（open-meteo 数据，非 HA 实体），进候选和房间列表 */
        var wxAll = { type: 'weather', entity: '__wx__', name: '天气预报', dev: '', dev_id: '', area: '', areaName: '其他', unit: '', dc: '' };
        S.allTiles.push(wxAll);
        if (cfg.rooms && cfg.rooms.length) cfg.rooms[0].tiles.push({ type: 'weather', entity: '__wx__', name: '天气预报', dev: '', dev_id: '', unit: '', dc: '' });
        /* 23 闹钟卡：本地闹钟（非 HA 实体），点卡弹时间滚轮 */
        S.allTiles.push({ type: 'button', entity: '__alarm__', name: '闹钟', dev: '', dev_id: '', area: '', areaName: '其他', unit: '', dc: '' });
        if (cfg.rooms && cfg.rooms.length) cfg.rooms[0].tiles.push({ type: 'button', entity: '__alarm__', name: '闹钟', dev: '', dev_id: '', unit: '', dc: '' });
        if (built.scenes && built.scenes.length) cfg.scenes = built.scenes;
        var keep = savedRoom();
        var exists = false;
        (cfg.rooms || []).forEach(function (r) { if (r.id === keep) exists = true; });
        S.room = exists ? keep : 'all';
        S.sig = '';
        S.layoutReady = true;
        renderScenes();
        renderTabs();
        markTabs();
      }
      S.layoutReady = true;
      S.layoutBuilding = false;
      renderGrid(true);
      refreshSheet();
      if (cb) cb(true);
    }, function () {
      S.layoutReady = true;
      S.layoutBuilding = false;
      renderGrid(true);
      if (cb) cb(false);
    });
  }

  /* ---------------- 设备列表刷新 ---------------- */
  /* 以前只有启动那一刻 applyAutoLayout() 一次：HA 里新加的设备、新改的房间，
     面板要整页重载才看得见。现在给一个手动按钮 + 定时刷新，只重建布局不动别的。 */
  function refreshEntities(silent) {
    if (S.entRefreshing) return false;
    S.entRefreshing = true;
    if (!silent) toast('正在刷新设备列表…');
    var b = S.backend;
    function rebuild() {
      applyAutoLayout(function () {
        S.entRefreshing = false;
        var n = 0;
        (cfg.rooms || []).forEach(function (r) { n += (r.tiles || []).length; });
        if (!silent) toast('设备列表已刷新 · ' + n + ' 张卡');
      });
    }
    if (S.real && b && b.reloadStates) b.reloadStates(function () { rebuild(); });
    else rebuild();
    return true;
  }

  /* 定时刷新：默认 15 分钟一次（设置里可选 关 / 5 / 15 / 30）。
     熄屏或后台、正在编辑、弹层打开时都跳过——那时候重排没有意义还打断人。 */
  function scheduleEntityRefresh() {
    clearInterval(S.entTimer);
    var m = num(prefs().entRefresh, 15);
    if (!m) return;
    S.entTimer = setInterval(function () {
      if (document.hidden) return;
      if (S.editing || S.sheetShow) return;
      refreshEntities(true);
    }, m * 60000);
  }

  /* ---------------- 壳 App 桥接 ---------------- */
  function heartbeat() {
    var b = window.AndroidBridge;
    if (b && b.heartbeat) b.heartbeat();
  }

  /* 开发热更新只看 watchDevReload（panel/js/app.js 尾部）：它自己会在 60 秒内
     没等到 .rev 就停止轮询。以前这里还有个每 1.5 秒跑一次的 watchReload，
     正式包里 .rev 永远不存在 → 一辈子每 1.5 秒让壳去 stat 一次 /sdcard，纯白跑。 */

  /* ---------------- 事件绑定 ---------------- */
  /* 用壳 App 的原生 HTTP 探一下地址/令牌：200=通、401/403=令牌错、error=连不上 */
  function probeHa(url, token) {
    var b = window.AndroidBridge;
    if (!b || !b.httpProbe) return { error: 'noBridge' };
    var raw = '';
    try { raw = b.httpProbe(String(url), String(token || '')); } catch (e) { return { error: 'bridge' }; }
    var r = {};
    try { r = JSON.parse(raw || '{}'); } catch (e) { return { error: 'parse' }; }
    return r;
  }

  function probeText(r) {
    if (!S.real) return '模拟模式（不连 HA）';
    if (!r) return '未测试';
    if (r.error) return '连不上（' + r.error + '）';
    if (r.status === 200) return '正常 · 令牌有效';
    if (r.status === 401 || r.status === 403) return '令牌被拒绝（HTTP ' + r.status + '）';
    if (r.status === 404) return '地址不对（HTTP 404，检查是否漏了端口）';
    return 'HTTP ' + r.status;
  }
  /* ---------------- 诊断面板（长按左上角时间） ---------------- */
  function maskToken(tk) {
    if (!tk) return '（未设置）';
    var s = String(tk);
    return s.length <= 6 ? '••••' : '••••' + s.slice(-4);
  }

  /* 设备自己连在哪个网：上墙后最容易出错的就是「平板连错了 Wi-Fi」 */
  function netText() {
    var b = window.AndroidBridge;
    if (!b || !b.netInfo) return '—';
    var r = null;
    try { r = JSON.parse(b.netInfo()); } catch (e) { return '—'; }
    if (!r) return '—';
    return (r.ip || '无 IP') + (r.ssid ? ' · ' + r.ssid : ' · 未连 Wi-Fi');
  }

  /** 长时间挂墙看有没有内存/DOM 泄漏：节点数只涨不跌就要查渲染路径 */
  /** DOM 节点基线：挂墙长跑时用来自检「有没有越画越多」 */
  function nodeCount() { return document.getElementsByTagName('*').length; }
  function checkMemGuard(manual) {
    if (!S.nodeBase) S.nodeBase = nodeCount();
    var ratio = num((cfg.memGuard && cfg.memGuard.ratio), 1.6);
    var extra = num((cfg.memGuard && cfg.memGuard.extra), 80);
    var n = nodeCount();
    var limit = Math.round(S.nodeBase * ratio) + extra;
    if (manual || n > limit) actLog('mem ' + n + '/' + S.nodeBase + ' limit ' + limit + (n > limit ? ' RELOAD' : ''));
    if (n > limit) {
      S.nodeBase = n;
      toast('页面节点异常增多，正在重载…');
      setTimeout(function () { location.reload(); }, 1200);
    }
  }
  function memText() {
    var nodes = 0;
    try { nodes = nodeCount(); } catch (e) { }
    S.memSamples = (S.memSamples || 0) + 1;
    S.memFirst = S.memFirst || nodes;
    return nodes + ' 节点（首次 ' + S.memFirst + '） · 渲染 ' + (S.renderCount || 0) + ' 次';
  }

  function appVer() {
    try {
      var b = window.AndroidBridge;
      if (!b || !b.info) return '（web 预览）';
      var d = JSON.parse(b.info() || '{}');
      return (d.ver || '?') + ' · ' + (d.model || '?');
    } catch (e) { return '?'; }
  }

  function diagRows() {
    var ua = navigator.userAgent || '';
    var m = ua.match(/Chrome\/[\d.]+/);
    var ha = readHaFile() || {};
    var mode = S.real ? '真实 HA' : '模拟数据';
    var conn = S.status ? (S.status.connected ? '已连接' : (S.status.text || '未连接')) : '—';
    var tiles = 0;
    (cfg.rooms || []).forEach(function (r) { tiles += (r.tiles || []).length; });
    var url = ha.url || (cfg.ha && cfg.ha.url) || '—';
    var rows = [
      ['模式', mode],
      ['版本', appVer()],
      ['HA 地址', haHttpBase(url) || '（未设置）'],
      ['令牌', maskToken(ha.token)],
      ['连接', conn],
      ['连通测试', probeText(S.lastProbe)],
      ['布局', S.real ? ((cfg.rooms || []).length + ' 个房间 / ' + tiles + ' 张卡') : ((cfg.rooms || []).length + ' 个房间 / ' + tiles + ' 张卡')],
      ['实体', String(Object.keys(S.states || {}).length) + ' 个'],
      ['内存', memText()],
      ['网络', netText()],
      ['视口', window.innerWidth + '×' + window.innerHeight + ' @' + (window.devicePixelRatio || 1) + 'x'],
      ['内核', (m ? m[0] : '未知') + ' / ' + (ua.indexOf('wv') > -1 ? 'WebView' : '浏览器')],
      ['最近错误', S.lastErr || '无']
    ];
    var html = '';
    rows.forEach(function (r) {
      html += '<div class="diag-row"><span>' + esc(r[0]) + '</span><b>' + esc(r[1]) + '</b></div>';
    });
    return html;
  }

  function diagSheetHtml() {
    return '<div class="cfg-head">设备与连接诊断</div>' +
      '<div class="diag">' + diagRows() + '</div>' +
      '<div class="cfg-actions">' +
      '<button class="btn primary" data-act="diag-reload">重新加载</button>' +
      '<button class="btn" data-act="diag-cache">清缓存并重载</button>' +
      '<button class="btn" data-act="diag-probe">测试连接</button>' +
      '<button class="btn" data-act="diag-cfg">连接设置</button>' +
      '<button class="btn" data-act="diag-panel">设置</button>' +
      '<button class="btn" data-act="diag-mock">回模拟数据</button>' +
      '<button class="btn" data-act="close">关闭</button>' +
      '</div>';
  }

  function refreshDiagProbe() {
    var ha = readHaFile() || {};
    var box = el.sheetInner.querySelector('.diag');
    if (!box) return;
    checkMemGuard(true);
    if (!S.real) { S.lastProbe = null; box.innerHTML = diagRows(); return; }
    var url = haHttpBase(ha.url || (cfg.ha && cfg.ha.url) || '');
    var token = normalizeToken(ha.token || (cfg.ha && cfg.ha.token) || '');
    var pr = probeHa(url, token);
    S.lastProbe = pr;
    box.innerHTML = diagRows();
  }

  /* ---------------- 屏幕亮度 ---------------- */
  /* 当前背光百分比：优先问原生桥（返回真实窗口亮度，熄屏兜底时是 2%），
     桥不在就退回「唤醒亮度」偏好 —— 离线单测里走的就是这条 */
  function currentBrightPct() {
    var b = window.AndroidBridge;
    if (b && b.brightnessPct) {
      try {
        var v = parseInt(b.brightnessPct(), 10);
        if (isFinite(v) && v > 0) return Math.max(1, Math.min(100, v));
      } catch (e) { }
    }
    return Math.max(1, Math.min(100, num(prefs().bright, 100)));
  }

  /* 立即改背光并记住：拖滑块 = 改「唤醒亮度」，熄屏/离家回来还是这个值。
     persist=false 只给临时压暗用（不污染偏好）。 */
  function setBrightPct(pct, persist) {
    var v = Math.max(1, Math.min(100, Math.round(num(pct, 100))));
    setBacklight(v / 100);
    if (persist !== false) {
      setPref('bright', v);
      repaintSegRow('bright');
    }
    return v;
  }

  /* ---------------- 自动亮度（夜间时段 + 离家） ---------------- */
  /* 时间值一律是「当天分钟数」（0–1439），超界回绕。0.7.91 存过「小时」——不折算：
     0–23 分（00:00–00:23，恰是 0 点附近）和旧小时值无法区分，折算反而出错；
     真读错了滚轮上立刻看得见（00:22 之类），拖一下就改回来。 */
  function briTimeMin(v) { return wmod(Math.round(num(v, 0)), 1440); }
  /* 夜间判定：时段按分钟比（精确到分），支持跨午夜（如 22:00–07:00），区间算法和 isNight() 一致。 */
  function autoBriNightOn() {
    var p = prefs();
    if (!p.autoBriNight) return false;
    var d = new Date();
    var hm = d.getHours() * 60 + d.getMinutes();
    var s = briTimeMin(p.nightBriStart), e = briTimeMin(p.nightBriEnd);
    return s <= e ? (hm >= s && hm < e) : (hm >= s || hm < e);
  }
  /* 离家判定：和「离家熄屏」同样的保守规则——没有 person.* 或状态全 unknown 不动手；
     所有人都离家（且至少一个明确 not_home）才算离家。 */
  function autoBriAwayOn() {
    var p = prefs();
    if (!p.autoBriAway) return false;
    var list = personList();
    if (!list.length) return false;
    var home = 0, away = 0;
    for (var i = 0; i < list.length; i++) {
      if (whoState(list[i]).home) home++;
      else if (String(list[i].state) === 'not_home') away++;
    }
    return home === 0 && away > 0;
  }
  /* 光线传感器模式：开着时亮度跟环境光走（压过夜间/离家的时段规则）；
     桥不在或读不到传感器（-1）自动退回时段规则。对数曲线：0 lux → 5%，≥200 lux → 唤醒亮度。 */
  function sensorBriPct() {
    var b = window.AndroidBridge;
    if (!b || !b.lightLux) return -1;
    try {
      var lux = parseInt(b.lightLux(), 10);
      if (!isFinite(lux) || lux < 0) return -1;
      var lo = 5, hi = Math.max(1, Math.min(100, num(prefs().bright, 100)));
      var t = Math.log(1 + Math.min(lux, 200)) / Math.log(201);
      return Math.max(lo, Math.min(hi, Math.round(lo + (hi - lo) * t)));
    } catch (e) { return -1; }
  }
  /** 当前规则签名：'' = 无规则（屏幕跟「唤醒亮度」基线走）；传感器模式优先；时段规则两条同时命中按离家算 */
  function autoBriWant() {
    var p = prefs();
    if (p.briSensor) {
      var sp = sensorBriPct();
      if (sp > 0) return 'sensor:' + sp;
    }
    if (autoBriAwayOn()) return 'away:' + Math.max(1, Math.min(100, num(p.awayBri, 10)));
    if (autoBriNightOn()) return 'night:' + Math.max(1, Math.min(100, num(p.nightBri, 20)));
    return '';
  }
  /* 唤醒宽限期：用户碰屏/亮屏后的 BRI_GRACE_MS 内，自动调暗规则不压亮度（见 autoBriPump）。
     Java 侧 onResume（电源键亮屏）会调 __hcWakeGrace。 */
  var BRI_GRACE_MS = 3 * 60 * 1000;
  function briGraceTouch() { S.briGraceUntil = new Date().getTime() + BRI_GRACE_MS; }
  window.__hcWakeGrace = briGraceTouch;
  /* 泵：每分钟一次 + 人员/设置变化时立即。规则「切换」了才动手（无规则↔夜间↔离家，
     或等级改了）：规则没切换时屏幕不归它管——用户中途手动拖亮度条不会被抢回去。
     force=true（规则设置本身被改）时立即重算；熄屏待机期间亮度归调暗管，泵不碰。 */
  function autoBriPump(force) {
    if (S.dimOn) return;
    /* 唤醒宽限：用户碰过屏后的 BRI_GRACE_MS 内不让自动调暗把亮度压回去——
       否则刚唤醒屏幕几秒内就被「夜间/离家」规则拍回百分之几，看着像没亮屏
       （2026-12-16 夜实测：夜间亮度 5% 一唤醒就被压回）。
       宽限期内清掉「已应用」记录，宽限期一过泵会按当前规则重新压上。 */
    if (new Date().getTime() < (S.briGraceUntil || 0)) {
      S.briAutoReal = null;
      return;
    }
    var sig = autoBriWant();
    if (!force && sig === S.briAutoReal) return;
    S.briAutoReal = sig;
    if (sig === '') setBacklight(num(prefs().bright, 100) / 100);   /* 规则结束：回唤醒亮度 */
    else setBacklight(parseInt(sig.split(':')[1], 10) / 100);
    actLog('auto-bri ' + (sig || 'off'));
  }

  /* ---------------- 数值/时间设置项：统一「点行弹小窗调」（渐进披露） ---------------- */
  /* PICK_META 是唯一来源：行名（=小窗标题）、滑瓣范围/步长、行值文案。
     time:true 的项小窗里是时/分滚轮，其余是滑瓣。列表行只读：名字 + 当前值 + ›。 */
  function pctText(v) { return v + '%'; }
  var PICK_META = {
    cols:          { label: '每行卡片', min: 3, max: 10, text: function (v) { return v + ' 张'; } },
    undo:          { label: '误触撤销', min: 1, max: 15, text: function (v) { return v + ' 秒'; } },
    awayOff:       { label: '熄屏延时', min: 1000, max: 30000, step: 1000, text: function (v) { return (v / 1000) + ' 秒'; } },
    lyricSize:     { label: '歌词大小', min: 16, max: 96, text: function (v) { return v + 'px'; } },
    fontScale:     { label: '界面字号', min: 80, max: 130, step: 4, text: function (v) { return v + '%'; } },
    alarmTime:     { label: '闹钟时间', time: true },
    bright:        { label: '唤醒亮度', min: 5, max: 100, text: pctText },
    dimBri:        { label: '空闲调暗亮度', min: 5, max: 100, text: pctText },
    nightBri:      { label: '夜间亮度', min: 5, max: 50, text: pctText },
    awayBri:       { label: '离家亮度', min: 5, max: 50, text: pctText },
    battLow:       { label: '开始充电', min: 15, max: 90, text: pctText },
    battHigh:      { label: '停止充电', min: 15, max: 95, text: pctText },
    nightBriStart: { label: '夜间开始', time: true },
    nightBriEnd:   { label: '夜间结束', time: true }
  };
  function pickMeta(key) { return PICK_META[key] || { label: key, min: 0, max: 100, text: pctText }; }
  function pickIsTime(key) { return !!PICK_META[key].time; }
  function pickText(key, v) { return pickMeta(key).text(v); }
  /* 时间项的行值文案：当天分钟数 → HH:MM */
  function timeText(total) { return pad(Math.floor(total / 60) % 24) + ':' + pad(total % 60); }

  /** 只读设置行：名字 + 当前值 + 小箭头；点行（data-act="pick"）弹小窗 */
  function pickRowHtml(key) {
    var m = pickMeta(key), txt;
    if (m.time) txt = timeText(briTimeMin(prefs()[key]));
    else txt = m.text(Math.max(m.min, Math.min(m.max, num(prefs()[key], m.min))));
    return '<div class="set-row" data-row="range-' + esc(key) + '" data-act="pick" data-key="' + esc(key) + '">' +
      '<div class="set-k">' + esc(m.label) + '</div>' +
      '<div class="set-v"><b id="' + esc(key) + 'Val">' + esc(txt) + '</b><span class="set-arrow">›</span></div></div>';
  }

  /* 滑瓣事件：input 拖着走、change 松手（两者都接，老 WebView 有时只给其中一个）。
     滑瓣只活在小窗里（pref-range）：拖一下立即写偏好，行内值和小窗值一起同步。 */
  function onBriInput(ev) {
    var t = ev.target;
    if (!t || !t.getAttribute) return;
    if (t.getAttribute('data-act') !== 'pref-range') return;
    var key = t.getAttribute('data-key');
    var lo = num(t.getAttribute('min'), 0), hi = num(t.getAttribute('max'), 100);
    var rv = Math.max(lo, Math.min(hi, Math.round(num(t.value, lo))));
    setPref(key, rv);
    t.style.setProperty('--pct', Math.round((rv - lo) / (hi - lo) * 100) + '%');
    setBriLabel(key, pickText(key, rv));
    /* 原来挂在分段行点击上的副作用，现在跟着滑瓣走：按偏好语义接上 */
    if (key === 'cols') gridClassOnly();
    if (key === 'awayOff') applyScreenPolicy();
    if (key.indexOf('batt') === 0) battGuard();
  }

  /* ---------------- 时间滚轮（苹果时钟闹钟那种：时/分两列，无限滚动） ---------------- */
  var WHEEL_ROWS = 5, WHEEL_ROW_H = 44;
  function wmod(n, m) { return ((n % m) + m) % m; }

  /** 一列滚轮：range 个值循环（23→0），value 是停在中间的整数。rows 是可见行数（小窗里 3 行就够）。
   *  行按初始整数位置摆好（pos=value），插进 DOM 就是对的，不用等 JS 再画一遍。 */
  function wheelColHtml(key, part, range, value, rows) {
    rows = rows || 3;
    var mid = (rows - 1) / 2, off = (rows * WHEEL_ROW_H - WHEEL_ROW_H) / 2, inner = '';
    for (var i = 0; i < rows; i++) {
      var y = (i - mid) * WHEEL_ROW_H + off;
      inner += '<div class="wheel-i' + (i === mid ? ' on' : '') + '" style="top:' + y + 'px">' + pad(wmod(value + (i - mid), range)) + '</div>';
    }
    return '<div class="wheel" data-act="wheel" data-key="' + esc(key) + '" data-part="' + part +
      '" data-range="' + range + '" data-rows="' + rows + '" data-pos="' + value +
      '" style="height:' + (rows * WHEEL_ROW_H) + 'px">' + inner + '</div>';
  }

  /* 把滚轮画到滚动位置 pos（浮点，单位是「行」）：只动可见的几行，值循环取模 */
  function paintWheel(el, pos) {
    var range = parseInt(el.getAttribute('data-range'), 10) || 1;
    var rows = parseInt(el.getAttribute('data-rows'), 10) || WHEEL_ROWS;
    var mid = (rows - 1) / 2, off = (rows * WHEEL_ROW_H - WHEEL_ROW_H) / 2;
    var base = Math.round(pos);
    var items = el.querySelectorAll('.wheel-i');
    for (var i = 0; i < items.length; i++) {
      var idx = base + (i - mid);
      items[i].style.top = ((idx - pos) * WHEEL_ROW_H + off) + 'px';
      items[i].textContent = pad(wmod(idx, range));
      items[i].className = (i === mid) ? 'wheel-i on' : 'wheel-i';
    }
    el.setAttribute('data-pos', pos);
  }

  /* 拖动状态：单指场景一个就够；touchmove 里 preventDefault，别让设置页跟着滚 */
  var wheelDrag = null;
  function onWheelTouch(ev) {
    if (ev.type === 'touchstart') {
      var t0 = ev.touches ? ev.touches[0] : null;
      var w = closest(ev.target, 'wheel', null);
      if (!w || !t0) return;
      if (w.__hcAnim) { cancelAnimationFrame(w.__hcAnim); w.__hcAnim = 0; }
      wheelDrag = { el: w, startY: t0.clientY, startPos: parseFloat(w.getAttribute('data-pos')) || 0, moved: false };
      return;
    }
    if (!wheelDrag) return;
    if (ev.type === 'touchmove') {
      var t = ev.touches ? ev.touches[0] : null;
      if (!t) return;
      var dy = wheelDrag.startY - t.clientY;
      if (Math.abs(dy) > 3) wheelDrag.moved = true;
      paintWheel(wheelDrag.el, wheelDrag.startPos + dy / WHEEL_ROW_H);
      ev.preventDefault();
      return;
    }
    /* touchend / touchcancel：吸附到最近一格，ease-out 滚完再写偏好 */
    var el = wheelDrag.el, from = parseFloat(el.getAttribute('data-pos')) || 0, moved = wheelDrag.moved;
    wheelDrag = null;
    if (!moved) return;
    var target = Math.round(from), t0 = Date.now();
    var step = function () {
      var k = Math.min(1, (Date.now() - t0) / 140);
      paintWheel(el, from + (target - from) * (1 - (1 - k) * (1 - k)));
      if (k < 1) { el.__hcAnim = requestAnimationFrame(step); return; }
      el.__hcAnim = 0;
      paintWheel(el, target);
      wheelCommit(el, target);
    };
    step();
  }

  /* 滚轮停稳：把这一列的值读出来，和另一列拼成总分钟写进偏好（setPref 会立即重评自动亮度规则） */
  function wheelCommit(el, target) {
    var key = el.getAttribute('data-key'), part = el.getAttribute('data-part');
    var val = wmod(target, parseInt(el.getAttribute('data-range'), 10) || 1);
    var total = briTimeMin(prefs()[key]);
    var h = Math.floor(total / 60) % 24, m = total % 60;
    if (part === 'h') h = val; else m = val;
    var nv = h * 60 + m;
    if (nv === total) return;
    setPref(key, nv);
    setBriLabel(key, pad(Math.floor(nv / 60) % 24) + ':' + pad(nv % 60));
  }

  /* 设置行的值 + 小窗里的值一起改（两个 id：行里 keyVal，小窗里 keyPickVal） */
  function setBriLabel(key, txt) {
    var lab = document.getElementById(key + 'Val');
    if (lab) lab.textContent = txt;
    var plab = document.getElementById(key + 'PickVal');
    if (plab) plab.textContent = txt;
  }

  /* ---------------- 数值小窗（picker 对话框） ---------------- */
  /* 设计原则：渐进披露——列表行只报当前值，控件（滚轮/滑瓣）只在用户要改时弹出来；
     小窗居中、不遮满屏；拖动即生效（改 = 应用），「完成」只负责关窗。 */
  var pickEls = null, pickKind = null, pickKey = null;

  function pickEnsure() {
    if (pickEls) return pickEls;
    var mask = document.createElement('div');
    mask.className = 'pick-mask';
    var box = document.createElement('div');
    box.className = 'pick-box';
    document.body.appendChild(mask);
    document.body.appendChild(box);
    /* 小窗不在 el.sheet/el.view 里，委托要另挂一份：滚轮触摸 + 滑瓣 input（同一套处理器） */
    ['touchstart', 'touchmove', 'touchend', 'touchcancel'].forEach(function (ev) { box.addEventListener(ev, onWheelTouch, false); });
    ['input', 'change'].forEach(function (ev) { box.addEventListener(ev, onBriInput, false); });
    mask.addEventListener('click', function () { closePick(); });
    box.addEventListener('click', function (ev) {
      var t = closest(ev.target, null, 'data-act');
      if (t && t.getAttribute('data-act') === 'pick-done') closePick();
    });
    pickEls = { mask: mask, box: box };
    return pickEls;
  }

  /** 小窗内容：time → 时/分滚轮（3 可见行，小窗不高）；其余 → 滑瓣（范围/步长/文案按 PICK_META） */
  function pickHtml(key) {
    var m = pickMeta(key);
    var title = esc(m.label);
    if (m.time) {
      var total = briTimeMin(prefs()[key]);
      var h = Math.floor(total / 60) % 24, mi = total % 60;
      return '<div class="pick-title">' + title + '</div>' +
        '<div class="pick-value" id="' + esc(key) + 'PickVal">' + timeText(total) + '</div>' +
        '<div class="wheel-row">' + wheelColHtml(key, 'h', 24, h, 3) +
        '<div class="wheel-col">:</div>' + wheelColHtml(key, 'm', 60, mi, 3) + '</div>' +
        '<button class="btn pick-done" data-act="pick-done">完成</button>';
    }
    var lo = m.min, hi = m.max, st = m.step || 1;
    var v = Math.max(lo, Math.min(hi, num(prefs()[key], lo)));
    return '<div class="pick-title">' + title + '</div>' +
      '<div class="pick-value" id="' + esc(key) + 'PickVal">' + esc(m.text(v)) + '</div>' +
      '<div class="pick-bri"><input class="slider" type="range" min="' + lo + '" max="' + hi + '" step="' + st + '" value="' + v +
      '" data-act="pref-range" data-key="' + esc(key) + '" style="--pct:' + Math.round((v - lo) / (hi - lo) * 100) + '%"></div>' +
      '<button class="btn pick-done" data-act="pick-done">完成</button>';
  }

  function openPick(key) {
    var e = pickEnsure();
    pickKey = key;
    pickKind = pickIsTime(key) ? 'time' : 'num';
    e.box.innerHTML = pickHtml(key);
    e.mask.className = 'pick-mask on';
    e.box.className = 'pick-box on';
    actLog('pick open ' + key);
  }

  function closePick() {
    if (!pickEls) return;
    pickEls.mask.className = 'pick-mask';
    pickEls.box.className = 'pick-box';
    pickKind = null; pickKey = null;
    actLog('pick close');
  }

  /* mqtt.js 的亮度命令走这里（桥 + 偏好一套逻辑，别两边各写一份）。
     HA 拖亮度 = 想让屏幕照着这个值亮，所以顺手退出熄屏/待机：
     否则待机里的压暗（dimCfg().brightness，默认 0.35）下一拍就把亮度改回去，
     HA 那边看起来「拖了没反应」。 */
  window.__hcBrightness = function () { return currentBrightPct(); };
  window.__hcSetBrightness = function (pct) {
    /* 先退熄屏（里面可能把自动亮度压回去），再设 HA 要的值：手动意图最后落地 */
    if (S.dimOn) exitDim();
    var v = setBrightPct(pct, true);
    return v;
  };

  var SEG_LABEL = {};
  var SEG_OPTS = {};

  function segRow(label, key, opts) {    SEG_LABEL[key] = label;
    SEG_OPTS[key] = opts;
    var cur = prefs()[key], h = '';
    opts.forEach(function (o) {
      var on = String(o.v) === String(cur);
      h += '<button class="seg' + (on ? ' on' : '') + '" data-act="pref" data-key="' + esc(key) +
        '" data-val="' + esc(String(o.v)) + '">' + esc(o.t) + '</button>';
    });
    return '<div class="set-row" data-row="' + esc(key) + '"><div class="set-k">' + esc(label) + '</div><div class="set-v">' + h + '</div></div>';
  }

  /** 只重画某一行的选项（重建整张弹层在老机器上会卡一下） */
  function repaintSegRow(key) {
    var host = settingsHost();
    if (!host) return;
    if (!(key in SEG_OPTS)) { repaintRangeRow(key); return; }   /* 滑瓣行：同步数值与填充，别重画成分段按钮 */
    var node = host.querySelector ? host.querySelector('[data-row="' + key + '"]') : null;
    if (!node) return;
    node.innerHTML = segRowInline(key);
  }

  /* 滑瓣/滚轮行同步：恢复默认设置等外部改动后，把控件位置和数值对齐 */
  function repaintRangeRow(key) {
    var host = settingsHost();
    if (!host || !host.querySelector) return;
    var m = pickMeta(key);
    var sl = host.querySelector('[data-act="pref-range"][data-key="' + key + '"]');
    if (sl) {
      var lo = num(sl.getAttribute('min'), m.min), hi = num(sl.getAttribute('max'), m.max);
      var cur = Math.max(lo, Math.min(hi, num(prefs()[key], lo)));
      sl.value = String(cur);
      sl.style.setProperty('--pct', Math.round((cur - lo) / (hi - lo) * 100) + '%');
      setBriLabel(key, pickText(key, cur));
      return;
    }
    /* 时间滚轮行：把两列滚回偏好值，HH:MM 标签跟着改 */
    if (m.time) {
      var total = briTimeMin(prefs()[key]);
      var whs = host.querySelectorAll ? host.querySelectorAll('.wheel[data-key="' + key + '"]') : [];
      for (var i = 0; i < whs.length; i++) {
        var v = whs[i].getAttribute('data-part') === 'h' ? Math.floor(total / 60) % 24 : total % 60;
        whs[i].setAttribute('data-pos', v);
        paintWheel(whs[i], v);
      }
      setBriLabel(key, timeText(total));
    }
  }

  function segRowInline(key) {
    var cur = prefs()[key], opts = SEG_OPTS[key] || [], h = '';
    opts.forEach(function (o) {
      var on = String(o.v) === String(cur);
      h += '<button class="seg' + (on ? ' on' : '') + '" data-act="pref" data-key="' + esc(key) +
        '" data-val="' + esc(String(o.v)) + '">' + esc(o.t) + '</button>';
    });
    return '<div class="set-k">' + esc(SEG_LABEL[key] || key) + '</div><div class="set-v">' + h + '</div>';
  }

  /** 点设置项后只更新这一行的按钮状态，不重建整张弹层（老机器上重建会明显卡一下） */
  function syncSegRows(key) {
    var host = settingsHost();
    var cur = prefs()[key], btns = (host && host.querySelectorAll) ? host.querySelectorAll('.seg') : [];
    for (var i = 0; i < btns.length; i++) {
      var b = btns[i];
      if (b.getAttribute('data-key') !== key) continue;
      var on = String(b.getAttribute('data-val')) === String(cur);
      var wasOn = b.className.indexOf('on') >= 0;
      b.className = on ? 'seg on' : 'seg';
      /* 选中态翻转：弹一下（CSS .seg.on 自带 seg-pop） */
      if (on && !wasOn) { b.classList.remove('seg-pop'); void b.offsetWidth; b.classList.add('seg-pop'); (function (n) { setTimeout(function () { n.classList.remove('seg-pop'); }, 250); })(b); }
    }
  }

  /* 设置页二级菜单：一级是这 8 个标签，点进去才是一组设置。
     以前 8 节全挤在一页里，找「电池保养」要在平板上滚两屏。 */
  var SETTINGS_TABS = [
    { id: 'ui', t: '外观', ico: 'sun' },
    { id: 'screen', t: '屏幕', ico: 'moon' },
    { id: 'music', t: '音乐', ico: 'music' },
    { id: 'batt', t: '电池', ico: 'battery' },
    { id: 'notify', t: '通知', ico: 'bell' },
    { id: 'plugins', t: '插件', ico: 'plug' },
    { id: 'conn', t: '连接', ico: 'wifi' },
    { id: 'upd', t: '升级', ico: 'refresh' },
    { id: 'store', t: '配置', ico: 'dots' },
    { id: 'about', t: '关于', ico: 'gear' }
  ];

  function settingsTabMeta(id) {
    for (var i = 0; i < SETTINGS_TABS.length; i++) if (SETTINGS_TABS[i].id === id) return SETTINGS_TABS[i];
    return SETTINGS_TABS[0];
  }

  function settingsTab() {
    var t = S.settingsTab;
    for (var i = 0; i < SETTINGS_TABS.length; i++) if (SETTINGS_TABS[i].id === t) return t;
    return 'ui';
  }

  /* 左侧分类栏：图标 + 名字，当前项用强调色底（iPadOS 设置那种左栏） */
  function settingsTabsHtml() {
    var cur = settingsTab(), h = '<div class="set-side">';
    SETTINGS_TABS.forEach(function (x) {
      h += '<button class="set-nav-i' + (x.id === cur ? ' on' : '') + '" data-act="settings-tab" data-val="' + x.id + '">' +
        svg(x.ico || 'list') + '<span>' + esc(x.t) + '</span></button>';
    });
    return h + '</div>';
  }

  function roomRowsHtml() {
    var hid = hiddenRooms(), h = '';
    cfg.rooms.forEach(function (r) {
      var off = hid.indexOf(r.id) > -1;
      h += '<div class="p-row"><div class="p-name">' + svg(r.icon || 'sofa') + esc(r.name) + '</div>' +
        '<button class="p-sw' + (off ? '' : ' on') + '" data-act="room-toggle:' + esc(r.id) + '">' +
        (off ? '已隐藏' : '显示中') + '</button></div>';
    });
    return h;
  }

  /** 「配置」页：把本地配置存成文件 / 备份进 HA 账户（具体收口在 store.js）
      账户里的备份按设备分开（键名带设备标识），只手动备份、手动恢复，开机不自动拉。 */
  function storeSectionHtml() {
    var S2 = window.HCStore;
    if (!S2) return '<div class="set-sec">配置中枢没加载（store.js 缺失）</div>';
    var st = S2.status();
    var dev = S2.deviceTag ? S2.deviceTag() : '';
    var h = '<div class="set-sec">配置</div>' +
      '<div class="p-row"><div class="p-name">保存成文件</div><button class="btn" data-act="store-file">存到平板</button></div>' +
      '<div class="p-row"><div class="p-name">从文件恢复</div><button class="btn" data-act="store-load">读取</button></div>' +
      '<div class="set-sec">HA 账户（按设备分开备份）</div>' +
      '<div class="cfg-desc">本设备备份键：<span class="mono">' + esc(st.ns) + '</span>' + (dev ? '' : '') + '</div>' +
      '<div class="cfg-desc">' + (st.remoteRich
        ? '本设备已备份 ' + st.remoteRich + ' 项（' + st.remoteAt + '）'
        : '本设备还没备份过（别的设备的备份不会动）') + '</div>' +
      '<div class="p-row"><div class="p-name">备份到 HA 账户</div><button class="btn" data-act="store-push">备份</button></div>' +
      '<div class="p-row"><div class="p-name">从本设备备份恢复</div><button class="btn" data-act="store-pull">恢复</button></div>' +
      '<div class="set-row"><div class="set-k">备份方式</div><div class="set-v"><b>只手动备份 / 恢复，不会自动上传或自动恢复</b></div></div>' +
      (st.msg ? '<div class="cfg-desc">上次：' + esc(st.msg) + '</div>' : '');
    return h;
  }

  /* 息屏显示：列出待机页上能显示的内容 + 歌词字号设置项 + 基于当前视口的预览。
   * 内容行只读（像 iPadOS「关于」那样），歌词字号走 segRow；预览按 window.innerWidth/Height 缩样。 */
  function dimContentHtml() {
    var p = prefs();
    var sz = num(p.lyricSize, 36);
    var h = '<div class="set-sec">息屏显示</div>' +
      infoRow('时钟', '整屏正中 · ' + (p.night ? '夜间抬到上方' : '居中')) +
      infoRow('日期', '月日 · 星期') +
      infoRow('天气', p.wxOn ? '显示' : '隐藏') +
      infoRow('电量', '百分比 + 充电闪电') +
      infoRow('正在播放', p.autoDim ? '放歌时补一条（封面/曲名/艺术家/进度）' : '不显示') +
      infoRow('歌词', '当前行 + 下一行 · 字号 ' + sz + 'px') +
      pickRowHtml('lyricSize') +
      dimPreviewHtml();
    return h;
  }

  /* 预览：按当前视口（innerWidth×innerHeight）缩样，画一个迷你待机页布局。
   * 时钟字号按视口比例缩（220px 基准 → 视口高度比例），歌词字号用设置值缩样。 */
  function dimPreviewHtml() {
    var w = window.innerWidth || 1024;
    var h = window.innerHeight || 768;
    var p = prefs();
    var sz = num(p.lyricSize, 36);
    /* 时钟基准 220px 在 768 高视口上；按视口高度比例缩到预览里 */
    var clockScale = Math.round(220 * (h / 768) / 4);
    var lyricScale = Math.round(sz * (h / 768) / 4);
    var d = new Date();
    var time = pad(d.getHours()) + ':' + pad(d.getMinutes());
    var date = (d.getMonth() + 1) + '月' + d.getDate() + '日 · ' + WD[d.getDay()];
    var html = '<div class="set-sec">预览 · ' + w + '×' + h + '</div>' +
      '<div class="dim-preview" style="width:' + Math.round(w / 6) + 'px;height:' + Math.round(h / 6) + 'px;background:#000">' +
      '<div class="dim-preview-clock" style="font-size:' + clockScale + 'px;font-weight:700;color:#fff">' + esc(time) + '</div>' +
      '<div class="dim-preview-date" style="font-size:' + Math.round(clockScale / 4) + 'px;color:rgba(255,255,255,.42)">' + esc(date) + '</div>' +
      '<div class="dim-preview-lyric" style="font-size:' + lyricScale + 'px;color:rgba(255,255,255,.92)">' + esc('当前行示例') + '</div>' +
      '</div>';
    return html;
  }

  /** 二级菜单：每个标签页自己的内容（segRow / 外部模块一节都照旧） */
  function settingsSectionHtml(tab) {
    var p = prefs();
    if (tab === 'plugins') return pluginsSectionHtml();
    if (tab === 'store') return storeSectionHtml();
    if (tab === 'ui') {
      return '<div class="set-sec">显示</div>' +
        pickRowHtml('cols') +
        segRow('卡片大小', 'size', [{ v: 'sm', t: '紧凑' }, { v: 'md', t: '标准' }, { v: 'lg', t: '大' }]) +
        segRow('传感器卡片', 'sensors', [{ v: true, t: '显示' }, { v: false, t: '隐藏' }]) +
        segRow('离线设备', 'offline', [{ v: true, t: '隐藏' }, { v: false, t: '保留' }]) +
        segRow('皮肤', 'theme', [{ v: 'dark', t: '深色' }, { v: 'light', t: '明亮' }]) +
        pickRowHtml('fontScale') +
        segRow('卡片名字字号', 'labelFs', [{ v: 0, t: '跟随' }, { v: 10, t: '小' }, { v: 12, t: '中' }, { v: 14, t: '大' }]) +
        segRow('环百分比字号', 'pctFs', [{ v: 15, t: '大' }, { v: 13, t: '中' }, { v: 11, t: '小' }]) +
        segRow('圆角', 'radius', [{ v: 'sm', t: '小' }, { v: 'md', t: '中' }, { v: 'lg', t: '大' }]) +
        segRow('无障碍大按钮', 'a11y', [{ v: true, t: '开' }, { v: false, t: '关' }]) +
        '<div class="set-sec">闹钟</div>' +
        segRow('闹钟', 'alarmOn', [{ v: true, t: '开' }, { v: false, t: '关' }]) +
        pickRowHtml('alarmTime') +
        '<div class="set-sec">交互</div>' +
        segRow('点一下卡片', 'tap', [{ v: 'toggle', t: '直接开关' }, { v: 'sheet', t: '打开面板' }]) +
        pickRowHtml('undo') +
        '<div class="set-sec">房间</div>' + roomRowsHtml() +
        '<div class="cfg-actions"><button class="btn" data-act="room-reset">恢复默认房间</button>' +
        '<button class="btn" data-act="names-reset">恢复默认名称</button></div>';
    }
    if (tab === 'screen') {
      return '<div class="set-sec">屏幕</div>' +
        segRow('空闲自动调暗', 'autoDim', [{ v: true, t: '开' }, { v: false, t: '关' }]) +
        pickRowHtml('dimBri') +
        segRow('离家熄屏 · 回家亮屏', 'awayScreen', [{ v: true, t: '开' }, { v: false, t: '关' }]) +
        pickRowHtml('awayOff') +
        screenAuthRow() +
        pickRowHtml('bright') +
        '<div class="set-sec">自动亮度</div>' +
        segRow('夜间自动调暗', 'autoBriNight', [{ v: true, t: '开' }, { v: false, t: '关' }]) +
        pickRowHtml('nightBriStart') +
        pickRowHtml('nightBriEnd') +
        pickRowHtml('nightBri') +
        segRow('离家自动调暗', 'autoBriAway', [{ v: true, t: '开' }, { v: false, t: '关' }]) +
        pickRowHtml('awayBri') +
        segRow('光线传感器自动亮度', 'briSensor', [{ v: true, t: '开' }, { v: false, t: '关' }]) +
        segRow('夜间调暗', 'night', [{ v: true, t: '开' }, { v: false, t: '关' }]) +
        segRow('防烧屏位移', 'burn', [{ v: true, t: '开' }, { v: false, t: '关' }]) +
        segRow('待机天气', 'wxOn', [{ v: true, t: '开' }, { v: false, t: '关' }]) +
        segRow('关闭系统动画', 'animOff', [{ v: true, t: '开' }, { v: false, t: '关' }]) +
        dimContentHtml();
    }
    if (tab === 'music') {
      return '<div class="set-sec">负一屏音乐</div>' +
        '<div class="set-row"><div class="set-k">音乐</div><div class="set-v">' +
        '<button class="btn" data-act="music-cfg">' + esc(musicKindLabel(musicNow().kind)) + ' · 设置</button>' +
        '<button class="btn" data-act="music-open">打开</button></div></div>' +
        '<div class="set-sec">Home Assistant</div>' +
        '<div class="set-row"><div class="set-k">HA 播放歌单</div><div class="set-v">' +
        '<button class="btn" data-act="ha-pl">' + esc(haPlLabel()) + '</button></div></div>';
    }
    if (tab === 'batt') {
      return '<div class="set-sec">电池保养</div>' +
        segRow('自动保养', 'battGuard', [{ v: true, t: '开' }, { v: false, t: '关' }]) +
        segRow('软件停充', 'battSoft', [{ v: true, t: '开' }, { v: false, t: '关' }]) +
        '<div class="set-row"><div class="set-k">充电开关</div><div class="set-v">' +
        '<button class="btn" data-act="batt-switch">' + esc(battSwitchLabel()) + '</button></div></div>' +
        pickRowHtml('battLow') +
        pickRowHtml('battHigh') +
        '<div class="set-row"><div class="set-k">硬保护</div><div class="set-v"><b>≥' + BATT_RAIL_HIGH + '% 断电 · ≤' + BATT_RAIL_LOW + '% 通电</b></div></div>' +
        '<div class="set-row"><div class="set-k">最近动作</div><div class="set-v">' + esc(battLastLabel()) + '</div></div>';
    }
    if (tab === 'notify') return window.HCNotify ? window.HCNotify.sectionHtml() : '<div class="set-sec">通知</div><div class="sheet-desc">这个版本没有通知模块。</div>';
    if (tab === 'conn') {
      var h = '<div class="set-sec">Home Assistant</div>' +
        '<div class="cfg-actions"><button class="btn primary" data-act="open-cfg">HA 地址与令牌</button>' +
        '<button class="btn" data-act="diag-open">连接诊断</button></div>';
      h += '<div class="set-sec">设备列表</div>' +
        '<div class="cfg-actions"><button class="btn primary" data-act="ent-refresh">刷新设备列表</button></div>' +
        segRow('定时刷新', 'entRefresh', [{ v: 0, t: '关' }, { v: 5, t: '5 分钟' }, { v: 15, t: '15 分钟' }, { v: 30, t: '30 分钟' }]);
      /* MQTT 节点（panel/js/mqtt.js）：由它自己渲染一节 */
      if (window.HCMqtt) h += window.HCMqtt.sectionHtml();
      return h;
    }
    if (tab === 'upd') {
      /* 升级（panel/js/update.js）：整块由它自己渲染 */
      if (window.HCUpdate) return window.HCUpdate.sectionHtml();
      return '<div class="set-sec">升级</div><div class="sheet-desc">这个版本没有升级模块。</div>';
    }
    if (tab === 'about') {
      return '<div class="set-sec">系统性能</div>' +
        segRow('CPU 调度', 'cpuPerf', [{ v: true, t: '性能' }, { v: false, t: '默认' }]) +
        '<div class="set-sec">电池优化</div>' +
        segRow('忽略电池优化', 'battWhitelist', [{ v: true, t: '开' }, { v: false, t: '关' }]) +
        '<div class="set-sec">这台平板</div>' + aboutRowsHtml() + memInfoRow() +
        '<div class="set-sec">插件脚本</div>' +
        segRow('加载插件脚本', 'pluginOn', [{ v: true, t: '开' }, { v: false, t: '关' }]) +
        '<div class="cfg-desc">开启后启动时从 HA 用户数据键 <b>homecontrol.plugin</b> 拉一段 JS 执行' +
        '（可用 HCStore.wsCall 发 WS 请求、改 DOM）。脚本写错只影响它自己，不会弄坏面板。</div>' +
        '<div class="set-sec">维护</div>' +
        '<div class="cfg-actions"><button class="btn" data-act="pref-reset">恢复默认设置</button>' +
        '<button class="btn" data-act="panel-reload">重新加载面板</button></div>' +
        diagLogHtml();
    }
    return '';
  }

  /** 诊断日志：文件位置 + 大小 + 上传/另存/清空（实际干活在 panel/js/diaglog.js） */
  function diagLogHtml() {
    var d = window.HCDiag;
    var h = '<div class="set-sec">诊断日志</div>';
    if (!d) return h + '<div class="cfg-desc">这个版本没有诊断日志模块。</div>';
    var st = d.status();
    h += infoRow('日志文件', st.file);
    h += infoRow('大小', (Math.round(st.size / 102.4) / 10) + ' KB' +
      (st.pending ? ' · 上次异常退出，还没上传' : ''));
    h += '<div class="cfg-actions">' +
      '<button class="btn primary" data-act="log-upload">上传到 HA</button>' +
      '<button class="btn" data-act="log-export">存成文件</button>' +
      '<button class="btn" data-act="log-clear">清空</button></div>';
    if (st.msg) h += '<div class="cfg-desc">上次：' + esc(st.msg) + '</div>';
    return h;
  }

  /** 诊断日志的三个动作 */
  function diagAction(act) {
    var d = window.HCDiag;
    if (!d) { toast('这个版本没有诊断日志'); return; }
    if (act === 'log-upload') {
      toast('正在上传日志…');
      d.upload(function (ok, msg) { toast(msg); setTimeout(openSettingsView, 120); });
      return;
    }
    if (act === 'log-export') {
      d.exportFile(function (ok, msg) { toast(msg); setTimeout(openSettingsView, 120); });
      return;
    }
    if (act === 'log-clear') {
      d.clear(function (ok, msg) { toast(msg); setTimeout(openSettingsView, 120); });
      return;
    }
  }

  /* 关于页：只读信息行（像 iPadOS「通用 → 关于本机」那样） */
  function infoRow(k, v) {
    return '<div class="set-row"><div class="set-k">' + esc(k) + '</div><div class="set-v set-v-text">' + esc(v) + '</div></div>';
  }

  function aboutRowsHtml() {
    var ha = (cfg && cfg.ha) || {}, tiles = 0;
    (cfg.rooms || []).forEach(function (r) { tiles += (r.tiles || []).length; });
    var ua = navigator.userAgent || '', m = ua.match(/Chrome\/([0-9.]+)/);
    /* 电量：苹果风「百分比 + 是否充电」，拿不到就写「未知」 */
    var si = selfInfo(), batt;
    if (si.battery < 0) batt = '未知';
    else batt = si.battery + '%' + (si.charging ? ' · 充电中' : '');
    return infoRow('版本', appVer()) +
      infoRow('连接', S.real ? '真实 HA · ' + (haHttpBase(ha.url || '') || '未设置') : '模拟数据') +
      infoRow('电量', batt) +
      infoRow('布局', (cfg.rooms || []).length + ' 个房间 · ' + tiles + ' 张卡') +
      infoRow('实体', Object.keys(S.states || {}).length + ' 个') +
      infoRow('视口', window.innerWidth + '×' + window.innerHeight + ' @' + (window.devicePixelRatio || 1) + 'x') +
      infoRow('内核', (m ? m[1] : '未知') + ' · WebView');
  }

  /* 系统内存/交换信息（P4）：读 AndroidBridge.memInfo() */
  function memInfoRow() {
    try {
      if (typeof AndroidBridge !== 'undefined' && AndroidBridge.memInfo) {
        var info = JSON.parse(AndroidBridge.memInfo());
        var totalMB = Math.round((info.memTotal || 0) / 1024);
        var availMB = Math.round((info.memAvailable || 0) / 1024);
        var swapMB = Math.round((info.swapTotalKB || 0) / 1024);
        return infoRow('内存', totalMB + ' MB 总 / ' + availMB + ' MB 可用') +
          infoRow('交换分区', info.swapOn ? (swapMB + ' MB') : '未启用');
      }
    } catch (e) { }
    return '';
  }

  function panelSheetHtml() {
    var tab = settingsTab(), meta = settingsTabMeta(tab);
    var html = '<div class="set-head"><button class="set-back" data-act="close">' + svg('back') + '<span>返回</span></button></div>';
    html += '<div class="set-shell">' + settingsTabsHtml() +
      '<div class="set-main"><div class="set-title">' + esc(meta.t) + '</div>' +
      settingsSectionHtml(tab) + '</div></div>';
    /* 插件预览的真卡面要等插入 DOM 后才能量尺寸补画（所有 panelSheetHtml 调用点都覆盖） */
    setTimeout(mktPreviewPaint, 0);
    return html;
  }

  /** 弹层打开时，把后面那张大网格暂时冻住：遮罩挡住了它，重绘它纯属浪费 */
  function freezeGrid(on) {
    if (!el.grid) return;
    el.grid.style.visibility = on ? 'hidden' : '';
    if (el.editBar) el.editBar.style.visibility = on ? 'hidden' : '';
    if (el.topbar) el.topbar.style.visibility = on ? 'hidden' : '';
    if (el.toolbar) el.toolbar.style.visibility = on ? 'hidden' : '';
    /* 弹层打开时整块背景换成不透明纯黑：HwUI 走「颜色填充」快路径，
       不再为了 .58 的遮罩去合成后面那张大网格 */
    if (el.app) el.app.style.background = on ? 'var(--bg-deep)' : '';
    document.body.className = on ? 'sheet-open' : '';
  }

  /* ---------- 整页设置视图（替代 fixed 弹层，见 README「设置页滚动」） ---------- */
  /* 设置页的宿主：整页视图优先，没有 #view（老结构/兜底）时退回 fixed 弹层 */
  /** 只改被点击那一行按钮的选中态（不重建 DOM，老机器上也不会丢焦点） */
  function markSeg(key, btn) {
    var row = btn && btn.parentNode;
    if (!row || !row.children) return;
    for (var i = 0; i < row.children.length; i++) {
      var b = row.children[i];
      if (!b || b.className === undefined) continue;
      var on = b === btn;
      var cls = 'seg' + (on ? ' on' : '');
      var wasOn = b.className.indexOf('on') >= 0;
      if (b.className !== cls) b.className = cls;
      if (on && !wasOn) { b.classList.remove('seg-pop'); void b.offsetWidth; b.classList.add('seg-pop'); (function (n) { setTimeout(function () { n.classList.remove('seg-pop'); }, 250); })(b); }
    }
  }

  function settingsHost() {
    return (S.sheetShow === 'panel' && el.view) ? el.view : el.sheetInner;
  }

  /* panel/js/update.js 的状态变了就调这里：只换设置页里「升级」那一块。
     整页重建会把用户的滚动位置和按钮焦点一起掀掉，检查更新时尤其明显 */
  window.__hcUpdRepaint = function () {
    if (!window.HCUpdate) return;
    var host = settingsHost();
    if (!host) return;
    var box = host.querySelector('#updSec') || $('updSec');
    if (!box || !box.parentNode) return;
    var tmp = document.createElement('div');
    tmp.innerHTML = window.HCUpdate.sectionHtml();
    var fresh = tmp.firstChild;
    if (fresh && fresh.nodeType === 1) box.parentNode.replaceChild(fresh, box);
  };

  function openSettingsView() {
    if (!el.view) { openPanelSheet(); return; }
    S.sheetShow = 'panel';
    S.sheetItem = null;
    S.sheetEntity = null;
    S.sheetOpenedAt = Date.now();
    freezeGrid(true);
    el.view.innerHTML = panelSheetHtml();
    el.view.className = 'view show panes';
    el.view.scrollTop = 0;
    lastPageWrite('settings', settingsTab());
    actLog('settings view open');
  }

  function closeSettingsView() {
    if (!el.view) { closeSheet(); return; }
    S.sheetShow = null;
    lastPageWrite('main');
    el.view.className = 'view';
    setTimeout(function () {
      if (el.view && el.view.className.indexOf('show') < 0) el.view.innerHTML = '';
    }, 60);
    freezeGrid(false);
    actLog('settings view close');
  }

  function openPanelSheet() {
    S.sheetItem = null;
    S.sheetEntity = null;
    freezeGrid(true);
    el.sheetInner.innerHTML = panelSheetHtml();
    if (el.sheetInner) el.sheetInner.scrollTop = 0;
    S.sheetOpenedAt = Date.now();
    lastPageWrite('settings', settingsTab());
    el.mask.className = 'mask show';
    el.sheet.className = 'sheet show';
  }

  function toggleRoom(id) {
    var hid = hiddenRooms();
    var i = hid.indexOf(id);
    if (i > -1) hid.splice(i, 1); else hid.push(id);
    saveHidden(hid);
    actLog('room ' + id + ' ' + (i > -1 ? 'show' : 'hide'));
    /* 只改这一行的按钮，不重建整张弹层 */
    var host = settingsHost();
    var btn = (host && host.querySelector) ? host.querySelector('.p-sw[data-act="room-toggle:' + id + '"]') : null;
    if (btn) {
      var off = hid.indexOf(id) > -1;
      btn.className = 'p-sw' + (off ? '' : ' on');
      btn.innerHTML = off ? '已隐藏' : '显示中';
    } else {
      if (host) host.innerHTML = panelSheetHtml();
      S.sheetOpenedAt = Date.now();
    }
    renderTabs();
    if (S.room !== 'all' && hid.indexOf(S.room) > -1) { S.room = 'all'; markTabs(); }
    renderGrid(true);
  }

  function openSceneSheet() {
    S.sheetItem = null;
    S.sheetEntity = null;
    el.sheetInner.innerHTML = sceneSheetHtml();
    S.sheetOpenedAt = Date.now();
    el.mask.className = 'mask show';
    el.sheet.className = 'sheet show';
  }

  function openDiagSheet() {
    freezeGrid(true);
    if (el.app) el.app.style.background = 'var(--bg-deep)';
    S.sheetItem = null;
    S.sheetEntity = null;
    el.sheetInner.innerHTML = diagSheetHtml();
    el.mask.className = 'mask show';
    el.sheet.className = 'sheet show';
    /* 探活会阻塞几秒，先出页面再测，避免弹层迟迟不出现 */
    setTimeout(refreshDiagProbe, 80);
  }

  function reloadSoon(why) {
    toast(why || '正在重新加载…');
    setTimeout(function () { location.reload(); }, 600);
  }
  /* 编辑工具条：按钮在 #editBar 里，不一定和 el.grid 同父，单独用事件委托
     挂在 document 上，避免绑在还不在文档里的元素上导致点了没反应 */
  function onEditBarClick(ev) {
    var node = ev.target;
    while (node && node !== document) {
      if (node.getAttribute && node.getAttribute('data-act')) break;
      node = node.parentNode;
    }
    if (!node || node === document) return;
    var a = node.getAttribute('data-act');
    if (a !== 'edit-add' && a !== 'edit-done') return;
    ev.stopPropagation();
    if (a === 'edit-add') { openAddSheet(); return; }
    if (a === 'edit-done') { exitEdit(); return; }
  }

/* 设置页（整页视图）与所有弹层共用同一套 data-act 路由 */
  function onSheetClick(ev) {
      var actEl = closest(ev.target, null, 'data-act');
      if (!actEl) return;
      var act = actEl.getAttribute('data-act');
      if (act.indexOf('add-open:') === 0) { S.addDev = act.slice(9); paintSheet(addSheetHtml()); return; }
      /* 二级菜单：换标签页只重建设置页（内容少，重建比逐行改省事），滚动回到顶 */
      if (act === 'settings-tab') {
        S.settingsTab = actEl.getAttribute('data-val');
        lastPageWrite('settings', S.settingsTab);
        /* 市场隐藏期间不拉索引：mktFetch 回来会整页重渲，进页面时图标/预览闪一下 */
        var th = settingsHost();
        if (th) th.innerHTML = panelSheetHtml();
        if (el.view && S.sheetShow === 'panel') el.view.scrollTop = 0;
        if (el.sheetInner) el.sheetInner.scrollTop = 0;
        actLog('settings tab ' + S.settingsTab);
        return;
      }
      if (act === 'mkt') { mktInstall(actEl.getAttribute('data-val')); return; }
      if (act === 'mkt-del') { mktDelete(actEl.getAttribute('data-val')); return; }

      /* pcfg 弹层没有 sheetItem，不能掉进下面的 !item 兜底 return：返回单独走 */
      if (act === 'span-close' && S.sheetShow === 'pcfg') { closeSheet(); return; }
      if (act.indexOf('pcfg-set:') === 0) {
        var cp = act.slice(9).split(':');
        HC.setCfg(cp[0], cp[1], cp[2], cp[3]);
        if (S.sheetShow === 'pcfg' && S.pcfgPid) el.sheetInner.innerHTML = pcfgSheetHtml(S.pcfgPid, S.pcfgCard);
        /* 卡面插件设置要立刻见效：重绘网格让 paint 拿到新 cfg */
        renderGrid(true);
        return;
      }
      if (act.indexOf('mkt-type:') === 0) {
        S.mktType = act.slice(9);
        var thM = settingsHost();
        if (thM) thM.innerHTML = panelSheetHtml();
        return;
      }
      if (act.indexOf('mkt-size:') === 0) {
        S.mktSize = act.slice(9);
        var thS = settingsHost();
        if (thS) thS.innerHTML = panelSheetHtml();
        return;
      }
      if (act === 'ent-refresh') { refreshEntities(false); return; }
      if (act.indexOf('log-') === 0) { diagAction(act); return; }
      if (act === 'diag-open') { if (S.sheetShow === 'panel') closeSettingsView(); else closeSheet(); setTimeout(openDiagSheet, 60); return; }
      if (act === 'diag-probe') { toast('正在测试连接…'); setTimeout(refreshDiagProbe, 60); return; }
      if (act === 'diag-reload') { reloadSoon('正在重新加载…'); return; }
      if (act === 'diag-cache') {
        try { localStorage.clear(); } catch (e) { }
        reloadSoon('已清缓存，正在重载…');
        return;
      }
      if (act === 'diag-cfg') { openConfigSheet(); return; }
      if (act === 'diag-mock') { clearConfig(); return; }
      if (act === 'guide-config') { dismissGuide(); openConfigSheet(); return; }
      if (act === 'guide-demo') { dismissGuide(); closeSheet(); toast('先看模拟数据；随时长按右上角填地址'); return; }
      if (act.indexOf('store-') === 0) {
        var repaintStore = function () { var sh = settingsHost(); if (sh) sh.innerHTML = panelSheetHtml(); };
        var show = function (ok, msg) { toast(msg); repaintStore(); };
        if (act === 'store-file') { window.HCStore.toFile(show); return; }
        if (act === 'store-load') { window.HCStore.fromFile(show); return; }
        if (act === 'store-push') { toast('正在备份本设备配置到 HA…'); window.HCStore.push(show); return; }
        if (act === 'store-pull') { window.HCStore.pull(show); return; }
      }
      if (act === 'cfg-save') { saveConfig(); return; }
      /* 49 多服务器：切换/删除/添加当前 */
      if (act.indexOf('ha-sw:') === 0 || act.indexOf('ha-del:') === 0) {
        var hl = readHaList() || { list: [], idx: 0 };
        var n = num(act.split(':')[1], 0);
        if (act.indexOf('ha-del:') === 0) {
          hl.list.splice(n, 1);
          if (hl.idx >= hl.list.length) hl.idx = Math.max(0, hl.list.length - 1);
          toast('已删除一台服务器');
        } else {
          hl.idx = n;
          toast('已切到 ' + ((hl.list[n] || {}).name || ('服务器 ' + (n + 1))));
        }
        writeHaList(hl);
        if (S.backend && S.backend.reconnect) S.backend.reconnect();
        openConfigSheet();
        return;
      }
      if (act === 'ha-add') {
        var hl2 = readHaList() || { list: [], idx: 0 };
        var curUrl = haHttpBase((S.ha && S.ha.url) || '');
        var curTok = (S.ha && S.ha.token) || '';
        hl2.list.push({ name: '服务器 ' + (hl2.list.length + 1), url: curUrl, token: curTok });
        hl2.idx = hl2.list.length - 1;
        writeHaList(hl2);
        toast('当前地址已入列（' + curUrl + '）');
        openConfigSheet();
        return;
      }
      if (act === 'cfg-mock') { clearConfig(); return; }
      /* MQTT 节：保存/停用由 HCMqtt 自己写文件并重启客户端，这里只重画弹层刷状态行 */
      if (act === 'mqtt-save') { if (window.HCMqtt) { HCMqtt.save(); var mh = settingsHost(); if (mh) mh.innerHTML = panelSheetHtml(); } return; }
      if (act === 'mqtt-off') { if (window.HCMqtt) { HCMqtt.disable(); var mo = settingsHost(); if (mo) mo.innerHTML = panelSheetHtml(); toast('已停用 MQTT'); } return; }
      if (act === 'rename-open') { openRename(); return; }
    if (act === 'rename-save') { saveRename(); return; }
    if (act === 'rename-cancel') { closeSheet(); return; }
    if (act === 'icon-open') { openIconSheet(); return; }
    if (act.indexOf('icon-set:') === 0) {
      if (S.sheetItem && S.sheetItem.tile) {
        setIcon(S.sheetItem.tile.entity, act.slice(9));
        renderGrid(true);
        el.sheetInner.innerHTML = iconSheetHtml(S.sheetItem.tile);
        toast('已改图标');
      }
      return;
    }
    if (act === 'icon-default') {
      if (S.sheetItem && S.sheetItem.tile) {
        setIcon(S.sheetItem.tile.entity, '');
        renderGrid(true);
        el.sheetInner.innerHTML = iconSheetHtml(S.sheetItem.tile);
        toast('已恢复默认图标');
      }
      return;
    }
    if (act === 'icon-done') { closeSheet(); return; }
    if (act === 'names-reset') { clearNames(); renderGrid(true); var nh = settingsHost(); if (nh) nh.innerHTML = panelSheetHtml(); toast('已恢复默认名称'); return; }
    /* 事件通知（notify.js）：动作一律由 app.js 路由回模块 */
    if (act === 'notify-toggle') { if (window.HCNotify) window.HCNotify.setCfg('on', actEl.getAttribute('data-val') === 'true'); repaintNotifySettings(); return; }
    if (act === 'notify-wake') { if (window.HCNotify) window.HCNotify.setCfg('wake', actEl.getAttribute('data-val') === 'true'); repaintNotifySettings(); return; }
    if (act === 'notify-add') { if (window.HCNotify) window.HCNotify.setPick(true); repaintNotifySettings(); return; }
    if (act === 'notify-pick-back') { if (window.HCNotify) window.HCNotify.setPick(false); repaintNotifySettings(); return; }
    if (act.indexOf('notify-pick:') === 0) { if (window.HCNotify) window.HCNotify.add(act.slice(12)); return; }
    if (act.indexOf('notify-cond:') === 0) { if (window.HCNotify) window.HCNotify.setCond(act.slice(12), actEl.getAttribute('data-val')); return; }
    if (act.indexOf('notify-remove:') === 0) { if (window.HCNotify) window.HCNotify.remove(act.slice(14)); return; }
    if (act === 'notify-clear') { if (window.HCNotify) window.HCNotify.clearLog(); repaintNotifyCenter(); return; }
    if (act === 'close') { if (S.sheetShow === 'panel' && el.view) closeSettingsView(); else closeSheet(); return; }
      if (act.indexOf('room-toggle:') === 0) { toggleRoom(act.slice(12)); return; }
      if (act === 'room-reset') {
        saveHidden([]);
        var rh = settingsHost();
        if (rh) rh.innerHTML = panelSheetHtml();
        renderTabs();
        renderGrid(true);
        toast('已恢复默认房间');
        return;
      }
      if (act === 'diag-panel') { if (el.view) closeSheet(); setTimeout(openSettingsView, 60); return; }
      if (act === 'edit-add') { openAddSheet(); return; }
      /* 添加卡片列表里点一行：这张卡加进去 / 拿掉（addToggle 自己重画并保住滚动，这里不再补一刀） */
      if (act.indexOf('add-toggle:') === 0) { addToggle(act.slice(11)); return; }
      if (act.indexOf('add-device:') === 0) { addDeviceToggle(act.slice(11)); return; }
    if (act.indexOf('add-open:') === 0) { S.addDev = act.slice(9); paintSheet(addSheetHtml()); return; }
    if (act === 'add-back') { S.addDev = ''; paintSheet(addSheetHtml()); return; }
      if (act === 'add-done') { closeSheet(); setTimeout(function () { toast('已保存'); }, 60); return; }
      if (act === 'add-room') {
        var rr = roomById(S.room);
        if (rr) { (rr.tiles || []).forEach(function (t) { if (t && t.entity) addToggle(t.entity); }); }
        return;
      }
      /* 这四个动作各自内部会重画弹层（refreshSheet 保住滚动），这里别再补一次 innerHTML */
      if (act === 'edit-all-on') { editAddAll(true); return; }
      if (act === 'edit-all-off') { editAddAll(false); return; }
      if (act.indexOf('edit-toggle:') === 0) { editToggle(act.slice(12)); return; }
      if (act === 'edit-tab-on') { editTabOn(); return; }
      if (act === 'edit-tab-off') { editTabOff(); return; }
      if (act === 'edit-done') { closeSheet(); setTimeout(function () { renderGrid(true); toast('已保存'); }, 60); return; }
      if (act === 'edit-mode') { closeSheet(); setTimeout(enterEdit, 60); return; }
      if (act === 'edit-exit') { closeSheet(); setTimeout(exitEdit, 60); return; }
      if (act === 'edit-tab-on') { editTabOn(); return; }
      if (act === 'edit-tab-off') { editTabOff(); return; }
      if (act === 'pick') {
        openPick(actEl.getAttribute('data-key'));
        return;
      }
      if (act === 'pref') {
        var pkey = actEl.getAttribute('data-key');
        setPref(pkey, actEl.getAttribute('data-val'));
        markSeg(pkey, actEl);
        repaintSegRow(pkey);
        if (pkey === 'cols' || pkey === 'size') { gridClassOnly(); }
        if (pkey === 'size') { setColumns(el.grid, num(prefs().cols, 4)); }
        else if (pkey === 'allCards') renderGrid(true);
        else if (pkey === 'sensors' || pkey === 'offline') renderGrid(true);
        if (pkey.indexOf('batt') === 0) battGuard();
        if (pkey === 'battSoft') applyBattSoft();
        if (pkey === 'entRefresh') scheduleEntityRefresh();
        if (pkey === 'awayScreen' || pkey === 'awayOff') applyScreenPolicy();
        if (pkey === 'animOff') applyAnimOff();
        if (pkey === 'cpuPerf') applyCpuPerf();
        if (pkey === 'battWhitelist') applyBattWhitelist();
        return;
      }
      if (act === 'screen-auth') {
        try {
          AndroidBridge.openWriteSettings();
          toast('在系统设置里允许「修改系统设置」，回来就能离家熄屏');
        } catch (e) { toast('打不开系统设置'); }
        return;
      }
      if (act === 'pref-reset') {
        resetPrefs();
        applyBattSoft();   /* 软件停充被重置回「关」：若正停充就恢复充电 */
        ['cols', 'size', 'sensors', 'offline', 'tap', 'undo', 'autoDim', 'bright', 'night', 'burn', 'awayScreen', 'awayOff', 'entRefresh', 'lyricSize', 'battLow', 'battHigh', 'battSoft', 'autoBriNight', 'nightBriStart', 'nightBriEnd', 'nightBri', 'autoBriAway', 'awayBri', 'briSensor', 'animOff', 'cpuPerf', 'battWhitelist'].forEach(repaintSegRow);
        scheduleEntityRefresh();
        applyScreenPolicy();
        autoBriPump(true);   /* 恢复默认后规则全关：把压着的亮度放回基线 */
        setBriLabel('bright', num(prefs().bright, 100) + '%');
        gridClassOnly();
        renderTabs();
        toast('已恢复默认设置');
        return;
      }
      if (act === 'open-cfg') { openConfigSheet(); return; }
      if (act === 'music-cfg') { openMusicCfgSheet(); return; }
      if (act === 'music-open') {
        if (S.sheetShow === 'panel') closeSettingsView(); else closeSheet();
        setTimeout(function () { if (window.MusicUI) window.MusicUI.open(); }, 140);
        return;
      }
      if (act === 'music-kind') { S.musicKindSel = actEl.getAttribute('data-val'); markSeg('music', actEl); return; }
      if (act === 'music-save') { saveMusicCfg(false); return; }
      if (act === 'music-demo') { saveMusicCfg(true); return; }
      if (act === 'batt-switch') { openBattSwitchSheet(); return; }
      if (act === 'ha-pl') { openHaPlSheet(); return; }
      if (act.indexOf('ha-pl-set:') === 0) {
        var plId = act.slice(10);
        var plName = actEl.getAttribute('data-name') || '';
        var muPl = window.MusicUI;
        if (muPl && muPl.setHaPlaylist) muPl.setHaPlaylist(plId, plName);
        closeSheet();
        setTimeout(openSettingsView, 60);
        toast(plId ? ('HA 播放先播「' + plName + '」') : 'HA 播放改用曲库第一首');
        return;
      }
      if (act.indexOf('batt-switch-set:') === 0) {
        var sid = act.slice(16);
        setPref('battSwitch', sid);
        closeSheet();
        setTimeout(openSettingsView, 60);
        battGuard();
        toast(sid ? '已设置充电开关，开始守护' : '已清除充电开关');
        return;
      }
      if (act === 'batt-switch-clear') {
        setPref('battSwitch', '');
        closeSheet();
        setTimeout(openSettingsView, 60);
        toast('已清除充电开关');
        return;
      }
      if (act === 'ent-refresh') { refreshEntities(false); return; }
      if (act === 'panel-reload') { reloadSoon('正在重新加载…'); return; }
      if (act.indexOf('sleep-set:') === 0) {
        var sp = act.split(':');
        var se = editState(); se.sleep = se.sleep || {};
        se.sleep[sp[1]] = Date.now() + num(sp[2], 30) * 60000;
        storeWrite('hc.edit', JSON.stringify(se));
        toast('睡眠定时：' + sp[2] + ' 分钟后关空调');
        refreshSheet();
        return;
      }
      if (act.indexOf('sleep-cancel:') === 0) {
        var sc = editState(); if (sc.sleep) delete sc.sleep[act.split(':')[1]];
        storeWrite('hc.edit', JSON.stringify(sc));
        toast('已取消睡眠定时');
        refreshSheet();
        return;
      }
      if (act.indexOf('upd-') === 0) {
        var up = window.HCUpdate;
        if (!up) { toast('这个版本没有升级模块'); return; }
        if (act === 'upd-check') up.check();
        else if (act === 'upd-download') up.download();
        else if (act === 'upd-install') up.install();

        else if (act === 'upd-rollback') up.rollback();
        else if (act === 'upd-perm') up.openPerm();
        else if (act === 'upd-none') up.reset();
        else if (act === 'upd-retry-mirror') { up.setChannel('mirror', { mirror: 'https://gh-proxy.com/' }); up.download(); }
        else if (act === 'upd-ch-custom') up.setChannel('mirror', { mirror: (document.getElementById('updMirror') || {}).value });
        else if (act === 'upd-ch-proxy') up.setChannel('proxy', { proxyHost: (document.getElementById('updProxyHost') || {}).value, proxyPort: (document.getElementById('updProxyPort') || {}).value });
        else if (act.indexOf('upd-ch:') === 0) {
          var ca = act.slice(7); var ci = ca.indexOf(':');
          if (ci < 0) up.setChannel('direct'); else up.setChannel('mirror', { mirror: ca.slice(ci + 1) });
        }
        return;
      }
      if (act === 'scene-run') {
        doAct('scene-run', {
          entity: actEl.getAttribute('data-entity'),
          name: actEl.getAttribute('data-entity')
        });
        return;
      }
      var item = S.sheetItem;
      if (!item) return;
      var id = item.tile.entity;
      if (act.indexOf('mode:') === 0) { setMode(id, act.slice(5)); return; }
      if (act.indexOf('fan:') === 0) { setFan(id, act.slice(4)); return; }
      if (act.indexOf('swing:') === 0) { setSwing(id, act.slice(6)); return; }
      if (act.indexOf('preset:') === 0) { setPreset(id, act.slice(7)); return; }
      /* 传感器曲线时间范围切换 */
      if (act.indexOf('spark-range:') === 0 && item) {
        var sid2 = item.tile.entity;
        S.sparkHours = S.sparkHours || {};
        S.sparkHours[sid2] = parseInt(act.slice(12), 10);
        if (S.sparkCache) delete S.sparkCache[sid2];
        renderSheet();
        sparkPaint();
        return;
      }
      /* 摄像头快照保存（canvas 导出，跨域污染时优雅失败） */
      if (act === 'cam-snapshot' && item) {
        var cimg = el.sheetInner.querySelector('.cam-big');
        if (!cimg) { toast('没有画面可保存'); return; }
        try {
          var cv = document.createElement('canvas');
          cv.width = cimg.naturalWidth || 640; cv.height = cimg.naturalHeight || 480;
          cv.getContext('2d').drawImage(cimg, 0, 0);
          var a = document.createElement('a');
          a.href = cv.toDataURL('image/png');
          a.download = item.tile.entity + '.png';
          document.body.appendChild(a); a.click(); document.body.removeChild(a);
          toast('快照已保存');
        } catch (e) { toast('保存失败（画面跨域无法导出）'); }
        return;
      }
      /* 摄像头全屏：切换 cam-stage 的全屏类 */
      if (act === 'cam-full' && item) {
        var stage = el.sheetInner.querySelector('.cam-stage');
        if (stage) {
          var full = stage.className.indexOf(' full') >= 0;
          stage.className = full ? 'cam-stage' : 'cam-stage full';
          var fb = el.sheetInner.querySelector('[data-act="cam-full"]');
          if (fb) fb.textContent = full ? '全屏' : '退出全屏';
        }
        return;
      }
      /* 灯亮度预设 / 效果、窗帘开合预设 */
      if (act.indexOf('bri:') === 0 && item) {
        callService('light', 'turn_on', { entity_id: item.tile.entity, brightness_pct: parseInt(act.slice(4), 10) }).then(null, function () {});
        return;
      }
      if (act.indexOf('effect:') === 0 && item) {
        callService('light', 'turn_on', { entity_id: item.tile.entity, effect: act.slice(7) }).then(null, function () {});
        return;
      }
      if (act.indexOf('cover-pos:') === 0 && item) {
        callService('cover', 'set_cover_position', { entity_id: item.tile.entity, position: parseInt(act.slice(10), 10) }).then(null, function () {});
        return;
      }
      if (act.indexOf('sel:') === 0) { setSelect(id, act.slice(4)); return; }
      if (act.indexOf('media-') === 0) { mediaAct(id, act.slice(6)); return; }
      doAct(act, item);
    
  }

  /* ---------------- 负一屏（panel/js/music.js）对接 ----------------
     音乐页自己管渲染和播放，这里只给它四样东西：toast、动作日志、
     「这次触摸别当成点卡片」的取消钩子、以及设置页的入口。 */
  function cancelPanelTap() {
    clearTimeout(S.lpTimer);
    clearTimeout(S.holdTimer);
    S.lpFired = true;
    clearTimeout(S.pullFiredTimer);
    S.pullFiredTimer = setTimeout(function () {
      S.lpFired = false;
      S.holdFired = false;
    }, 500);
  }

  function musicNow() {
    if (window.MusicUI && window.MusicUI.cfg) return window.MusicUI.cfg();
    return cfg.music || { kind: 'mock' };
  }

  function musicKindLabel(k) {
    if (k === 'daoliyu') return '道理鱼';
    if (k === 'subsonic') return 'Subsonic';
    return '演示音源';
  }

  function musicCfgSheetHtml() {
    var m = musicNow();
    var kind = S.musicKindSel || m.kind || 'mock';
    function kindBtn(v, t) {
      return '<button class="seg' + (kind === v ? ' on' : '') + '" data-act="music-kind" data-val="' + v + '">' + t + '</button>';
    }
    return '<div class="cfg-head">音乐 · 负一屏</div>' +
      '<div class="set-row"><div class="set-k">音源</div><div class="set-v">' +
      kindBtn('mock', '演示') + kindBtn('daoliyu', '道理鱼') + kindBtn('subsonic', 'Subsonic') + '</div></div>' +
      '<div class="cfg-row"><div class="cfg-k">服务器</div>' +
      '<input class="cfg-in" id="mCfgUrl" type="text" onfocus="this.select()" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="http://192.168.1.10:4533" value="' + esc(m.baseUrl || '') + '"></div>' +
      '<div class="cfg-row"><div class="cfg-k">账号</div>' +
      '<input class="cfg-in" id="mCfgUser" type="text" onfocus="this.select()" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="用户名" value="' + esc(m.user || '') + '"></div>' +
      '<div class="cfg-row"><div class="cfg-k">密码</div>' +
      '<input class="cfg-in" id="mCfgPass" type="password" onfocus="this.select()" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="留空则保持已保存的密码" value=""></div>' +
      '<div class="cfg-actions">' +
      '<button class="btn primary" data-act="music-save">保存并连接</button>' +
      '<button class="btn" data-act="music-demo">改用演示音源</button>' +
      '<button class="btn" data-act="close">取消</button></div>';
  }

  function openMusicCfgSheet() {
    if (S.sheetShow === 'panel') closeSettingsView();
    S.sheetOpenedAt = Date.now();
    S.sheetItem = null;
    S.sheetEntity = null;
    S.musicKindSel = null;
    el.sheetInner.innerHTML = musicCfgSheetHtml();
    el.mask.className = 'mask show';
    el.sheet.className = 'sheet show';
    actLog('open music cfg');
  }

  function saveMusicCfg(forceMock) {
    var kind = forceMock ? 'mock' : (S.musicKindSel || musicNow().kind || 'mock');
    var urlEl = document.getElementById('mCfgUrl');
    var userEl = document.getElementById('mCfgUser');
    var passEl = document.getElementById('mCfgPass');
    var baseUrl = urlEl ? String(urlEl.value || '').trim() : '';
    if (kind !== 'mock' && !baseUrl) { toast('先填音乐服务器地址'); return; }
    if (!window.MusicUI) { toast('音乐页没加载成功，重新加载面板试试'); return; }
    window.MusicUI.saveCfg({
      kind: kind,
      baseUrl: baseUrl,
      user: userEl ? String(userEl.value || '').trim() : '',
      pass: passEl ? String(passEl.value || '') : ''
    });
    S.musicKindSel = null;
    closeSheet();
    toast(kind === 'mock' ? '已切到演示音源' : ('已保存（' + musicKindLabel(kind) + '），正在连接…'));
    setTimeout(function () { if (window.MusicUI) window.MusicUI.open(); }, 220);
  }

  window.__PANEL_TOAST__ = function (t) { toast(t); };
  window.__PANEL_ACTLOG__ = function (w) { actLog(w); };
  window.__PANEL_CANCEL_TAP__ = cancelPanelTap;
  window.__PANEL_OPEN_MUSIC_CFG__ = function () { openMusicCfgSheet(); };
  window.__HC_MUSIC_REPORT__ = function () { reportLyric(); };

  /* ---------------- 事件通知（notify.js）宿主 ---------------- */
  /* 通知/关注清单用的名字：优先卡片的 displayName（带房间/设备前缀），没卡片退到 HA 的 friendly_name */
  function notifyNameOf(id, st) {
    var tile = tileByEntity(id);
    if (tile) return displayName(tile);
    var e = st || (S.states || {})[id];
    if (e && e.attributes && e.attributes.friendly_name) return e.attributes.friendly_name;
    return String(id).split('.')[1] || id;
  }

  /* 「添加关注」的候选实体：门磁/人体/漏水等 binary_sensor、人在不在，还有带 device_class/单位的 sensor */
  function notifyCandidates() {
    var out = [], st = S.states || {}, seen = {}, id, e, d, a, ok;
    for (id in st) {
      if (seen[id]) continue;
      e = st[id];
      if (!e) continue;
      d = id.split('.')[0];
      a = e.attributes || {};
      ok = false;
      if (d === 'binary_sensor' || d === 'person' || d === 'device_tracker') ok = true;
      else if (d === 'sensor' && (a.device_class || a.unit_of_measurement)) ok = true;
      if (!ok) continue;
      seen[id] = 1;
      out.push({ id: id, name: notifyNameOf(id, e), type: d });
    }
    out.sort(function (x, y) { return String(x.name).localeCompare(String(y.name)); });
    return out;
  }

  function repaintNotifySettings() {
    var th = settingsHost();
    if (th) th.innerHTML = panelSheetHtml();
    if (window.HCNotify) window.HCNotify.paintBell();
  }
  function repaintNotifyCenter() {
    if (S.sheetShow === 'notify' && el.sheetInner && window.HCNotify) el.sheetInner.innerHTML = window.HCNotify.centerHtml();
    if (window.HCNotify) window.HCNotify.paintBell();
  }

  /* 通知中心：铃铛点开的弹层。打开即全部已读（角标清零）。 */
  function openNotifyCenter() {
    if (!window.HCNotify) { toast('这个版本没有通知模块'); return; }
    if (S.sheetShow === 'panel' && el.view) closeSettingsView();
    window.HCNotify.markSeen();
    S.sheetShow = 'notify';
    S.sheetItem = null;
    S.sheetEntity = null;
    if (el.sheetInner) { el.sheetInner.innerHTML = window.HCNotify.centerHtml(); el.sheetInner.scrollTop = 0; }
    S.sheetOpenedAt = Date.now();
    freezeGrid(true);
    if (el.mask) el.mask.className = 'mask show';
    if (el.sheet) el.sheet.className = 'sheet show';
    actLog('notify center open');
  }

  window.__PANEL_NOTIFY_HOST__ = {
    candidates: function () { return notifyCandidates(); },
    nameOf: function (id, st) { return notifyNameOf(id, st); },
    repaint: function () { var th = settingsHost(); if (th) th.innerHTML = panelSheetHtml(); },
    wake: function () { if (S.dimOn) exitDim(); },
    isDim: function () { return !!S.dimOn; }
  };

  function bindEvents() {
    document.addEventListener('click', onEditBarClick, false);
    document.addEventListener('click', onTileBarClick, false);
    /* pcfg 弹层：点空白处收起，不再放返回按钮。
       click 与 touchend 双通道：真机轻点若没合成 click（被 preventDefault），
       touchend 位移小于阈值也当「点空白」处理 */
    var ptDown = null;
    document.addEventListener('touchstart', function (ev) { ptDown = gripPoint(ev); }, true);
    document.addEventListener('touchend', function (ev) {
      if (S.sheetShow !== 'pcfg' || !ptDown) return;
      var pt = gripPoint(ev);
      if (pt) {
        var dx = pt.clientX - ptDown.clientX, dy = pt.clientY - ptDown.clientY;
        if (dx * dx + dy * dy > 144) return;
      }
      if (el.sheet && el.sheet.contains(ev.target)) return;
      ev.stopPropagation();
      closeSheet();
    }, true);
    document.addEventListener('click', function (ev) {
      if (S.sheetShow !== 'pcfg') return;
      if (el.sheet && el.sheet.contains(ev.target)) return;
      ev.stopPropagation();
      closeSheet();
    }, true);
    /* 窗口尺寸变了（旋转/分屏）重算方形行高：只改网格内联样式，不重建卡片 */
    var rzTimer = null;
    window.addEventListener('resize', function () {
      if (rzTimer) clearTimeout(rzTimer);
      rzTimer = setTimeout(function () { rzTimer = null; gridClassOnly(); }, 180);
    });
    if (false) {
      el.editBar.addEventListener('click', function (ev) {
        actLog('EB ' + (ev.target && ev.target.getAttribute ? ev.target.getAttribute('data-act') : '?'));
        var b = closest(ev.target, 'eb-btn') || closest(ev.target, 'btn') || (ev.target && ev.target.getAttribute && ev.target.getAttribute('data-act') ? ev.target : null);
        if (!b) return;
        var a = b.getAttribute('data-act');
        if (a === 'edit-all-on') { editAddAll(true); return; }
        if (a === 'edit-all-off') { editAddAll(false); return; }
        if (a === 'edit-done') { exitEdit(); return; }
      });
    }

    el.tabs.addEventListener('click', function (ev) {
      var tab = closest(ev.target, 'tab');
      if (!tab) return;
      var room = tab.getAttribute('data-room');
      if (room === S.room) return;
      S.room = room;
      saveRoom(room);
      markTabs();
      renderGrid(true);
      el.grid.scrollTop = 0;
    });

    el.scenes.addEventListener('click', function (ev) {
      var chip = closest(ev.target, 'chip');
      if (!chip) return;
      if (chip.getAttribute('data-scene-more')) { openSceneSheet(); return; }
      var entity = chip.getAttribute('data-scene');
      if (!entity) return;
      chip.className = 'chip active';
      var name = chip.textContent;
      setTimeout(function () { if (chip) chip.className = 'chip'; }, 1400);
      callService(entity.split('.')[0], 'turn_on', { entity_id: entity })
        .then(function () { toast('场景已执行：' + name); })
        .then(null, function () {});
    });

    el.grid.addEventListener('click', function (ev) {
      if (S.lpFired) return;
      /* 刚拖完拉伸手柄：这一次 click 是拖动产生的，不能当选中/开关处理 */
      if (S.gripFired) return;
      /* 刚拖动过卡片换位置：同上，松手那一下不能顺手把卡选中/开关 */
      if (S.dragFired) return;
      /* 刚拖/点过亮度条：那是「设置百分比」，绝不能再顺手把灯关掉 */
      if (S.pctFired) return;
      var tileEl = closest(ev.target, null, 'data-entity') || closest(ev.target, 'tile');
      if (!tileEl) {
        S.tileSel = null;
        /* 空墙上的「＋添加卡片」等功能按钮不在 S.tileEls 里：编辑态直接走 data-act */
        if (S.editing) {
          var fAct0 = closest(ev.target, null, 'data-act');
          if (fAct0) doAct(fAct0.getAttribute('data-act'), null);
        }
        return;
      }
      var idx = S.tileEls.indexOf(tileEl);
      if (idx < 0 || !S.items[idx]) {
        /* 编辑态末尾的功能按钮（添加/导出/导入）不在 S.tileEls 里，直接走 data-act */
        var fAct = closest(ev.target, null, 'data-act');
        if (fAct && S.editing) doAct(fAct.getAttribute('data-act'), null);
        return;
      }
      var item = S.items[idx];
      var actEl = closest(ev.target, null, 'data-act');
      /* 编辑态先接管选中/勾选：卡片里那些控制按钮（空调 ±、窗帘 开/关…）
         一律不响应——否则点空调的 − 会真的去改你家温度，而且这张卡也就选不中了。
         只有「+ 添加」这颗按钮例外，它本来就是编辑态的功能。 */
      if (S.editing && !(actEl && actEl.getAttribute('data-act') === 'card-add')) {
        if (S.bulk) bulkToggle(tileEl, item);
        else selectTile(S.tileSel === tileEl ? null : tileEl, item);
        return;
      }
      if (actEl && S.holdFired && actEl.getAttribute('data-hold')) {
        /* 长按已经处理过，这一次的 click 不再走短按逻辑 */
        S.holdFired = false;
        return;
      }
      if (actEl) {
        var actAttr = actEl.getAttribute('data-act');
        S.tileSel = S.editing ? tileEl : null;
        doAct(actAttr, item);
        if (S.sheetShow === 'add') refreshAddRows();
        return;
      }
      /* 23 闹钟卡：点卡直接弹时间滚轮 */
      if (item.tile.entity === '__alarm__') { openPick('alarmTime'); return; }
      primary(item);
    });

    el.grid.addEventListener('touchstart', function (ev) {
      var tileEl = closest(ev.target, null, 'data-entity') || closest(ev.target, 'tile');
      /* 宽度按钮长按 → 全档列表（短按仍是 +1 循环） */
      var holdEl = closest(ev.target, null, 'data-hold');
      if (holdEl && tileEl) {
        clearTimeout(S.holdTimer);
        S.holdTimer = setTimeout(function () {
          S.holdFired = true;
          setTimeout(function () { S.holdFired = false; }, 700);
          var hidx = S.tileEls.indexOf(tileEl);
          if (hidx >= 0 && S.items[hidx]) doAct(holdEl.getAttribute('data-hold'), S.items[hidx]);
        }, 520);
      }
      if (!tileEl || S.editing || closest(ev.target, null, 'data-act')) return;
      clearTimeout(S.lpTimer);
      S.lpTimer = setTimeout(function () {
        S.lpFired = true;
        setTimeout(function () { S.lpFired = false; }, 900);
        var idx = S.tileEls.indexOf(tileEl);
        if (idx >= 0 && S.items[idx]) openSheet(S.items[idx]);
      }, 520);
    }, true);
    var cancelLp = function () { clearTimeout(S.lpTimer); clearTimeout(S.holdTimer); };
    el.grid.addEventListener('touchend', cancelLp, true);
    el.grid.addEventListener('touchcancel', cancelLp, true);
    el.grid.addEventListener('touchmove', cancelLp, true);

    /* ---------- 磁贴式拉伸：编辑态卡片右下角手柄 ---------- */
    function gripPoint(ev) {
      if (ev.touches && ev.touches.length) return ev.touches[0];
      if (ev.changedTouches && ev.changedTouches.length) return ev.changedTouches[0];
      return ev;
    }
    function gripDown(ev) {
      if (!S.editing) return;
      /* 批量选择模式只要点选，不要拉伸 */
      if (S.bulk) return;
      var g = closest(ev.target, null, 'data-grip');
      var tileEl = g ? closest(g, 'tile') : null;
      var entity = g ? g.getAttribute('data-grip') : null;
      var pt = gripPoint(ev);
      if (!pt) return;
      if (!tileEl || !entity) {
        tileEl = closest(ev.target, 'tile');
        if (!tileEl) return;
        var rc = tileEl.getBoundingClientRect();
        var zone = cornerZone(rc);
        if (pt.clientX < rc.right - zone || pt.clientY < rc.bottom - zone) return;
        entity = tileEl.getAttribute('data-entity');
        if (!entity) return;
      }
      var cols = num(prefs().cols, 4);
      var gap = ROW_GAP;
      var gw = el.grid.clientWidth || 0;
      var colW = cols > 0 ? (gw - gap * (cols - 1)) / cols : 0;
      if (!(colW > 0)) colW = 120;
      /* 记住 renderGrid 给的显式起点：gripMove 只写 span 不写起点的话，
         自动放置会把这张卡和旁边的「＋添加卡片」格子换位置（松手才恢复） */
      var gcS = (/^(\d+)/.exec(tileEl.style.gridColumn) || [])[1];
      var grS = (/^(\d+)/.exec(tileEl.style.gridRow) || [])[1];
      S.grip = {
        entity: entity, el: tileEl,
        x0: pt.clientX, y0: pt.clientY,
        c0: cardSpan(entity, cols), r0: rowSpan(entity),
        /* 竖向一格 = 网格的一个半行单位（含行距），跨一格 = 0.5 行 */
        stepX: colW + gap, stepY: (rowHeight(cols) + gap) / 2,
        cols: cols, c: cardSpan(entity, cols), r: rowSpan(entity),
        cs0: gcS ? num(gcS, 1) : 0, rs0: grS ? num(grS, 1) : 0,
        /* 等比缩放模型（和 zoomCard 同一套）：基准 bw×bh，k 档宽高同乘 */
        bw: (function () { var v = defaultCellW(tileByEntity(entity)) || 1; return v < 1 ? 1 : v; })(),
        bh: (function () { var v = defaultCellH(tileByEntity(entity)) || 1; return v < 1 ? 1 : v; })()
      };
      S.gripFired = true;
      clearTimeout(S.lpTimer); clearTimeout(S.holdTimer);
      if (tileEl.className.indexOf('resizing') < 0) tileEl.className += ' resizing';
      actLog('grip down ' + entity);
      if (ev.cancelable) ev.preventDefault();
    }
    function gripMove(ev) {
      var st = S.grip;
      if (!st) return;
      var pt = gripPoint(ev);
      if (!pt) return;
      var dc = Math.round((pt.clientX - st.x0) / st.stepX);
      var dr = Math.round((pt.clientY - st.y0) / st.stepY);
      /* 拖拽也走等比 k 档：横竖取大者当升档数，宽高同乘基准，出不了 1×2 / 半高这种非等比形状 */
      var k = 1 + Math.max(dc, dr, 0);
      var maxK = Math.min(Math.floor(st.cols / st.bw), Math.floor(2 / st.bh));
      if (maxK < 1) maxK = 1;
      if (k > maxK) k = maxK;
      if (k < 1) k = 1;
      var c = st.bw * k;
      var r = st.bh * k;
      if (c === st.c && r === st.r) { if (ev.cancelable) ev.preventDefault(); return; }
      st.c = c; st.r = r;
      /* 实时让位（用户反馈：拉大时邻卡被盖住，应该随拉大往右移）：更新 span 类后
         placeTiles 全量重排——邻卡跟着大卡长出去的方向让位，添加格也一并排好；
         包 FLIP 让移动平滑滑动而不是瞬跳。gripUp 仍清 inline 交回 renderGrid */
      var cls = st.el.className.replace(/\s*span-[1-6]/g, '').replace(/\s*rows-2/g, '');
      if (c > 1) cls += ' span-' + c;
      if (r >= 2) cls += ' rows-2';
      st.el.className = cls;
      flipMove(function () { placeTiles(); });
      /* 拖动时不在卡上回显尺寸标：卡片本身正在实时改大小，这就是反馈 */
      if (ev.cancelable) ev.preventDefault();
    }
    function gripUp(ev) {
      var st = S.grip;
      if (!st) return;
      S.grip = null;
      st.el.className = st.el.className.replace(/\s*resizing/g, '');
      st.el.style.gridColumn = '';
      st.el.style.gridRow = '';
      var addEl = el.grid.querySelector('#addTile');
      if (addEl) { addEl.style.gridColumn = ''; addEl.style.gridRow = ''; }
      setTimeout(function () { S.gripFired = false; }, 400);
      if (ev && ev.cancelable) ev.preventDefault();
      if (st.c !== st.c0 || st.r !== st.r0) {
        resizeCard(st.entity, st.c, st.r);
      } else {
        /* 只是在那个角上点了一下、没拖动：当成点卡片本身。
           否则小卡（6 列时整张才 113px）右下 88px 角区几乎盖住整张卡，永远选不中。
           这一次的 click 会被上面 gripFired 的 400ms 立即早退挡掉，不会双触发。 */
        if (S.editing) {
          var gi = S.tileEls.indexOf(st.el);
          var gItem = gi >= 0 ? S.items[gi] : null;
          if (gItem) {
            if (S.bulk) bulkToggle(st.el, gItem);
            else selectTile(S.tileSel === st.el ? null : st.el, gItem);
          }
        }
      }
      actLog('grip up ' + st.entity + ' ' + st.c + 'x' + st.r);
    }
    el.grid.addEventListener('touchstart', gripDown, true);
    el.grid.addEventListener('mousedown', gripDown, true);
    document.addEventListener('touchmove', gripMove, { passive: false, capture: true });
    document.addEventListener('mousemove', gripMove, true);
    document.addEventListener('touchend', gripUp, true);
    document.addEventListener('touchcancel', gripUp, true);
    document.addEventListener('mouseup', gripUp, true);

    /* ---------- 编辑态：按住卡片拖到想放的位置 ----------
       和「拉伸」的分工：卡片右下角 88px 那块仍然归拉伸，卡片其它地方按住拖动 = 换位置。
       拖动时一张克隆卡跟着手指走，其余卡实时 FLIP 让位重排；源卡本体隐藏（opacity:0）
       留在网格里只当落位占位；手指底下那张卡亮一圈 = 松手就插到它前面/后面。 */
    var DRAG_LIFT = 14;      /* 移动超过这么多像素才算拖动，否则还是「点选」 */
    var DRAG_CORNER = 88;    /* 右下角拉伸区最多占这么大，小卡片按比例缩 */

    /* 右下角拉伸区：按卡片短边取 1/3，上限 88px、下限 22px。
       平板上一张 ½ 高卡片才 40 多 CSS px 高，写死 88px 会把整张卡都变成拉伸区，
       于是怎么按都是「改尺寸」，永远拖不动也选不中 —— 所以必须跟着卡片缩。 */
    function cornerZone(rc) {
      var m = Math.min(rc.width || 0, rc.height || 0);
      var zone = Math.round(m * 0.34);
      if (zone > DRAG_CORNER) zone = DRAG_CORNER;
      if (zone < 22) zone = 22;
      return zone;
    }

    function dragStart(ev) {
      if (!S.editing || S.bulk || S.grip || S.drag) return;
      if (ev.button != null && ev.button !== 0) return;
      var tileEl = closest(ev.target, 'tile');
      if (!tileEl || tileEl.className.indexOf('t-empty') >= 0) return;
      if (closest(ev.target, null, 'data-grip')) return;
      /* 卡内按钮不参与拖动；整卡切换面（插件卡面 .lv1 / 宿主电源钮）例外：
         否则插件卡面整个被 data-act 拒掉，编辑态拖卡换位置永远拖不动 */
      var actD = closest(ev.target, null, 'data-act');
      if (actD && actD.getAttribute('data-act') !== 'toggle') return;
      var pt = gripPoint(ev);
      if (!pt) return;
      var rc = tileEl.getBoundingClientRect();
      var zone = cornerZone(rc);
      if (pt.clientX > rc.right - zone && pt.clientY > rc.bottom - zone) return;
      var entity = tileEl.getAttribute('data-entity');
      if (!entity) return;
      /* 拖动起点快照：当时的 DOM 顺序（还原/预览都按它算，不随中途重排漂移） */
      var baseOrder = [];
      for (var bi = 0; bi < el.grid.children.length; bi++) {
        var bn = el.grid.children[bi];
        if (bn.id === 'addTile') continue;
        var be = bn.getAttribute('data-entity');
        if (be) baseOrder.push(be);
      }
      S.drag = {
        el: tileEl, entity: entity, x0: pt.clientX, y0: pt.clientY,
        started: false, ghost: null, over: null, after: false,
        w: rc.width, h: rc.height, baseOrder: baseOrder, pvKey: ''
      };
    }

    function dragMove(ev) {
      var st = S.drag;
      if (!st) return;
      var pt = gripPoint(ev);
      if (!pt) return;
      var dx = pt.clientX - st.x0, dy = pt.clientY - st.y0;
      if (!st.started) {
        if (dx * dx + dy * dy < DRAG_LIFT * DRAG_LIFT) return;
        st.started = true;
        S.dragFired = true;
        clearTimeout(S.lpTimer);
        clearTimeout(S.holdTimer);
        st.el.className += ' drag-src';
        st.ghost = st.el.cloneNode(true);
        st.ghost.className = 'tile drag-ghost';
        st.ghost.style.width = st.w + 'px';
        st.ghost.style.height = st.h + 'px';
        /* 克隆卡挂在 body 上，继承不到 #grid 上的 --fsz/--unit/--cellw 这些变量，
           图标/文字的 calc() 会掉回默认值（看起来「卡片被放大」），所以把变量一起搬过去 */
        var gvars = ['--fsz', '--fsz-t', '--fsz-n', '--fsz-v', '--fsz-s', '--cellw', '--cellh', '--unit', '--k'];
        for (var gi = 0; gi < gvars.length; gi++) {
          var gv = el.grid.style.getPropertyValue(gvars[gi]);
          if (gv) st.ghost.style.setProperty(gvars[gi], gv);
        }
        document.body.appendChild(st.ghost);
        actLog('drag start ' + st.entity);
      }
      if (ev.cancelable) ev.preventDefault();
      st.ghost.style.left = (pt.clientX - st.w / 2) + 'px';
      st.ghost.style.top = (pt.clientY - st.h / 2) + 'px';
      /* 手指底下是哪张卡：elementFromPoint 会跳过 ghost（它是 pointer-events:none）。
         手指落在隐藏的源卡本体上时保持上一次落位判断、直接返回：插到目标卡前面时
         源卡正好坐到手指底下，若判成「无目标」就会重排回原序 → 目标卡回到手指下 →
         又被判「插前面」，两个状态随 touchmove 来回翻 = 目标卡来回闪。 */
      var under = document.elementFromPoint(pt.clientX, pt.clientY);
      var target = under ? closest(under, 'tile') : null;
      if (target && target === st.el) return;
      if (target && target.className.indexOf('drag-ghost') >= 0) target = null;
      if (target && !target.getAttribute('data-entity')) target = null;   /* 添加格之类没有实体的不算 */
      /* 手指没压在卡上（大卡拖过去很常见：ghost 中心=手指，常落在卡间空白）：
         取离手指最近的卡当落位目标，「往左移」就不用刻意指到目标卡上面才生效 */
            if (!target) target = nearestTile(st, pt.clientX, pt.clientY);
      if (target) {
        /* 用户定案（2026-12-28）：以目标卡中线为 1/2 界——手指越过中线才翻到另一侧
           （上/左=插前面、下/右=插后面），不超过中线保持上次判断不动。
           主导轴选上下还是左右比（偏得明显的那轴），过线判定留 8px 余量，
           手指骑在中线上微抖不会来回翻。大卡往左放 = 横向主导 = 插前面。 */
        var trc = target.getBoundingClientRect();
        var ddx = pt.clientX - (trc.left + trc.width / 2);
        var ddy = pt.clientY - (trc.top + trc.height / 2);
        var M = 8;
        if (Math.abs(ddy) >= Math.abs(ddx) + 6) {
          if (ddy > M) st.after = true;
          else if (ddy < -M) st.after = false;
        } else if (Math.abs(ddx) >= Math.abs(ddy) + 6) {
          if (ddx > M) st.after = true;
          else if (ddx < -M) st.after = false;
        }
      }
      if (target !== st.over) {
        if (st.over) st.over.className = st.over.className.replace(/\s*drag-over/g, '');
        st.over = target;
        if (target) target.className += ' drag-over';
      }
      /* 实时让位（Launcher3/iOS 桌面同款）：落位变化（换了目标卡或前后翻转）就立刻重排，
         其余卡 FLIP 滑向新位置，源卡（不可见）坐在将要落的那个格子里，不等松手才一次性重排 */
      /* 没目标（手指离所有卡都远）：冻结上一次判断、不弹回——大卡重排会挪很多布局，
         手指一会儿近卡一会儿远卡的话会在「重排/还原」之间来回摆；松手时才再查远近 */
      var pvKey = target ? (target.getAttribute('data-entity') + (st.after ? ':1' : ':0')) : st.pvKey;
      if (pvKey !== st.pvKey) { st.pvKey = pvKey; dragReflow(st, target); }
    }

    function dragEnd(ev) {
      var st = S.drag;
      if (!st) return;
      S.drag = null;
      if (!st.started) return;               /* 没超过阈值：交给 click 去选中 */
      if (ev && ev.cancelable) ev.preventDefault();
      st.el.className = st.el.className.replace(/\s*drag-src/g, '');
      if (st.ghost && st.ghost.parentNode) st.ghost.parentNode.removeChild(st.ghost);
      if (st.over) st.over.className = st.over.className.replace(/\s*drag-over/g, '');
      setTimeout(function () { S.dragFired = false; }, 400);
/* 取消语义：整段拖动从没判到过有效目标（st.over 一直是 null）才还原原序；
         只要拖过某张卡，松手就提交预览落位——大卡重排后卡片自己挪走了，
         手指离旧位置远不代表想取消（看到什么预览就提交什么） */
      var target = st.over ? st.over.getAttribute('data-entity') : null;
      var dropped = false;
      if (target && target !== st.entity) dropped = editDrop(st.entity, target, st.after);
      /* 没落在有效目标上（或顺序没变）：把网格 FLIP 滑回拖动开始时的顺序 */
      if (!dropped) dragRestore(st);
      actLog('drag end ' + st.entity);
    }
    /* 手指最近的卡（排除源卡/添加格/克隆）；超过 240px 返回 null */
    function nearestTile(st, x, y) {
      var kids = el.grid.children, best = null, bestD = 1e18;
      for (var ti = 0; ti < kids.length; ti++) {
        var kn = kids[ti];
        if (kn.id === 'addTile' || kn === st.el || !kn.getAttribute('data-entity')) continue;
        if (kn.className.indexOf('drag-ghost') >= 0) continue;
        var kr = kn.getBoundingClientRect();
        var kcx = kr.left + kr.width / 2 - x, kcy = kr.top + kr.height / 2 - y;
        var kd = kcx * kcx + kcy * kcy;
        if (kd < bestD) { bestD = kd; best = kn; }
      }
      return bestD < 240 * 240 ? best : null;
    }

    /* ---------- 拖动实时让位（FLIP） ----------
       真机启动器（Launcher3 的 performReorder、iOS 桌面）拖一张卡时其余卡实时滑开让位，
       不是松手才一次性重排。Chromium 转不了 grid-column/grid-row 这种离散属性，
       所以用 FLIP：先量旧位置 → 重排 DOM + placeTiles → 贴反向 translate →
       提交布局后清掉，让 transform 滑回 0（只动 transform/opacity，老 WebView 不掉帧）。 */
    function gridOrderNow() {
      var cur = [], ch = el.grid.children, i, e2;
      for (i = 0; i < ch.length; i++) {
        if (ch[i].id === 'addTile') continue;
        e2 = ch[i].getAttribute ? ch[i].getAttribute('data-entity') : null;
        if (e2) cur.push(e2);
      }
      return cur;
    }
    function applyGridOrder(order) {
      var byEnt = {}, addTile = null, ch = el.grid.children, i, e2;
      for (i = 0; i < ch.length; i++) {
        if (ch[i].id === 'addTile') { addTile = ch[i]; continue; }
        e2 = ch[i].getAttribute ? ch[i].getAttribute('data-entity') : null;
        if (e2) byEnt[e2] = ch[i];
      }
      for (i = 0; i < order.length; i++) {
        var n = byEnt[order[i]];
        if (n) el.grid.appendChild(n);          /* appendChild 已存在节点 = 移动，顺序即 order */
      }
      if (addTile) el.grid.appendChild(addTile);
    }
    function flipMove(mutate) {
      var ch = el.grid.children, i, nodes = [], rects0 = [];
      for (i = 0; i < ch.length; i++) { nodes.push(ch[i]); rects0.push(ch[i].getBoundingClientRect()); }
      mutate();
      for (i = 0; i < nodes.length; i++) {
        var r1 = nodes[i].getBoundingClientRect();
        var dx = rects0[i].left - r1.left, dy = rects0[i].top - r1.top;
        if (dx * dx + dy * dy < 1) continue;
        nodes[i].style.transition = 'none';
        nodes[i].style.transform = 'translate(' + Math.round(dx) + 'px,' + Math.round(dy) + 'px)';
      }
      void el.grid.offsetWidth;                  /* 先提交反向位移（这一帧不动画） */
      for (i = 0; i < nodes.length; i++) {
        if (!nodes[i].style.transform) continue;
        nodes[i].style.transition = 'transform .18s cubic-bezier(.22,1,.36,1)';
        nodes[i].style.transform = '';           /* 滑回新位置 */
      }
    }
    function dragReflow(st, target) {
      var order = st.baseOrder.slice(), i, ent = st.entity;
      if (target) {
        var tEnt = target.getAttribute('data-entity');
        if (tEnt && tEnt !== ent) {
          i = order.indexOf(ent);
          if (i >= 0) order.splice(i, 1);
          var j = order.indexOf(tEnt);
          if (j >= 0) order.splice(st.after ? j + 1 : j, 0, ent);
        }
      }
      if (gridOrderNow().join('#') === order.join('#')) return;   /* 已是目标顺序：别动 */
      flipMove(function () { applyGridOrder(order); placeTiles(); });
    }
    function dragRestore(st) {
      if (gridOrderNow().join('#') === st.baseOrder.join('#')) return;
      flipMove(function () { applyGridOrder(st.baseOrder); placeTiles(); });
    }

    el.grid.addEventListener('touchstart', dragStart, true);
    el.grid.addEventListener('mousedown', dragStart, true);
    document.addEventListener('touchmove', dragMove, { passive: false, capture: true });
    document.addEventListener('mousemove', dragMove, true);
    document.addEventListener('touchend', dragEnd, true);
    document.addEventListener('touchcancel', dragEnd, true);
    document.addEventListener('mouseup', dragEnd, true);

    /* ---------- 卡片百分比进度条：点/拖直接改亮度 ----------
       这三段在磁贴拉伸之后注册，所以拖动开始时能先一步清掉长按定时器
       （同一个 touchstart 上，长按监听器先跑、我们后跑，正好把它取消）。
       横坐标 → 百分比是纯函数 pctFromX()，离线单测可以直接断言。 */
    function pctPt(ev) {
      if (ev.touches && ev.touches.length) return ev.touches[0];
      if (ev.changedTouches && ev.changedTouches.length) return ev.changedTouches[0];
      return ev;
    }
    function pctAt(ev, bar) {
      var pt = pctPt(ev);
      if (!pt || pt.clientX == null) return null;
      var rc = bar.getBoundingClientRect();
      return pctFromX(pt.clientX, rc.left, rc.width);
    }
    /** 本地先画、再异步告诉 HA：手指看到的响应不受网络延迟影响 */
    function pctPaint(d, p) {
      d.pct = p;
      setBarPct(d.bar, p);
      patch(d.entity, 'on', { brightness: Math.round(p * 255 / 100) });
    }
    function pctSend(d, force) {
      var now = Date.now();
      if (!force && now - d.sentAt < 140) return;   /* 拖动中限流，别把 HA 打满 */
      /* 点一下 = down 已发、up 同值：不再重发（0.7.109 前一下点两遍命令） */
      if (force && d.sentPct === d.pct) return;
      d.sentAt = now;
      d.sentPct = d.pct;
      /* 发出去之后的一小段时间里，HA 推回来的中间值不覆盖本地手感：
         过渡灯会一条条回包，照画就会出现「松手后自己往回弹」。
         0.7.109：窗口从固定 1.5s 改成「到目标放行」（见 paintTileBar），最长 5s——
         鱼缸灯这类慢过渡灯 1.5s 根本不够，窗口一过条就被中间值拽着走 */
      S.pctHold = { entity: d.entity, target: d.pct, until: now + 5000 };
      var data = { entity_id: d.entity };
      data[d.meta.key] = d.pct;
      callService(d.meta.domain, d.meta.service, data).then(null, function () { });
    }
    function barDown(ev) {
      if (S.editing) return;
      var bar = closest(ev.target, 't-bar');
      if (!bar || bar.getAttribute('data-role') !== 'pbar') return;
      var tileEl = closest(bar, 'tile');
      if (!tileEl) return;
      var idx = S.tileEls.indexOf(tileEl);
      var item = idx >= 0 ? S.items[idx] : null;
      if (!item) return;
      var entity = item.tile.entity;
      if (isNa(stateOf(entity))) return;
      var meta = pctMeta(item.tile, attrsOf(entity));
      if (!meta) return;
      var p = pctAt(ev, bar);
      if (p == null) return;
      S.pctDrag = { entity: entity, bar: bar, meta: meta, pct: meta.pct, sentAt: 0, sentPct: -1 };
      S.pctFired = true;
      clearTimeout(S.lpTimer);
      clearTimeout(S.holdTimer);
      if (bar.className.indexOf('dragging') < 0) bar.className = 't-bar dragging';
      actLog('pct down ' + entity + ' ' + p);
      pctPaint(S.pctDrag, p);
      pctSend(S.pctDrag, true);
      if (ev.cancelable) ev.preventDefault();
    }
    function barMove(ev) {
      var d = S.pctDrag;
      if (!d) return;
      var p = pctAt(ev, d.bar);
      if (p == null) return;
      if (p !== d.pct) pctPaint(d, p);
      pctSend(d, false);
      if (ev.cancelable) ev.preventDefault();
    }
    function barUp(ev) {
      var d = S.pctDrag;
      if (!d) return;
      S.pctDrag = null;
      pctSend(d, true);
      updateByEntity(d.entity);   /* 拖拽期 patch 限流攒下的最后一笔，松手补齐 */
      S.pctHold = { entity: d.entity, target: d.pct, until: Date.now() + 5000 };
      d.bar.className = 't-bar';
      setTimeout(function () { S.pctFired = false; }, 400);
      actLog('pct up ' + d.entity + ' ' + d.pct);
      if (ev && ev.cancelable) ev.preventDefault();
    }
    el.grid.addEventListener('touchstart', barDown, true);
    el.grid.addEventListener('mousedown', barDown, true);
    document.addEventListener('touchmove', barMove, { passive: false, capture: true });
    document.addEventListener('mousemove', barMove, true);
    document.addEventListener('touchend', barUp, true);
    document.addEventListener('touchcancel', barUp, true);
    document.addEventListener('mouseup', barUp, true);

    /* HA 参考：空调卡面弧环可直接拖——按住弧跟手算角度定温度，松手 set_temperature */
    function arcNodeOf(ev) {
      var t = ev.target;
      while (t && t !== el.grid) {
        if (t.classList && t.classList.contains('t-arc')) return t.closest('.tile');
        t = t.parentNode;
      }
      return null;
    }
    function arcPos(d, ev) {
      var arc = d.node.querySelector('.t-arc');
      var r = arc.getBoundingClientRect();
      var pt = (ev.touches && ev.touches[0]) ? ev.touches[0] : ev;
      var ang = Math.atan2(pt.clientY - (r.top + r.height / 2), pt.clientX - (r.left + r.width / 2)) * 180 / Math.PI;
      if (ang < 0) ang += 360;
      if (ang < 135) ang += 360;
      ang = Math.max(135, Math.min(405, ang));
      d.frac = (ang - 135) / 270;
      d.tgt = Math.round((d.lo + d.frac * (d.hi - d.lo)) / d.step) * d.step;
      d.tgt = Math.round(d.tgt * 100) / 100;
      paintArcCard(d.node, null, stateOf(d.entity), { temperature: d.tgt, min_temp: d.lo, max_temp: d.hi });
      var v = d.node.querySelector('[data-role="val"]');
      if (v) v.innerHTML = d.tgt + '<span class="u">°C</span>';
    }
    function arcDown(ev) {
      var node = arcNodeOf(ev);
      if (!node || S.editing) return;
      var ent = node.getAttribute('data-entity');
      var attrs = attrsOf(ent);
      S.arcDrag = {
        entity: ent, node: node,
        lo: num(attrs.min_temp, 16), hi: num(attrs.max_temp, 32),
        step: num(attrs.target_temp_step, 1)
      };
      arcPos(S.arcDrag, ev);
      ev.stopPropagation();
      if (ev.cancelable) ev.preventDefault();
    }
    function arcMove(ev) {
      if (!S.arcDrag) return;
      arcPos(S.arcDrag, ev);
      if (ev.cancelable) ev.preventDefault();
    }
    function arcUp(ev) {
      var d = S.arcDrag;
      if (!d) return;
      S.arcDrag = null;
      var cur = num(attrsOf(d.entity).temperature, 24);
      patch(d.entity, null, { temperature: d.tgt });
      callService('climate', 'set_temperature', { entity_id: d.entity, temperature: d.tgt })
        .then(null, function () { patch(d.entity, null, { temperature: cur }); });
      actLog('arc drag ' + d.entity + ' ' + d.tgt);
      if (ev && ev.cancelable) ev.preventDefault();
    }
    el.grid.addEventListener('touchstart', arcDown, true);
    el.grid.addEventListener('mousedown', arcDown, true);
    document.addEventListener('touchmove', arcMove, { passive: false, capture: true });
    document.addEventListener('mousemove', arcMove, true);
    document.addEventListener('touchend', arcUp, true);
    document.addEventListener('touchcancel', arcUp, true);
    document.addEventListener('mouseup', arcUp, true);

    el.mask.addEventListener('click', function () {
      /* 打开弹层的那一次触摸，其 click 可能在弹层已经出现之后才派发，
         落点就变成了遮罩 → 会「开了立刻关」，这里给 400ms 静默期 */
      if (S.sheetOpenedAt && Date.now() - S.sheetOpenedAt < 400) return;
      closeSheet();
    });
    el.toast.addEventListener('click', function (ev) {
      /* 带动作的 toast 整条都可以点：整条只有一个语义（撤销），
         不依赖点中那两个字（触屏上 20px 宽的目标太苛刻） */
      if (!toastUndo) return;
      var fn = toastUndo;
      toastUndo = null;
      el.toast.className = 'toast';
      fn();
    });

    /* 长按状态胶囊 → 连接设置（墙上不方便摸电脑时可直接在平板改配置） */
    var cfgTimer = null;
    var cfgPressAt = 0;
    var startCfg = function () { cfgPressAt = new Date().getTime(); clearTimeout(cfgTimer); cfgTimer = setTimeout(openConfigSheet, 800); };
    var cancelCfg = function () {
      clearTimeout(cfgTimer);
      var held = new Date().getTime() - cfgPressAt;
      if (cfgPressAt) actLog('capsule tap held=' + held);
      if (cfgPressAt && held < 700) {
        if (S.unconfigured) {
          /* 还没配置：短按胶囊直接进设置，比"重连"有意义 */
          openConfigSheet();
        } else if (S.real && S.backend && S.backend.reconnect) {
          toast('正在重新连接…');
          S.backend.reconnect();
        }
      }
      cfgPressAt = 0;
    };
    el.status.addEventListener('touchstart', startCfg, false);
    el.status.addEventListener('touchend', cancelCfg, false);
    el.status.addEventListener('touchmove', cancelCfg, false);
    el.status.addEventListener('touchcancel', cancelCfg, false);
    el.status.addEventListener('mousedown', startCfg, false);
    el.status.addEventListener('mouseup', cancelCfg, false);

    /* 长按左上角时间 → 设备/连接诊断（上墙后自己排查用） */
    var diagTimer = null;
    var startDiag = function () { clearTimeout(diagTimer); diagTimer = setTimeout(openDiagSheet, 800); };
    var stopDiag = function () { clearTimeout(diagTimer); };
    ['touchstart', 'mousedown'].forEach(function (ev) { el.time.addEventListener(ev, startDiag, false); });
    ['touchend', 'touchmove', 'touchcancel', 'mouseup'].forEach(function (ev) { el.time.addEventListener(ev, stopDiag, false); });

    el.sheet.addEventListener('click', onSheetClick);
    if (el.view) el.view.addEventListener('click', onSheetClick);
    /* 亮度滑块：input 边拖边生效，change 松手再对齐一次（老 WebView 两个事件行为不一致） */
    ['input', 'change'].forEach(function (ev) {
      el.sheet.addEventListener(ev, onBriInput);
      if (el.view) el.view.addEventListener(ev, onBriInput);
    });
    /* 时间滚轮：事件委托挂在弹层上（设置页会整块重画，绑在滚轮上活不过下一次重画） */
    ['touchstart', 'touchmove', 'touchend', 'touchcancel'].forEach(function (ev) {
      el.sheet.addEventListener(ev, onWheelTouch, false);
      if (el.view) el.view.addEventListener(ev, onWheelTouch, false);
    });
    if (el.view) el.view.addEventListener('pointerdown', function (e) {
      var t = closest(e.target, null, 'data-act');
      if (!t) return;
      t.className += ' hit';
      setTimeout(function () { t.className = t.className.replace(/ hit/g, ''); }, 160);
    });

    document.addEventListener('keydown', function (ev) {
      if (ev.keyCode !== 27) return;
      if (pickKind) { closePick(); return; }   /* 小窗开着先关小窗，别把底下的弹层一起收了 */
      closeSheet();
    });
  }

  /* ---------------- 启动 ---------------- */
  /* 自检钩子：url 带 ?selftest=hang 时，故意把主线程卡住 60 秒（只触发一次），
   用来在真机上验证壳 App 的看门狗能不能把假死的页面救回来。 */
/* 开发期热更新：tools\push.ps1 推完面板会顺便推一个 .rev 文件，
   这里轮询它的 mtime，一变就 reload —— 不用 force-stop 重启 App。
   （没有 .rev 说明不是开发机，直接不轮询。） */
function watchDevReload() {
  var b = window.AndroidBridge;
  if (!b || !b.mtime) return;
  var REV = '/sdcard/HomeControl/panel/.rev';
  var base = 0;
  try { base = b.mtime(REV); } catch (e) { base = 0; }
  var waited = 0;
  var timer = setInterval(function () {
    var m = 0;
    try { m = b.mtime(REV); } catch (e) { m = 0; }
    if (!base) {
      /* 冷启动时还没有 .rev：推送把它创建出来的那一刻就当一次更新（reload 一次），
         60 秒内始终没有就不再轮询，生产环境不会一直空转 */
      if (m) { base = m; actLog('hot reload (first)'); location.reload(); return; }
      waited += 2;
      if (waited >= 60) clearInterval(timer);
      return;
    }
    if (m && m !== base) {
      base = m;
      actLog('hot reload');
      location.reload();
    }
  }, 2000);
}

function selfTestHang() {
  try {
    if (!/[?&]selftest=hang/.test(location.search)) return;
    if (localStorage.getItem('hc.selftest.done') === '1') return;
    localStorage.setItem('hc.selftest.done', '1');
    if (window.AndroidBridge && AndroidBridge.log) AndroidBridge.log('SELFTEST hang start');
    var t0 = new Date().getTime();
    while (new Date().getTime() - t0 < 60000) { }
    if (window.AndroidBridge && AndroidBridge.log) AndroidBridge.log('SELFTEST hang end');
  } catch (e) { }
}

function boot() {
    actLog('boot dom ' + (Date.now() - BOOT_T0) + 'ms');
    /* 插件时代首启：墙卡清零（用户从添加卡片/插件市场重新加），再装载市场已装插件 */
    try {
      if (!storeRaw('pluginEra')) {
        storeWrite('pluginEra', '1');
        storeWrite('edit', '{}');
        var p0 = prefs();
        p0.allCards = false;
        storeWrite('prefs', JSON.stringify(p0));
      }
    } catch (e) { }
    loadStorePlugins();
    window.onerror = function (msg, src, line, col) {
      S.lastErr = String(msg) + ' @' + line;
      if (window.AndroidBridge && AndroidBridge.log) AndroidBridge.log('JSERR ' + msg + ' @' + line + ':' + col + ' ' + (src || ''));
    };
    el.time = $('time'); el.date = $('date'); el.weather = $('weather');
    el.status = $('status'); el.statusText = $('statusText');
    el.who = $('who');
    el.notifyBell = $('notifyBell');
    el.gear = $('gear');
    el.editBtn = $('editBtn');
    el.editBar = $('editBar'); S.editBarEl = el.editBar;
    el.scenes = $('scenes'); el.tabs = $('tabs'); el.grid = $('grid');
    el.mask = $('mask'); el.sheet = $('sheet'); el.sheetInner = $('sheetInner');
    el.toast = $('toast');
    el.dim = $('dim'); el.dimTime = $('dimTime');
    el.app = $('app');
    el.view = $('view');
    el.topbar = document.querySelector('.topbar');
    el.toolbar = document.querySelector('.toolbar');
    /* 两个按钮各自接线：gear 不存在时编辑按钮也必须能用（原来 editBtn 被嵌在 if (el.gear) 里） */
    if (el.gear) {
      el.gear.innerHTML = svg('gear');
      el.gear.addEventListener('click', function () { openSettingsView(); });
      el.gear.addEventListener('touchstart', function (ev) { if (ev && ev.stopPropagation) ev.stopPropagation(); }, false);
    }
    if (el.notifyBell) {
      el.notifyBell.addEventListener('click', function () { openNotifyCenter(); });
      el.notifyBell.addEventListener('touchstart', function (ev) { if (ev && ev.stopPropagation) ev.stopPropagation(); }, false);
    }
    if (window.HCNotify) window.HCNotify.paintBell();
    if (el.editBtn) {
      el.editBtn.addEventListener('click', function () { if (S.editing) exitEdit(); else enterEdit(); });
      el.editBtn.addEventListener('touchstart', function (ev) { ev.stopPropagation(); });
      paintEditBtn();
    }

    selfTestHang();
    watchDevReload();
    S.names = namesFor(cfg.ha || {});

    if (cfg.title) document.title = cfg.title;

    var ha = resolveHa();
    /* ha.json 里也可以带 camStream（部署时写一次即可，不用改面板源码） */
    if (ha && ha.camStream) {
      cfg.camStream = cfg.camStream || {};
      for (var cs in ha.camStream) { if (ha.camStream.hasOwnProperty(cs)) cfg.camStream[cs] = String(ha.camStream[cs]); }
    }
    S.ha = ha;                    /* 摄像头快照/名称覆盖都要用 */
    S.names = namesFor(ha);
    S.icons = iconsFor();
    S.real = ha.ready && cfg.forceMock !== true;
    S.unconfigured = !ha.ready;   /* 没填地址/令牌：面板只是样例，不是连不上 */
    S.layoutReady = !S.real;
    S.room = savedRoom() || 'all';
    if (S.room !== 'all' && hiddenRooms().indexOf(S.room) > -1) S.room = 'all';

    renderScenes();
    renderTabs();
    bindEvents();
    renderGrid(true);
    /* 恢复最后页面：hc.lastPage 是实时写的，进程被临时杀掉后重启也回到退出前那一页 */
    var lpR = lastPageRead();
    if (lpR && lpR.view === 'settings') {
      if (lpR.tab) S.settingsTab = String(lpR.tab);
      openSettingsView();
    }
    setStatus({
      connected: false,
      text: S.real ? '连接 HA…' : (S.unconfigured ? '未配置 · 长按右上角' : '连接中…')
    });
    S.whoSig = '';
    renderWho();
    if (S.unconfigured) { firstRunHint(); maybeShowGuide(); }

    tick();
    /* 原来 7 个各自独立的定时器（1s/4s/5s/8s/20s/30s/60s）合成一个 1s 主循环，
       按计数分频：定时器数量是 Chromium 57 上的实打实开销，而且分频后所有回调
       落在同一帧里，屏幕刷新不用来回排程。 */
    var beat = 0;
    function wsWatchdog() {
      if (!S.real || !S.backend || !S.backend.reconnect) return;
      if (S.status && S.status.connected) { S.lastKick = 0; return; }
      var now = Date.now();
      if (!S.lastKick || now - S.lastKick > 20000) {
        S.lastKick = now;
        actLog('watchdog reconnect');
        S.backend.reconnect();
      }
    }
    setInterval(function () {
      beat++;
      tick();
      if (beat % 5 === 0) wsWatchdog();
      if (beat % 8 === 0) camPaint();
      if (beat % 4 === 0) heartbeat();
      if (beat % 20 === 0) sparkPaint();
      if (beat % 2 === 0) battSoftFast();
      if (beat % 30 === 0) battGuard();
      if (beat % 60 === 0) reportSelf();
    }, 1000);

    /* 网络回来立刻重连：重启后 WiFi 常常比面板晚十几秒，别等指数退避 */
    window.addEventListener('online', function () {
      actLog('online → reconnect');
      if (S.real && S.backend && S.backend.reconnect) S.backend.reconnect();
    });
    setTimeout(camPaint, 600);
    setTimeout(sparkPaint, 1200);

    S.backend = S.real
      ? new window.HABackend({ url: ha.url, token: ha.token })
      : new window.MockBackend(cfg);
    /* 配置同步的通道：真 HA 且 WS 在线时才认为「能推/能拉」 */
    if (window.HCStore) {
      window.HCStore.bindTransport({
        available: function () {
          return !!(S.real && S.backend && S.backend.ws && S.backend.ws.readyState === 1 && !S.backend.stopped);
        },
        request: function (msg, cb) {
          if (!S.backend || !S.backend.request) return false;
          return S.backend.request(msg, cb) !== false;
        }
      });
      /* 只读一次「本设备在账户里的备份情况」，给设置页显示；不自动恢复、不自动上传 */
      window.HCStore.refreshRemote(function () { });
    }
    if (window.HCDiag) window.HCDiag.install();
    /* 待机页天气：把状态表交给它，它自己挑 weather.* 或人所在地的坐标 */
    if (window.HCWeather) window.HCWeather.bindStates(function () { return S.states; });
    S.backend.onStates(onStates);
    /* 真实 HA 走增量；MockBackend 没有 onEntity，仍然每 tick 全量 */
    if (S.backend.onEntity) S.backend.onEntity(onState);
    S.backend.onStatus(setStatus);
    S.backend.start();

    /* 每分钟向 HA 报一次自己的状态；连上后 3 秒先报一次（这时实体才齐） */
    setTimeout(reportSelf, 3000);
    /* 电池保养：每 30 秒查一次；连上后 20 秒先查一次（状态表已刷、自身电量已报） */
    setTimeout(battGuard, 20000);
    /* 定时刷新设备列表（设置里可关）；熄屏/编辑/弹层时会自己跳过 */
    scheduleEntityRefresh();
    applyPrefs();
    bindDim();
    /* 负一屏：音乐页自己接管右滑手势和渲染（panel/js/music.js） */
    if (window.MusicUI) window.MusicUI.attach();

    var bootEl = $('boot');
    if (bootEl) setTimeout(function () { bootEl.className = 'boot hide'; }, 260);

    actLog('boot ' + (Date.now() - BOOT_T0) + 'ms · 卡 ' + S.items.length + ' · 实体 ' + countStates(S.states));
  }

  /* 供离线单测（tools\test-ui.js）取用的纯函数，不影响运行时 */
  window.__PANEL_TEST__ = {
    pickerCards: pickerCards,
    pickerDevices: pickerDevices,
    addSheetHtml: addSheetHtml,
    addSheetHtmlAt: function (key) { S.addDev = key || ''; return addSheetHtml(); },
    injectTile: injectTile,
    applyExtraTiles: applyExtraTiles,
    colCount: colCount,
    setColumns: setColumns,
    isNa: isNa, isAuto: isAuto, hasBrightness: hasBrightness, hasPosition: hasPosition,
    climateTempCaps: climateTempCaps, dualTarget: dualTarget,
    /* 动作函数也导出：tools/check-temp.js 要在真机上验「没有设定温度的空调点加减号」这条路径 */
    adjustTemp: adjustTemp,
    /* 遮罩：tools/check-dim.js 要在真机上验「熄屏遮罩是纯黑不透明 + 字大而粗」 */
    enterDim: enterDim, exitDim: exitDim,
    valHtml: valHtml, subText: subText, midHtml: midHtml, tileHtml: tileHtml,
    iconFor: iconFor, iconMode: iconMode, meterLevel: meterLevel,
    pctMeta: pctMeta, pctFromX: pctFromX, barHtml: barHtml,
    personList: personList, whoState: whoState, avatarUrl: avatarUrl, whoInitial: whoInitial,
    whoHtml: whoHtml, renderWho: renderWho,
    setStates: function (o) { S.states = o || {}; },
    /* 测试用：模拟一条增量推送 / 读当前状态表（tools 里的 UI 测试会用） */
    pushState: onState,
    statesRef: function () { return S.states || {}; },
    /* 设备列表刷新：手动按钮 / 定时器都走这里，测试里可直接调 */
    refreshEntities: refreshEntities, scheduleEntityRefresh: scheduleEntityRefresh,
    applyAutoLayout: applyAutoLayout,
    stats: function () {
      return {
        renders: S.renderCount || 0,
        entityEvents: S.entityEvents || 0,
        tiles: (S.items || []).length,
        entities: countStates(S.states || {})
      };
    },
    normalizeHa: normalizeHa, haHttpBase: haHttpBase, normalizeToken: normalizeToken,
    camLiveUrl: camLiveUrl, camSrc: camSrc, camStamp: camStamp, cfgRef: cfg,
    displayName: displayName, setName: setName, clearNames: clearNames, namesFor: namesFor,
    sceneChips: sceneChips, historyPoints: historyPoints, sparkHtml: sparkHtml,
    camSrc: camSrc, cameraSheet: cameraSheet, camStateText: function (st) { return CAM_STATE[st] || '待机'; },
    setReal: function (v) { S.real = !!v; },
    /* mqtt.js 要用同一个设备 slug（HA 实体名/主题），从这里取，别两处各算一遍 */
    selfSlug: selfSlug,
    guideSheetHtml: guideSheetHtml, panelSheetHtml: panelSheetHtml, prefs: prefs, PREDEF: PREF_DEF,
    /* 设置页二级菜单：test-ui 逐标签验「这一节确实属于这个标签」 */
    SETTINGS_TABS: SETTINGS_TABS, settingsTab: settingsTab, settingsTabsHtml: settingsTabsHtml,
    settingsSectionHtml: settingsSectionHtml, setSettingsTab: function (t) { S.settingsTab = t; },
    lastPageRead: lastPageRead, lastPageWrite: lastPageWrite,
    readEdit: readEdit, writeEdit: writeEdit, cardVisible: cardVisible, setCardVisible: setCardVisible, cardSpan: cardSpan,
    /* 重复卡回归：test-ui 验「先移除再加回来不会插出第二张」「历史重复 tile 只显示一张」 */
    tileAnywhere: tileAnywhere, itemsFor: itemsFor, injectTile: injectTile, applyExtraTiles: applyExtraTiles,
    setAllTiles: function (a) { S.allTiles = a || []; },
    refreshSheet: refreshSheet, refreshAddRows: refreshAddRows, els: el,
    cellRows: cellRows, rowSpan: rowSpan, resizeCard: resizeCard, zoomCard: zoomCard, sizeSheetHtml: sizeSheetHtml, spanText: spanText,
    tileHtml: tileHtml, styleSheetHtml: styleSheetHtml,
    pluginsSectionHtml: pluginsSectionHtml, setMktRemote: function (a) { S.mktRemote = a; S.mktType = ''; S.mktSize = ''; },
    setMktSize: function (v) { S.mktSize = v; },
    mktPreviewHtml: mktPreviewHtml, pickType: pickType,
    bulkCount: bulkCount, toggleBulk: toggleBulk, doBulk: doBulk, bulk: function () { return { on: S.bulk, sel: S.bulkSel }; },
    /* 编辑态开关（test-ui 验「编辑态不显示尺寸标」用；真机上编辑态由弹层进出控制） */
    setEditMode: function (on) { S.editing = !!on; },
    dragState: function () { return S.drag ? { started: S.drag.started, over: S.drag.over ? S.drag.over.getAttribute('data-entity') : null, pvKey: S.drag.pvKey, base: S.drag.baseOrder ? S.drag.baseOrder.length : 0 } : null; },
    sortCards: sortCards, editToggle: editToggle, editSpan: editSpan, editMove: editMove,
    orderForDrop: orderForDrop,
    editAddAll: editAddAll, editSheetHtml: editSheetHtml, addSheetHtml: addSheetHtml, addToggle: addToggle, addDeviceToggle: addDeviceToggle, deviceEntities: deviceEntities, allCards: allCards, visibleRooms: visibleRooms, hiddenRooms: hiddenRooms, hasColor: hasColor, rgbCss: rgbCss, hsvToRgb: hsvToRgb, rgbToHs: rgbToHs, colorPresets: COLOR_PRESETS,
    applyPrefs: applyPrefs, applyScreenPolicy: applyScreenPolicy, screenAuthRow: screenAuthRow,
    /* 自动亮度（夜间时段 + 离家）：test-ui 验判定与泵的行为 */
    autoBriPump: autoBriPump, autoBriWant: autoBriWant, autoBriNightOn: autoBriNightOn, autoBriAwayOn: autoBriAwayOn,
    repaintRangeRow: repaintRangeRow,
    /* 数值/时间设置项（PICK_META 统一设计语言）+ 小窗：test-ui 验渲染与取模；真机验拖动走 CDP 派发 touch 事件 */
    pickRowHtml: pickRowHtml, paintWheel: paintWheel, wmod: wmod, briTimeMin: briTimeMin,
    pickHtml: pickHtml, openPick: openPick, closePick: closePick, pickState: function () { return { kind: pickKind, key: pickKey }; },
    /* 字号角色档：test-ui 用桩节点验 --fsz-n/-v/-s 一次算出的像素 */
    setColumns: setColumns,
    battGuard: battGuard, battSwitchLabel: battSwitchLabel, battSwitchSheetHtml: battSwitchSheetHtml, battSwitchNoise: battSwitchNoise,
    battReadLevel: battReadLevel, selfBattEntity: selfBattEntity, battLastLabel: battLastLabel,
    battSoftCharging: battSoftCharging, battSoftFast: battSoftFast, battSoftOn: battSoftOn,
    BATT_RAIL_HIGH: BATT_RAIL_HIGH, BATT_RAIL_LOW: BATT_RAIL_LOW,
    setIcon: setIcon, iconsFor: iconsFor, iconSheetHtml: iconSheetHtml
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

})();

/* 中控屏主逻辑 —— 目标环境 Chromium 57：不使用可选链、不使用 flex gap */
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
      h += '<div class="cfg-row sub" style="margin-top:6px">';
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
      /* 半高脸不声明 meta.sizes（尺寸门槛走 meta.half）：条目宽/标签按 1×½ 给 */
      var dsz = declSizes(d) || (d.meta && d.meta.half ? [[1, 0.5]] : [[1, 1]]);
      var cwpx = 120 * Math.min(num(dsz[0][0], 1), 4) + 20;
      /* 条目缩样 = 桌面同款真卡面（mktPreviewHtml）：插入后 mktPreviewPaint 补几何/数值，
         paint 钩子顺手绑环拖拽，预览像桌面卡一样能按能拖 */
      h += '<div class="mkt-card" data-bw="' + cwpx + '" style="width:' + cwpx + 'px;max-width:100%">' +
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
      /* 半高脸：预览默认按 1×1 跑钩子会弃权——临时把预览实体的 rows 设成 0.5，跑完还原 */
      var edH = cap0 && cap0.meta && cap0.meta.half ? editState() : null;
      var saveH;
      if (edH) { saveH = edH.rows[ent]; edH.rows[ent] = 0.5; }
      inner = tileHtml(item);
      if (edH) { if (saveH === undefined) delete edH.rows[ent]; else edH.rows[ent] = saveH; }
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
  /* 插件页条目按容器宽排得下的最多列数、再均匀铺满：列数由容器宽与最小条目宽算出，
     反推每列宽（两侧各半 gap 的 margin 计入），宽条目按倍数加宽 */
  function mktGridFit(grid) {
    var cards = grid.children, gap = 12, minB = 0, i, bw;
    for (i = 0; i < cards.length; i++) {
      bw = parseFloat(cards[i].getAttribute('data-bw')) || 0;
      if (bw > 0 && (!minB || bw < minB)) minB = bw;
    }
    var W = grid.clientWidth;
    if (!(W > 0) || !(minB > 0)) return;
    var n = Math.floor(W / (minB + gap));
    if (n < 1) n = 1;
    var even = Math.floor(W / n) - gap;
    if (settingsTab && settingsTab() === 'plugins') actLog('gridfit W=' + W + ' n=' + n + ' even=' + even + ' minB=' + minB);
    for (i = 0; i < cards.length; i++) {
      bw = parseFloat(cards[i].getAttribute('data-bw')) || minB;
      var k = Math.max(1, Math.round(bw / minB));
      cards[i].style.width = Math.max(40, Math.floor(even * k)) + 'px';
    }
  }
  function mktPreviewPaint() {
    var grid0 = document.querySelector('.mkt-grid');
    if (grid0) mktGridFit(grid0);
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
      /* 半高缩样恒按单列宽：桌面半高格只占一列，span-2 会把缩样带成两倍宽、
         scale 被砍半，看着比半高小很多（用户反馈） */
      var cw = half ? cellw : cellw * span;
      /* 高度下限：桌面 unit 很小时（小屏/列数多）卡片内容塞不下「头+读数+条」，
         读数会顶上去和图标重叠——预览按至少 128 的行高排版，保证观感正确 */
      var unitP = Math.max(unit, 128);
      /* 半高缩样高度跟桌面半高格同比例（unit/2 减半道行距）：固定 64 在 unit 大时
         相对 1×1 被压扁，看着不像半高（用户反馈缩样比半高小很多） */
      var ch = half ? Math.max(48, unitP / 2 - 6) : unitP * (rows > 1 ? rows : 1);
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
    /* 诊断：插件页补画后记框数与未显形框（老内核排查用，日志见 panel.log [jsb]） */
    if (settingsTab && settingsTab() === 'plugins') {
      var all = document.querySelectorAll('.mkt-pv'), hid = [];
      for (var di = 0; di < all.length; di++) {
        var tb = all[di].querySelector('.tile');
        hid.push(di + (tb ? ':t' : ':nt') + ':' + all[di].style.width + '/' + all[di].style.height + ':' + (tb ? tb.style.width + '/' + tb.style.height + ':' + (tb.style.transform || 'nt') : '-'));
      }
      actLog('pv boxes=' + all.length + ' hidden=[' + hid.join(',') + ']');
    }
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
    /* 卸载后清掉卡级手选 pid：重载后卡面回落默认插件包，不落在失效 id 上 */
    var ed = editState();
    var pidCh = false;
    for (var k in ed.pid) if (ed.pid[k] === id) { delete ed.pid[k]; pidCh = true; }
    if (pidCh) writeEdit(ed);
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
      /* 统一出口 HCsvg：MDI 优先、线性回落 */
      if (!s) s = svgCache[key] = (window.HCsvg ? window.HCsvg(key) : '');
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
    /* switch 名字带「灯」复用灯泡字形：名字是灯、图标是插头会读成两个东西 */
    if (tile.type === 'switch') return /灯/.test(tile.name || '') ? 'bulb' : 'plug';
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

  /* 圆角档位：md=10（默认，与 CSS var 兜底同值）、sm=6、lg=16；
     消费方是 .tile 的 border-radius: var(--rad,10px) */
  var RADIUS_PX = { sm: 6, md: 10, lg: 16 };
  function applyRadius() {
    var root = document.documentElement;
    if (!root || !root.style) return;
    var px = RADIUS_PX[prefs().radius] || 10;
    if (px === 10) root.style.removeProperty('--rad');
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
      if (el.gridHint) el.gridHint.hidden = true;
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
    /* 稀疏墙（≤3 张、非编辑态、真实数据）：墙下加一句低对比方向提示；空墙/编辑态不显示 */
    if (el.gridHint) {
      var sparse = S.real && !S.editing && items.length > 0 && items.length <= 3;
      el.gridHint.hidden = !sparse;
      el.gridHint.textContent = sparse ? '卡片还少——点右上角「编辑」把常用设备加上墙。' : '';
    }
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
      /* 场景 chip 纯文字：图标+文字双保险是 AI 味，场景名本身就是主语 */
      html += '<div class="chip" data-scene="' + esc(s.entity) + '">' + esc(s.name) + '</div>';
    });
    if (split.more.length) {
      html += '<div class="chip" data-scene-more="1">更多 ' + split.more.length + '</div>';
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
    /* 插件页预览缩样不是真实体：整卡 toggle 别给 HA 发服务（否则弹 invalid entity_id 失败提示） */
    if (id.indexOf('__mkt_pv_') === 0) return;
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
    el.scenes = $('scenes'); el.tabs = $('tabs'); el.grid = $('grid'); el.gridHint = $('gridHint');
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

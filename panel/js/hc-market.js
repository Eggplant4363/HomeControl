/* hc-market：从 app.js 纯搬迁（行为不变）——插件页渲染、预览补画、市场安装/卸载。 */
'use strict';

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
      HC.defs.forEach(function (d) { if (d.meta && d.meta.builtin) return; try { if (pickType(d) === t) hit = true; } catch (e) { } });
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
      if (d.meta && d.meta.builtin) return;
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
      if (d.meta && d.meta.builtin) return;   /* 内置默认脸不是插件，不进插件页 */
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
      /* 选中尺寸筛选时标签/宽度/缩样按筛选命中的那一档画（2×2 下不该再标 1×1、画 1×1），
         没筛选时沿用声明第一档 */
      var dsp = dsz[0];
      if (mktSz) {
        for (var si = 0; si < dsz.length; si++) {
          if (num(dsz[si][0], 1) + ':' + num(dsz[si][1], 1) === mktSz) { dsp = dsz[si]; break; }
        }
      }
      var cwpx = 120 * Math.min(num(dsp[0], 1), 4) + 20;
      /* 条目缩样 = 桌面同款真卡面（mktPreviewHtml）：插入后 mktPreviewPaint 补几何/数值，
         paint 钩子顺手绑环拖拽，预览像桌面卡一样能按能拖 */
      h += '<div class="mkt-card" data-bw="' + cwpx + '" style="width:' + cwpx + 'px;max-width:100%">' +
        mktPreviewHtml({ id: d.id, types: [pickType(d)], sizes: [dsp], preview: null }, d) +
        '<div class="mkt-foot"><span class="mkt-name">' + esc(sizeTxt([dsp]) + ' ' + (d.name || d.id)) + '</span>' +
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
      /* 缩样按目标尺寸跑钩子：临时把预览实体的 span/rows 设成声明档（2×2 才出 2×2 脸、
         半高才出 1×½），否则 tileHtml 默认 1×1、缩样永远是小方格。跑完还原不污染编辑态 */
      var edT = cap0 ? editState() : null;
      var saveS, saveR;
      if (edT) {
        saveS = edT.span[ent]; saveR = edT.rows[ent];
        edT.span[ent] = sz[0]; edT.rows[ent] = sz[1];
      }
      inner = tileHtml(item);
      if (edT) {
        if (saveS === undefined) delete edT.span[ent]; else edT.span[ent] = saveS;
        if (saveR === undefined) delete edT.rows[ent]; else edT.rows[ent] = saveR;
      }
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
      /* 缩样恒正方形：非半高内卡面取 cw×cw（1×1/2×1/2×2 同观感、四边留白均匀），
         不再按 unitP*rows 拉成横条（2×1 桌面是细横条、预览拉伸显变形） */
      var ch = half ? Math.max(48, unitP / 2 - 6) : cw;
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
      var bw = Math.round(cw * s) + 18;   /* +18 = 上下 padding 8×2 + 边框 1×2 */
      box.style.width = bw + 'px';
      /* 缩样恒正方形（用户规矩：和桌面图标同比例、四边留白均匀）：高跟宽，
         2×1 不再扁成横条、2×2 本就方，三档观感统一 */
      box.style.height = bw + 'px';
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
